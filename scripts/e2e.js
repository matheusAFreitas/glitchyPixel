// Abre o .exe de verdade no Windows e usa o app como uma pessoa usaria,
// inclusive as janelas nativas de abrir e salvar. Roda no CI:
//   node scripts/e2e.js glitchyPixel.exe pasta-de-saida
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const exe = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]);
const PORT = 9333, W = 6960, H = 4640;   // 32 MP, o tamanho da Canon R7
const wait = ms => new Promise(r => setTimeout(r, ms));
let proc = null;

async function open() {
  proc = spawn(exe);
  for (let i = 0; i < 60; i++) {
    await wait(1000);
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      const page = b.contexts()[0].pages()[0];
      await page.waitForSelector("#presets .chip");
      const errors = [];
      page.on("pageerror", e => errors.push(String(e)));
      page.on("console", m => m.type() === "error" && errors.push(m.text()));
      return { b, page, errors };
    } catch (e) { if (i === 59) throw e; }
  }
}
async function close(b) { await b.close().catch(() => {}); proc.kill(); await wait(3000); }

// Preenche o caminho na janela nativa que tem esse título e confirma.
function answerDialog(title, file) {
  execFileSync("powershell", ["-NoProfile", "-Command", `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -Namespace W -Name U -MemberDefinition '
      [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
      [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
    $A = [System.Windows.Automation.AutomationElement]
    $edit = New-Object System.Windows.Automation.PropertyCondition $A::ControlTypeProperty, ([System.Windows.Automation.ControlType]::Edit)
    foreach ($i in 1..60) {
      Start-Sleep -Milliseconds 500
      $h = [W.U]::FindWindow('#32770', '${title}')
      if ($h -eq [IntPtr]::Zero) { continue }
      # campo do nome: 1148 na janela de abrir, 1001 na de salvar
      $e = $A::FromHandle($h).FindAll('Descendants', $edit) | Where-Object { $_.Current.AutomationId -in '1148', '1001' } | Select-Object -First 1
      if (-not $e) { continue }
      $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue('${file}')
      Start-Sleep -Milliseconds 700
      [void][W.U]::PostMessage($h, 0x111, [IntPtr]1, [IntPtr]::Zero)   # WM_COMMAND, IDOK
      exit 0
    }
    throw 'nao consegui usar a janela ${title}'`], { stdio: "inherit" });
}
const info = (page, re) => page.waitForFunction(r => new RegExp(r).test(document.getElementById("info").textContent), re, { timeout: 120000 });

(async () => {
  fs.mkdirSync(out, { recursive: true });
  // Abre a porta de depuração pela política do WebView2: o Wails apaga a
  // variável de ambiente que faria isso, e assim o .exe testado é o publicado.
  execFileSync("reg", ["add", "HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments",
    "/v", path.basename(exe), "/d", `--remote-debugging-port=${PORT}`, "/f"]);
  let { b, page, errors } = await open();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, "1-inicio.png") });

  await page.fill("#presetName", "Teste e2e");
  await page.click("#btnSavePreset");
  await info(page, "salva: Teste e2e");

  const photo = path.join(out, "foto.jpg");
  fs.writeFileSync(photo, Buffer.from(await page.evaluate(([w, h]) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#123"); g.addColorStop(.6, "#c86"); g.addColorStop(1, "#fff");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "#000"; for (let i = 0; i < 12; i++) x.fillRect(i * 600, h * .3, 60, h);
    return c.toDataURL("image/jpeg", .9).split(",")[1];
  }, [W, H]), "base64"));

  await page.keyboard.press("Control+o");
  answerDialog("Abrir foto", photo);
  await info(page, `foto.jpg · ${W} × ${H} px`);
  await page.click("#presets >> text=Derretido");
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(out, "2-foto.png") });

  const png = path.join(out, "saida.png");
  await page.click("#btnExport");
  answerDialog("Exportar", png);
  await info(page, "Salvo: saida.png");
  const p = fs.readFileSync(png);
  assert.equal(p.subarray(1, 4).toString(), "PNG");
  assert.deepEqual([p.readUInt32BE(16), p.readUInt32BE(20)], [W, H]);
  console.log("PNG exportado:", (p.length / 1e6).toFixed(1), "MB");

  const jpg = path.join(out, "saida.jpg");
  await page.click("#btnExport");
  answerDialog("Exportar", jpg);
  await info(page, "Salvo: saida.jpg$");
  assert.equal(fs.readFileSync(jpg).readUInt16BE(0), 0xffd8, "o .jpg não é JPEG");

  assert.deepEqual(errors, []);
  await close(b);
  ({ b, page } = await open());
  await page.waitForSelector("#presets >> text=Teste e2e");
  await close(b);
  console.log("tudo certo");
  process.exit(0);
})().catch(e => {
  console.error(e);
  try {
    execFileSync("powershell", ["-NoProfile", "-Command", `
      Add-Type -AssemblyName System.Windows.Forms,System.Drawing
      $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $i = New-Object System.Drawing.Bitmap $r.Width, $r.Height
      [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size)
      $i.Save('${path.join(out, "falha.png")}')`]);
  } catch (_) { /* sem captura */ }
  if (proc) proc.kill();
  process.exit(1);
});
