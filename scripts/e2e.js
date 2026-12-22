// Abre o .exe de verdade no Windows e usa o app como uma pessoa usaria,
// inclusive as janelas nativas de abrir e salvar. Roda no CI:
//   node scripts/e2e.js glitchyPixel.exe pasta-de-saida foto.cr3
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
      page.on("console", m => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`));
      return { b, page, errors };
    } catch (e) { if (i === 59) throw e; }
  }
}
async function close(b) { await b.close().catch(() => {}); proc.kill(); await wait(3000); }

// Preenche o caminho na janela nativa que tem esse título e confirma.
const answerDialog = (title, file) => execFileSync("pwsh",
  ["-NoProfile", "-File", path.join(__dirname, "dialog.ps1"), title, file], { stdio: "inherit" });
async function info(page, re) {
  try { await page.waitForFunction(r => new RegExp(r).test(document.getElementById("info").textContent), re, { timeout: 60000 }); }
  catch (_) { throw new Error(`esperava "${re}", o app mostra "${await page.textContent("#info")}"`); }
}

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

  // desfazer: uma edição à mão, depois predefinição e sorteio por cima dela
  const undoState = () => page.evaluate(() => [document.getElementById("contrast").value,
    document.getElementById("strip").toDataURL(), document.querySelector('#presets .chip[data-on="true"]')?.textContent ?? ""]);
  await page.focus("#contrast");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(800);
  const mine = await undoState();
  await page.click("#presets >> text=Galhos");
  await page.click("#btnRandCurves"); await page.click("#btnRandCurves");   // cliques seguidos: um passo cada
  await page.waitForTimeout(200);
  const last = await undoState();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await page.waitForTimeout(200);
  assert.deepEqual(await undoState(), mine, "Ctrl+Z não voltou à edição");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+y");
  await page.waitForTimeout(200);
  assert.deepEqual(await undoState(), last, "Ctrl+Y não refez");
  for (let i = 0; i < 4; i++) await page.click("#btnUndo");                  // as 5 setas são um passo só
  await page.waitForTimeout(200);
  assert.equal((await undoState())[2], "Derretido", "o botão não voltou à predefinição");

  // máscara: protege um trecho no meio da foto, desfaz, refaz e confere no arquivo exportado
  const canvas = () => page.evaluate(() => document.getElementById("view").toDataURL());
  const before = await canvas();
  await page.click("#btnProtect");
  await page.uncheck("#brushEdges");
  const box = await page.locator("#view").boundingBox();
  const mx = box.x + box.width / 2, my = box.y + box.height / 2;
  await page.mouse.move(mx - 40, my); await page.mouse.down();
  await page.mouse.move(mx + 40, my, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const masked = await canvas();
  assert.notEqual(masked, before, "o pincel não mudou a imagem");
  await page.screenshot({ path: path.join(out, "4-mascara.png") });
  await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
  assert.equal(await canvas(), before, "Ctrl+Z não desfez o traço");
  await page.keyboard.press("Control+y"); await page.waitForTimeout(300);
  assert.equal(await canvas(), masked, "Ctrl+Y não refez o traço");
  await page.keyboard.press("Escape");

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
  // cor média de um quadrado no centro da foto, onde a máscara protege
  const center = file => page.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d"); x.drawImage(bmp, bmp.width / 2 - 32, bmp.height / 2 - 32, 64, 64, 0, 0, 64, 64);
    const d = x.getImageData(0, 0, 64, 64).data, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i] / 4096;
    return sum;
  }, fs.readFileSync(file).toString("base64"));
  const [orig, kept] = [await center(photo), await center(jpg)];
  assert.ok(orig.every((v, i) => Math.abs(v - kept[i]) < 4), `a máscara não protegeu a foto: ${orig} virou ${kept}`);

  // RAW: abrir, revelar, desfazer e exportar na resolução total
  await page.keyboard.press("Control+o");
  answerDialog("Abrir foto", path.resolve(process.argv[4]));
  await info(page, "6240 × 4160 px · EOS RP");
  const shot = () => page.evaluate(() => document.getElementById("view").toDataURL());
  await page.waitForTimeout(1000);
  const plain = await shot();
  await page.focus("#ev");
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1500);
  assert.equal(await page.inputValue("#ev"), "1");
  assert.notEqual(await shot(), plain, "a exposição do RAW não mudou a imagem");
  await page.screenshot({ path: path.join(out, "3-raw.png") });
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(1000);
  assert.equal(await shot(), plain, "Ctrl+Z não desfez a revelação");
  const rawPng = path.join(out, "raw.png");
  await page.click("#btnExport");
  answerDialog("Exportar", rawPng);
  await info(page, "Salvo: raw.png");
  const q = fs.readFileSync(rawPng);
  assert.deepEqual([q.readUInt32BE(16), q.readUInt32BE(20)], [6240, 4160]);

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
