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
const canvas = (id = "view") => page.evaluate(i => document.getElementById(i).toDataURL(), id);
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
  await preset("b:Chuva");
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

  // o original liga e desliga com um clique; lado a lado, aparecem os dois
  await page.click("#btnOriginal"); await settle();
  const clean = await canvas();
  assert.notEqual(clean, both, "o original não apareceu");
  await page.click("#btnSide");
  assert.deepEqual([await canvas("before"), await canvas()], [clean, both], "o lado a lado não mostrou o original e o glitch");
  await shot("5-lado-a-lado");
  await page.keyboard.press("y");
  assert.ok(await page.isHidden("#before"));

  // sorteios: cada efeito tem o seu
  const seeds = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".seed input")].map(i => [i.id, i.value])));
  await page.click("[data-tab=fx]");
  const drawn = await seeds();
  await page.click("#moshSeed-roll"); await settle();
  assert.notEqual(await canvas(), both, "o sorteio do efeito não mudou a imagem");
  assert.deepEqual({ ...await seeds(), moshSeed: drawn.moshSeed }, drawn, "sortear um efeito mexeu no número de outro");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "Ctrl+Z não desfez o sorteio");

  // predefinição aleatória: cada vez é outra, nenhuma entra na lista e o Ctrl+Z volta uma por uma
  const tiles = () => page.locator("#presets .name").allTextContents(), saved = await tiles();
  await page.click("#btnInvent"); await settle();
  const made = await canvas();
  await page.keyboard.press("r"); await settle();
  assert.equal(new Set([both, made, await canvas()]).size, 3, "a aleatória não mudou a imagem");
  assert.deepEqual([await tiles(), await layers()], [saved, ["Aleatória", "Da 0.5.0", "Foto"]]);
  await shot("6-aleatoria");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), made, "Ctrl+Z não voltou à aleatória anterior");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "Ctrl+Z não tirou a aleatória");

  // um trecho marcado na barra: marcar não é uma mudança, levar o trecho para cima não toca no resto, e o Ctrl+Z volta
  await page.click("#layers li:nth-child(2) .name"); await page.click("[data-tab=color]"); await settle();
  await page.evaluate(() => { document.getElementById("tab-color").scrollTop = 0; });
  const strip = await page.locator("#strip").boundingBox(), curve = await page.locator("#curve").boundingBox(), at = v => strip.x + 9 + v * (strip.width - 18);
  // as cores da barra de 0 a 1, com o mouse longe
  const bar = () => page.evaluate(() => { const c = document.getElementById("strip"), k = c.width / c.clientWidth, g = c.getContext("2d"); return Array.from({ length: 101 }, (_, i) => g.getImageData(Math.round((9 + (i / 100) * (c.clientWidth - 18)) * k), 10, 1, 1).data.join()); });
  const drag = async (x0, y0, x1, y1) => { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 8 }); await page.mouse.up(); };
  await drag(at(0.3), strip.y + 10, at(0.6), strip.y + 10); await page.mouse.move(5, 5); await settle();
  assert.equal(await canvas(), both, "marcar o trecho mudou a foto"); assert.ok(await page.isVisible("#btnSpan"));
  const whole0 = await bar();
  await drag(at(0.45), curve.y + 160, at(0.45), curve.y + 40); await page.mouse.move(5, 5); await settle();
  await shot("7-trecho");
  const lifted = await bar(), off = lifted.flatMap((c, i) => (c === whole0[i] ? [] : [i]));
  assert.ok(off.length > 20 && off.every(i => i >= 30 && i <= 60), "o que mudou na barra, de 0 a 100: " + off);
  assert.notEqual(await canvas(), both, "o trecho não mudou a foto");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "Ctrl+Z não desfez o trecho");
  await page.keyboard.press("Escape"); assert.ok(await page.isHidden("#btnSpan"), "o Esc não desmarcou");

  // um traçado para cada curva: em degraus, o verde some e as outras ficam; "Nas três" leva as outras, e cada clique é um passo
  await page.mouse.move(5, 5); await settle();
  const straight = await bar(), ways = () => page.evaluate(() => [...document.querySelectorAll("#channels use")].map(u => u.getAttribute("href").slice(3)).join());
  await page.click("#channels [data-ch=g]"); await page.click("#interp [data-v=step]"); await page.mouse.move(5, 5); await settle();
  assert.equal(await ways(), "linear,step,linear");
  assert.deepEqual((await bar()).slice(0, 100), straight.slice(0, 100).map(c => c.replace(/,\d+,/, ",0,")), "o traçado do verde mexeu nas outras curvas");
  await shot("8-tracado");
  await page.click("#btnWays"); await settle();
  assert.equal(await ways(), "step,step,step"); assert.ok(await page.isHidden("#btnWays"));
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await ways(), "linear,step,linear");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "Ctrl+Z não desfez o traçado");
  await page.click("#layers li:first-child .name"); await page.click("[data-tab=fx]");

  // arrasto para cima a partir de um contorno desenhado na foto: nada muda abaixo dele, fora a imprecisão
  await page.click("#btnNew"); await page.click("label:has(#smearOn)");
  await page.click("#smearDir [data-v=up]"); await page.click("#smearFrom [data-v=edge]"); await page.click("#btnDraw"); await settle();
  assert.equal(await page.inputValue("#smearLoose"), "35");
  const area = await page.locator("#view").boundingBox(), line = area.y + area.height * 0.6;
  // o traço começa e acaba fora da foto, para não sobrar na beirada um pedaço do contorno que o app achou
  await page.mouse.move(area.x - 4, line); await page.mouse.down();
  await page.mouse.move(area.x + area.width + 4, line, { steps: 25 }); await page.mouse.up();
  await page.click("#btnDraw"); await settle();
  // a primeira e a última linha da imagem que mudaram, de 0 (alto) a 1 (embaixo)
  const [first, end] = await page.evaluate(async was => {
    const old = new Image(), v = document.getElementById("view"), c = document.createElement("canvas"); old.src = was; await old.decode();
    c.width = v.width; c.height = v.height;
    const x = c.getContext("2d", { willReadFrequently: true }), rows = [];
    x.drawImage(old, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(v, 0, 0); const b = x.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) rows.push(Math.floor(i / 4 / c.width) / c.height);
    return [rows[0], rows[rows.length - 1]];
  }, both);
  assert.ok(first < 0.4 && end > 0.5 && end < 0.63, `o arrasto devia ficar acima do contorno, em 0.6: mudou de ${first} a ${end}`);

  // corte: vale na tela, no arquivo e depois de reabrir, e não mexe no glitch
  const whole = await canvas(), stack = await layers();
  await page.keyboard.press("c"); await page.click('[data-ratio="1:1"]'); await settle();
  await shot("9-corte");
  await page.click("#btnCropDone"); await settle();
  await opened("foto.jpg", `${H} × ${H}`);
  const square = await canvas();
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), whole, "Ctrl+Z não desfez o corte");
  await page.keyboard.press("Control+y"); await settle();
  assert.equal(await canvas(), square, "Ctrl+Y não refez o corte");
  assert.deepEqual(pngSize(await exportTo("cortada.png")), [H, H]);

  // abrir o app de novo só traz para a frente o que já está aberto
  const twin = spawn(exe);
  assert.ok(await Promise.race([new Promise(r => twin.on("exit", () => r(true))), wait(20000)]), "abriu uma segunda janela");
  assert.deepEqual(await layers(), stack);

  // o app cai no meio da edição e, ao abrir, está na mesma foto com tudo igual
  await settle(); await crash(); await start();
  await opened("foto.jpg", `${H} × ${H}`);
  assert.deepEqual(await layers(), stack, "as camadas não voltaram");
  assert.equal(await canvas(), square, "a edição não voltou igual");
  await until("as predefinições salvas", () => ["u:Da 0.5.0", "u:Teste e2e"].every(k => document.querySelector(`.tile[data-key="${k}"]`)));
  await shot("10-de-volta");

  // a mudança vai para o disco sem esperar a imagem: aqui ela nunca fica pronta, o app cai, e nada se perde
  await page.click("#layers li:first-child .name"); await page.click('[data-tab="color"]');
  const contrast = () => page.inputValue("#contrast"), from = await contrast();
  await page.evaluate(() => { Worker.prototype.postMessage = () => {}; });
  await page.focus("#contrast");
  for (let i = 0; i < 5; i++) await page.keyboard.press(+from > 0 ? "ArrowLeft" : "ArrowRight");
  const to = await contrast();
  assert.notEqual(to, from);
  await settle(); await crash(); await start();
  await opened("foto.jpg", `${H} × ${H}`);
  assert.equal(await contrast(), to, "a última mudança se perdeu na queda");

  // RAW: abrir pela tira, revelar, desfazer e exportar na resolução total
  await pick("film", "IMG_0001.CR3");
  await opened("IMG_0001.CR3", "6240 × 4160, EOS RP");
  const plain = await canvas();
  await page.focus("#ev");
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await settle();
  assert.equal(await page.inputValue("#ev"), "1");
  assert.notEqual(await canvas(), plain, "a exposição do RAW não mudou a imagem");
  await shot("11-raw");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), plain, "Ctrl+Z não desfez a revelação");
  assert.deepEqual(pngSize(await exportTo("raw.png")), [6240, 4160]);
  await page.keyboard.press("i");
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#infoCamera, #infoLens, #infoList dd")].slice(0, 6).map(n => n.textContent)),
    ["Canon EOS RP", "RF35mm F1.8 MACRO IS STM", "35 mm", "1/400 s", "f/1.8", "800"]);
  await shot("12-info");

  // o texto do post vai para a área de transferência do Windows, com os dados da foto
  await page.keyboard.press("l");
  await page.fill("#postPhrase", "testing a new app");
  await page.click("#btnPostCopy");
  await until("a legenda copiada", () => document.getElementById("btnPostCopy").textContent === "Copiado!");
  const clip = execFileSync("pwsh", ["-NoProfile", "-Command", "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Clipboard -Raw)))"]);
  assert.equal(Buffer.from(clip.toString(), "base64").toString().replace(/\r/g, "").trim(),
    "ᵗᵉˢᵗⁱⁿᵍ ᵃ ⁿᵉʷ ᵃᵖᵖ\nf / 1.8\n35 mm\nISO 800\n-------------\n#photography #glitchcore #glitch");
  await shot("13-legenda");
  await page.keyboard.press("Escape"); await settle();
  const memo = JSON.parse(fs.readFileSync(path.join(data, "settings.json"))).post;
  assert.equal(memo.posts[0][1].phrase, "testing a new app", "a frase não ficou guardada");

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
