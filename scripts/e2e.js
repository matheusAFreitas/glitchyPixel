// Abre o .exe de verdade no Windows e usa o app como uma pessoa usaria,
// inclusive as janelas nativas de abrir e salvar. Roda no CI:
//   node scripts/e2e.js glitchyPixel.exe pasta-de-saida foto.cr3
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const [exe, out, cr3] = process.argv.slice(2).map(p => path.resolve(p));
const PORT = 9333, W = 6960, H = 4640;   // 32 MP, o tamanho da Canon R7
const data = path.join(process.env.APPDATA, "glitchyPixel"), fotos = path.join(out, "fotos"), outra = path.join(out, "outra pasta");
const wait = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
let proc = null, page = null;

async function start() {
  proc = spawn(exe);
  for (let i = 0; ; i++) {
    await wait(1000);
    try {
      page = (await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)).contexts()[0].pages()[0];
      page.on("pageerror", e => errors.push(String(e)));
      page.on("console", m => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`));
      // a pasta já foi lida quando há uma foto na grade, ou o aviso de pasta vazia
      await page.waitForFunction(() => document.querySelector("#grid .cell") || document.querySelector("#empty:not([hidden]) button"), null, { timeout: 5000 });
      return;
    } catch (e) { if (i === 45) throw e; }
  }
}
// como numa queda de energia: o app não tem tempo de se despedir
async function crash() { proc.kill(); await wait(3000); }

// Preenche o caminho na janela nativa que tem esse título e confirma.
const answerDialog = (title, file) => execFileSync("pwsh",
  ["-NoProfile", "-File", path.join(__dirname, "dialog.ps1"), title, file], { stdio: "inherit" });
async function until(what, fn, arg) {
  try { await page.waitForFunction(fn, arg, { timeout: 90000 }); }
  catch (_) { throw new Error(`esperava ${what}; o app mostra "${await page.textContent("#photoInfo")}", "${await page.textContent("#info")}"`); }
}
const info = re => until(`"${re}"`, r => new RegExp(r).test(document.getElementById("info").textContent), re);
async function opened(name, size) {
  await until(`${name} aberta`, ([n, s]) => document.body.dataset.view === "edit" && !document.body.classList.contains("loading")
    && document.getElementById("photoInfo").textContent === `${n} ${s}`, [name, size]);
}
const pick = (where, name) => page.click(`#${where} .cell[title="${name}"]`);
const preset = key => page.click(`.tile[data-key="${key}"] .use`);
const shot = name => page.screenshot({ path: path.join(out, name + ".png") });
const canvas = () => page.evaluate(() => document.getElementById("view").toDataURL());
const layers = () => page.evaluate(() => [...document.querySelectorAll("#layers .name")].map(n => n.textContent));
const settle = () => page.waitForTimeout(1200);   // a imagem fica pronta e a edição vai para o disco
async function exportTo(name) {
  const file = path.join(out, name), t = Date.now();
  await page.click("#btnExport");
  answerDialog("Exportar", file);
  await info(`Salvo: ${name}$`);
  const b = fs.readFileSync(file);
  console.log(`${name}: ${(b.length / 1e6).toFixed(1)} MB em ${((Date.now() - t) / 1000).toFixed(0)} s`);
  return b;
}
const pngSize = b => { assert.equal(b.subarray(1, 4).toString(), "PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

(async () => {
  fs.mkdirSync(fotos, { recursive: true }); fs.mkdirSync(outra); fs.mkdirSync(data, { recursive: true });
  // o que uma versão anterior às camadas deixou no computador
  fs.writeFileSync(path.join(data, "presets.json"), JSON.stringify([{ name: "Da 0.5.0", state: { contrast: 33, src: "luma", seed: 7, noise: 20 } }]));
  fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ folder: fotos }));
  // Abre a porta de depuração pela política do WebView2: o Wails apaga a
  // variável de ambiente que faria isso, e assim o .exe testado é o publicado.
  execFileSync("reg", ["add", "HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments",
    "/v", path.basename(exe), "/d", `--remote-debugging-port=${PORT}`, "/f"]);
  await start();
  await shot("1-inicio");

  // fotos que chegam na pasta aparecem quando a pessoa volta para a tela
  const photo = path.join(fotos, "foto.jpg");
  fs.writeFileSync(photo, Buffer.from(await page.evaluate(([w, h]) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#123"); g.addColorStop(.6, "#c86"); g.addColorStop(1, "#fff");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "#000"; for (let i = 0; i < 12; i++) x.fillRect(i * 600, h * .3, 60, h);
    return c.toDataURL("image/jpeg", .9).split(",")[1];
  }, [W, H]), "base64"));
  fs.copyFileSync(cr3, path.join(fotos, "IMG_0001.CR3"));
  fs.copyFileSync(photo, path.join(outra, "praia.jpg"));
  await page.click("#goPhotos");
  await until("as duas miniaturas", () => { const all = [...document.querySelectorAll("#grid img")]; return all.length === 2 && all.every(i => i.naturalWidth > 0); });
  await shot("2-fotos");

  // clique duplo, como num arquivo do Windows: o segundo não pode cair no editor que acabou de abrir
  await page.dblclick('#grid .cell[title="foto.jpg"]');
  await opened("foto.jpg", `${W} × ${H}`);
  assert.ok(await page.isDisabled("#btnUndo"), "o clique duplo mexeu na edição");
  await page.keyboard.press("Control+a");
  assert.equal(await page.evaluate(() => getSelection().toString()), "", "o texto da tela não pode ser selecionado");

  // desfazer: a predefinição antiga, uma edição à mão, depois predefinição e sorteio por cima dela
  const state = () => page.evaluate(() => [document.getElementById("contrast").value, document.getElementById("strip").toDataURL(),
    document.querySelector(".tile.on .name")?.textContent ?? "", document.querySelector("#layers .name").textContent]);
  await preset("u:Da 0.5.0");
  assert.deepEqual((await state()).filter((_, i) => i !== 1), ["33", "Da 0.5.0", "Da 0.5.0"]);
  await page.focus("#contrast");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await settle();
  const mine = await state();
  await preset("b:Galhos");
  await page.click("#btnRandCurves"); await page.click("#btnRandCurves");   // cliques seguidos: um passo cada
  await settle();
  const last = await state();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  assert.deepEqual(await state(), mine, "Ctrl+Z não voltou à edição");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+y");
  assert.deepEqual(await state(), last, "Ctrl+Y não refez");
  for (let i = 0; i < 4; i++) await page.click("#btnUndo");                  // as 5 setas são um passo só
  assert.equal((await state())[2], "Da 0.5.0", "o botão não voltou à predefinição");

  // máscara: protege um trecho no meio da foto, desfaz, refaz e confere no arquivo exportado
  await settle();
  const before = await canvas();
  await page.click("[data-tab=mask]");
  await page.uncheck("#edges");
  const box = await page.locator("#view").boundingBox(), mx = box.x + box.width / 2, my = box.y + box.height / 2;
  await page.mouse.move(mx - 40, my); await page.mouse.down();
  await page.mouse.move(mx + 40, my, { steps: 10 }); await page.mouse.up();
  await settle();
  const masked = await canvas();
  assert.notEqual(masked, before, "o pincel não mudou a imagem");
  await shot("3-mascara");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), before, "Ctrl+Z não desfez o traço");
  await page.keyboard.press("Control+y"); await settle();
  assert.equal(await canvas(), masked, "Ctrl+Y não refez o traço");
  await page.keyboard.press("Escape");
  assert.equal((await exportTo("saida.jpg")).readUInt16BE(0), 0xffd8, "o .jpg não é JPEG");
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
  const [orig, kept] = [await center(photo), await center(path.join(out, "saida.jpg"))];
  assert.ok(orig.every((v, i) => Math.abs(v - kept[i]) < 4), `a máscara não protegeu a foto: ${orig} virou ${kept}`);

  // camadas: outra por cima, misturada, escondida e mostrada
  await page.click("#btnNew"); await settle();
  assert.equal(await canvas(), masked, "uma camada nova não pode mudar a foto");
  await preset("b:Derretido"); await page.selectOption("#mode", "difference"); await settle();
  assert.deepEqual(await layers(), ["Derretido", "Da 0.5.0", "Foto"]);
  const both = await canvas();
  assert.notEqual(both, masked, "a camada de cima não apareceu");
  await page.click("#layers li:first-child .eye"); await settle();
  assert.equal(await canvas(), masked, "a camada escondida continua na foto");
  await page.click("#layers li:first-child .eye"); await settle();
  assert.equal(await canvas(), both);
  await shot("4-camadas");
  assert.deepEqual(pngSize(await exportTo("saida.png")), [W, H]);
  // um número digitado vale para a camada em que foi digitado, mesmo sem Enter
  await page.click("#exposure-num"); await page.keyboard.type("0,5"); await page.click("#layers li:nth-child(2) .name");
  assert.equal(await page.inputValue("#exposure"), "0", "o número foi para a outra camada");
  await page.click("#layers li:first-child .name");
  assert.equal(await page.inputValue("#exposure"), "0.5", "o número se perdeu");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "Ctrl+Z não desfez o número");
  await page.click("#btnSavePreset"); await page.fill("#presetName", "Teste e2e");
  await page.click("[data-what=all]"); await page.click("#presetForm [type=submit]");
  await info("salva: Teste e2e");

  // abrir o app de novo só traz para a frente o que já está aberto
  const twin = spawn(exe);
  assert.ok(await Promise.race([new Promise(r => twin.on("exit", () => r(true))), wait(20000)]), "abriu uma segunda janela");
  assert.deepEqual(await layers(), ["Derretido", "Da 0.5.0", "Foto"]);

  // o app cai no meio da edição e, ao abrir, está na mesma foto com tudo igual
  await settle(); await crash(); await start();
  await opened("foto.jpg", `${W} × ${H}`);
  assert.deepEqual(await layers(), ["Derretido", "Da 0.5.0", "Foto"], "as camadas não voltaram");
  assert.equal(await canvas(), both, "a edição não voltou igual");
  await until("as predefinições salvas", () => ["u:Da 0.5.0", "u:Teste e2e"].every(k => document.querySelector(`.tile[data-key="${k}"]`)));
  await shot("5-de-volta");

  // RAW: abrir pela tira, revelar, desfazer e exportar na resolução total
  await pick("film", "IMG_0001.CR3");
  await opened("IMG_0001.CR3", "6240 × 4160, EOS RP");
  const plain = await canvas();
  await page.focus("#ev");
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await settle();
  assert.equal(await page.inputValue("#ev"), "1");
  assert.notEqual(await canvas(), plain, "a exposição do RAW não mudou a imagem");
  await shot("6-raw");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), plain, "Ctrl+Z não desfez a revelação");
  assert.deepEqual(pngSize(await exportTo("raw.png")), [6240, 4160]);

  // pelas janelas do Windows, e soltando o arquivo no app
  await page.keyboard.press("Control+o");
  answerDialog("Abrir foto", path.join(outra, "praia.jpg"));
  await opened("praia.jpg", `${W} × ${H}`);
  assert.equal(await page.locator("#film .cell").count(), 1, "a tira não foi para a pasta da foto");
  await page.keyboard.press("g"); await page.click("#btnFolder");
  answerDialog("Escolher pasta", fotos);
  await until("a pasta escolhida", () => document.querySelectorAll("#grid .cell").length === 2);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#grid .edited")].map(c => c.title)), ["foto.jpg"]);
  const cdp = await page.context().newCDPSession(page);
  for (const type of ["dragEnter", "dragOver", "drop"])
    await cdp.send("Input.dispatchDragEvent", { type, x: 500, y: 400, data: { items: [], files: [path.join(outra, "praia.jpg")], dragOperationsMask: 1 } });
  await opened("praia.jpg", `${W} × ${H}`);

  assert.deepEqual(errors, []);
  await settle(); await crash();
  console.log("tudo certo");
  process.exit(0);
})().catch(e => {
  console.error(e, errors);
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
