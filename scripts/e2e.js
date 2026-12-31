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
// espera a foto ficar igual a `want`: depois de muitos Ctrl+Z seguidos, um Windows lento passa do tempo do settle
async function shows(want, msg) {
  for (let i = 0; i < 20; i++) { if (await canvas() === want) return; await page.waitForTimeout(1000); }
  assert.fail(msg);
}
// quantos pontos da foto mudaram desde a imagem `was`, e o retângulo em volta deles, de 0 a 1: [x0, y0, x1, y1]
const changes = was => page.evaluate(async was => {
  const old = new Image(), v = document.getElementById("view"), c = document.createElement("canvas"), box = [1, 1, 0, 0];
  old.src = was; await old.decode(); c.width = v.width; c.height = v.height;
  const x = c.getContext("2d", { willReadFrequently: true }), read = i => { x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; }, a = read(old), b = read(v);
  let n = 0;
  for (let p = 0, o = 0; o < a.length; p++, o += 4) if (a[o] !== b[o] || a[o + 1] !== b[o + 1] || a[o + 2] !== b[o + 2]) {
    const px = (p % c.width) / c.width, py = Math.floor(p / c.width) / c.height; n++;
    box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], py);
  }
  return { n, box };
}, was);
async function exportTo(name) {
  const file = path.join(out, name), t = Date.now();
  await page.click("#btnExport");
  answerDialog("Exportar", file);
  await info(`Salvo: ${name}$`);
  const b = fs.readFileSync(file);
  console.log(`${name}: ${(b.length / 1e6).toFixed(1)} MB em ${((Date.now() - t) / 1000).toFixed(0)} s`);
  return b;
}
// o que o Windows mostra nas propriedades de uma foto exportada
const props = name => JSON.parse(execFileSync("pwsh", ["-NoProfile", "-Command", `$f = (New-Object -ComObject Shell.Application).Namespace('${out}').ParseName('${name}');
  'Photo.CameraModel', 'Photo.LensModel', 'Photo.FocalLength', 'Photo.ExposureTime', 'Photo.FNumber', 'Photo.ISOSpeed', 'Photo.Orientation', 'Image.HorizontalSize', 'Image.VerticalSize' | % { $f.ExtendedProperty("System.$_") } | ConvertTo-Json`]).toString());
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
  const later = new Date(Date.now() + 60000); fs.utimesSync(path.join(fotos, "IMG_0001.CR3"), later, later);   // a mais nova das duas
  fs.copyFileSync(photo, path.join(outra, "praia.jpg"));
  await page.click("#goPhotos");
  await until("as duas miniaturas", () => { const all = [...document.querySelectorAll("#grid img")]; return all.length === 2 && all.every(i => i.naturalWidth > 0); });
  const listed = where => page.evaluate(w => [...document.querySelectorAll(`#${w} .cell`)].map(c => c.title), where);
  assert.deepEqual(await listed("grid"), ["IMG_0001.CR3", "foto.jpg"]);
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

  // a foto editada vai para o topo da lista, mas só na volta para a tela Fotos
  await settle();
  assert.deepEqual(await listed("film"), ["IMG_0001.CR3", "foto.jpg"], "a tira mudou de ordem durante a edição");
  await page.click("#goPhotos");
  await until("a foto editada no topo", () => ["grid", "film"].every(w => document.querySelector(`#${w} .cell`).title === "foto.jpg"));
  await page.click("#goEdit");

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
  // as listras mostram sozinhas o que está protegido, sem entrar na imagem, e a tecla O desliga
  const striped = () => page.evaluate(([x, y]) => [y, y - 150].map(v => {
    const m = document.getElementById("marks"), r = m.getBoundingClientRect(), k = m.width / r.width;
    return m.getContext("2d").getImageData((x - r.left - 10) * k, (v - r.top - 10) * k, 20 * k, 20 * k).data.some(n => n > 0);
  }), [mx, my]);
  await page.mouse.move(5, 5);
  assert.deepEqual(await striped(), [true, false], "as listras deviam estar só onde o pincel passou");
  await shot("3-mascara");
  await page.keyboard.press("o");
  assert.ok(!await page.isChecked("#maskShow")); assert.deepEqual(await striped(), [false, false], "as listras não desligaram");
  await page.keyboard.press("o");
  assert.equal(await canvas(), masked, "as listras entraram na imagem");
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
  assert.equal(await page.getAttribute("[data-what=all]", "aria-pressed"), "true", "com duas camadas, o normal é salvar todas");
  await page.click("#presetForm [type=submit]");
  await info("salva: Teste e2e");
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, "presets.json"))).find(p => p.name === "Teste e2e").layers.length, 2, "a predefinição não guardou as duas camadas");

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

  // testar com Shift: só o efeito em cima da foto original, e soltar o mouse ou o Shift devolve a edição, sem nenhum passo no desfazer
  const steps = await layers(), hold = async where => { await page.locator(where).scrollIntoViewIfNeeded(); const b = await page.locator(where).boundingBox(); await page.mouse.move(b.x + 20, b.y + b.height / 2); await page.keyboard.down("Shift"); await page.mouse.down(); };
  const testing = name => until(`o teste de ${name}`, n => !document.getElementById("tag").hidden && document.getElementById("tag").textContent === "Testando: " + n, name);
  await hold("label:has(#waveOn)"); await testing("Onda");
  const tried = await canvas(); await shot("6-testar");
  assert.ok(tried !== both && tried !== clean, "o teste não mostrou o efeito");
  await page.mouse.up(); assert.equal(await canvas(), both, "soltar o mouse não devolveu a edição"); await page.keyboard.up("Shift");
  await hold('.tile[data-key="b:Neon"] .use'); await testing("Neon");
  assert.ok(![both, clean, tried].includes(await canvas()));
  await page.keyboard.up("Shift"); assert.equal(await canvas(), both, "soltar o Shift não devolveu a edição"); await page.mouse.up();
  await settle();
  assert.ok(!await page.isChecked("#waveOn"), "o teste ligou o efeito");
  assert.deepEqual([await layers(), await canvas()], [steps, both], "o teste mexeu na edição");
  await page.click("label:has(#waveOn)"); await settle(); assert.ok(await page.isChecked("#waveOn"), "o clique comum parou de funcionar");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), both, "o teste entrou no desfazer");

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

  // pixel sorting: a cor que mais se mexia fica no lugar quando é poupada, e o Ctrl+Z volta atrás
  await page.click("#btnNew"); await page.click("label:has(#sortOn)"); await settle();
  const sorted = await canvas();
  // para cada cor da imagem que a camada recebe, quantos pontos mudaram
  const stirred = () => page.evaluate(async was => {
    const old = new Image(), v = document.getElementById("view"), c = document.createElement("canvas"); old.src = was; await old.decode();
    c.width = v.width; c.height = v.height;
    const x = c.getContext("2d", { willReadFrequently: true }), n = Object.fromEntries([...Engine.HUES].map(h => [h, 0]));
    x.drawImage(old, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(v, 0, 0); const b = x.getImageData(0, 0, c.width, c.height).data;
    for (let o = 0; o < a.length; o += 4) if (a[o] !== b[o] || a[o + 1] !== b[o + 1] || a[o + 2] !== b[o + 2]) n[Engine.HUES[Engine.hueOf(a[o], a[o + 1], a[o + 2])]]++;
    return n;
  }, both);
  const count = await stirred(), hue = Object.keys(count).reduce((a, b) => (count[b] > count[a] ? b : a));
  assert.ok(count[hue] > 1000, "o pixel sorting não mexeu na foto");
  await page.click(`#sortSkip [data-v=${hue}]`); await settle();
  await shot("9-cores");
  const less = await stirred();
  // os pontos soltos no meio de outras cores ainda se mexem
  assert.ok(less[hue] < count[hue] / 5, `a cor ${hue} continua se mexendo: de ${count[hue]} pontos para ${less[hue]}`);
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), sorted, "Ctrl+Z não devolveu a cor");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Control+z");
  await settle();
  assert.equal(await canvas(), both);

  // arrasto para cima e para baixo, cada um a partir do contorno desenhado com o lápis dele: o meio fica inteiro
  await page.click("#btnNew"); await page.click("label:has(#smearOn)");
  await page.click("#smearFrom [data-v=edge]"); await page.click("#smearDir [data-v=up]"); await settle();
  assert.equal(await page.inputValue("#smearLoose"), "35");
  const area = await page.locator("#view").boundingBox(), spot = (x, y) => [area.x + area.width * x, area.y + area.height * y];
  async function draw(dir, y) {
    // o traço começa e acaba fora da foto, para não sobrar na beirada um pedaço do contorno que o app achou
    await page.click(`[data-draw=${dir}]`); await page.mouse.move(...spot(-0.01, y)); await page.mouse.down();
    await page.mouse.move(...spot(1.01, y), { steps: 25 }); await page.mouse.up(); await page.click(`[data-draw=${dir}]`); await settle();
  }
  await draw("up", 0.35); await draw("down", 0.7);
  // em que alturas a imagem mudou, de 0 (alto) a 1 (embaixo): a primeira, as duas beiradas do maior pedaço que ficou igual e a última
  const moved = () => page.evaluate(async was => {
    const old = new Image(), v = document.getElementById("view"), c = document.createElement("canvas"); old.src = was; await old.decode();
    c.width = v.width; c.height = v.height;
    const x = c.getContext("2d", { willReadFrequently: true }), rows = new Set();
    x.drawImage(old, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(v, 0, 0); const b = x.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) rows.add(Math.floor(i / 4 / c.width));
    const at = [...rows], k = at.reduce((best, r, i) => (i && r - at[i - 1] > at[best] - at[best - 1] ? i : best), 1);
    return [at[0], at[k - 1], at[k], at[at.length - 1]].map(r => r / c.height);
  }, both);
  const [top, high, low, end] = await moved();
  assert.ok(top < 0.02 && high > 0.3 && high < 0.4 && low > 0.65 && low < 0.75 && end > 0.98, `o meio devia ficar inteiro, de 0.35 a 0.7: mudou de ${top} a ${high} e de ${low} a ${end}`);
  await page.click("#smearDir [data-v=down]"); await settle();
  const alone = await moved();
  assert.ok(alone[0] === top && alone[3] === high, `desligar os riscos de baixo mexeu nos de cima: ${alone}`);
  await page.keyboard.press("Control+z"); await settle();

  // a faixa da fita VHS agarrada na própria foto
  const bare = await canvas();
  await page.click("label:has(#vhsOn)"); await settle();
  const tape = await canvas(), where = () => page.inputValue("#vhsTrackPos-num");
  assert.equal(await where(), "82%");
  await page.mouse.move(...spot(0.5, 0.86)); await page.mouse.down(); await page.mouse.move(...spot(0.55, 0.5), { steps: 12 }); await shot("10-agarrar"); await page.mouse.up(); await settle();
  assert.equal(await where(), "46%"); assert.notEqual(await canvas(), tape);
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await where(), "82%"); assert.equal(await canvas(), tape, "Ctrl+Z não devolveu a faixa");

  // a camada só num pedaço da foto: um clique da varinha pega o fundo, e as barras pretas ficam de fora
  const eye = () => page.click("#layers li.on .eye");
  await eye(); await settle(); const without = await canvas(); await eye(); await settle();
  await page.click('[data-tab="fx"]'); await page.keyboard.press("w"); await page.click("#btnReveal"); await settle();
  assert.ok(await page.isHidden("#aimControls"), "o Vale para apareceu sem nenhum efeito com área própria");
  assert.equal(await canvas(), tape, "abrir a máscara já mudou a foto");
  await page.mouse.click(...spot(0.5, 0.15)); await page.mouse.move(5, 5); await settle();
  const limited = await canvas();
  // numa coluna de pontos, quantos estão iguais a cada uma das duas imagens
  const same = (urls, x, y0, y1) => page.evaluate(async ([urls, x, y0, y1]) => {
    const v = document.getElementById("view"), c = document.createElement("canvas"); c.width = v.width; c.height = v.height;
    const g = c.getContext("2d", { willReadFrequently: true }), top = Math.round(v.height * y0), n = Math.round(v.height * (y1 - y0));
    const column = img => { g.drawImage(img, 0, 0); const d = g.getImageData(Math.round(v.width * x), top, 1, n).data; return Array.from({ length: n }, (_, i) => d.slice(i * 4, i * 4 + 3).join()); };
    const now = column(v), out = [];
    for (const u of urls) { const i = new Image(); i.src = u; await i.decode(); out.push(column(i).filter((p, k) => p === now[k]).length / n); }
    return out;
  }, [urls, x, y0, y1]);
  const placed = async (out, what) => {
    const [inside, bar5] = [await same([tape, out], 0.5, 0.1, 0.2), await same([tape, out], 3030 / W, 0.4, 0.9)];
    assert.ok(inside[0] === 1 && inside[1] < 0.5, `${what} não ficou onde a varinha clicou: ${inside}`);
    assert.ok(bar5[1] === 1 && bar5[0] < 0.5, `${what} entrou numa barra preta: ${bar5}`);
  };
  await placed(without, "a camada");
  await shot("11-mascara");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), tape, "Ctrl+Z não tirou a área");
  await page.keyboard.press("Control+y"); await settle();
  assert.equal(await canvas(), limited, "Ctrl+Y não refez a área");
  // o pincel de 1 px muda um ponto só, mesmo sem passar das bordas
  await page.keyboard.press("b"); await page.check("#edges"); await page.click("#btnProtect");
  await page.fill("#size-num", "1"); await page.keyboard.press("Enter");
  await page.mouse.click(...spot(0.5, 0.15)); await page.mouse.move(5, 5); await settle();
  assert.equal((await changes(limited)).n, 1, "o pincel de 1 px mudou outro tanto de pontos");
  await page.keyboard.press("Control+z"); await settle();
  // um retângulo: o traço, depois preenchido, e o Ctrl+Z desfaz um de cada vez
  await page.keyboard.press("u"); await page.click("[data-kind=rect]");
  await page.mouse.move(...spot(0.42, 0.08)); await page.mouse.down(); await page.mouse.move(...spot(0.58, 0.22), { steps: 6 }); await page.mouse.up(); await settle();
  const frame = await canvas(), thin = await changes(limited);
  assert.ok([0.42, 0.08, 0.58, 0.22].every((v, i) => Math.abs(thin.box[i] - v) < 0.03), `o retângulo saiu do lugar: ${thin.box}`);
  await page.keyboard.press("p"); await settle();
  assert.ok((await changes(limited)).n > thin.n * 2, "o retângulo não foi preenchido");
  await shot("11-formas");
  await page.keyboard.press("Control+z"); await settle(); assert.equal(await canvas(), frame, "Ctrl+Z não tirou o preenchimento");
  await page.keyboard.press("Control+z"); await settle(); assert.equal(await canvas(), limited, "Ctrl+Z não tirou o retângulo");
  await page.keyboard.press("b");
  assert.equal(await canvas(), limited);
  await page.keyboard.press("Escape");
  assert.ok(await page.isVisible("#tab-fx"), "o Esc não voltou aos efeitos");

  // uma edição da 1.10.0 à 1.11.2 em que a área é só da fita: o arquivo é o mesmo, com o nome do efeito junto do número da camada
  await settle(); await crash();
  const edits = path.join(data, "edits"), old = fs.readdirSync(edits).filter(f => f.endsWith(".json")).map(f => path.join(edits, f)).filter(f => Object.keys(JSON.parse(fs.readFileSync(f)).masks || {}).length);
  assert.equal(old.length, 1, "uma edição só devia ter máscara");
  const doc = JSON.parse(fs.readFileSync(old[0])), { [doc.sel]: area5, ...others5 } = doc.masks;
  assert.ok(area5, "a camada da fita não tem máscara no arquivo");
  doc.masks = { ...others5, [doc.sel + ".vhsOn"]: area5 }; fs.writeFileSync(old[0], JSON.stringify(doc));
  await start(); await opened("foto.jpg", `${W} × ${H}`); await settle();
  const limitedBefore = await canvas();
  await placed(bare, "a fita da edição antiga");
  // o Vale para aparece para ela, e Limpar tira a área
  await page.click('[data-tab="mask"]');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#aim option")].filter(o => !o.hidden).map(o => o.value)), ["", "vhsOn"]);
  await page.selectOption("#aim", "vhsOn"); await page.click("#btnMaskClear"); await page.mouse.move(5, 5); await settle();
  assert.equal(await canvas(), tape, "Limpar não tirou a área da fita");
  assert.ok(await page.isHidden("#aimControls"), "o Vale para continuou sem nenhuma área");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), limitedBefore, "Ctrl+Z não devolveu a área da fita");
  assert.ok(await page.isVisible("#aimControls"), "o Vale para não voltou com a área");
  // passada para outra camada, a fita leva a área com ela, como máscara, e pega no mesmo lugar
  const names = await layers();
  await page.click('[data-tab="fx"]'); await page.click("#vhsOn-move"); await page.mouse.move(5, 5); await settle();
  assert.equal(await page.textContent("#layers li.on .name"), "Fita VHS"); assert.equal((await layers()).length, names.length + 1);
  assert.ok(await page.isDisabled("#vhsOn-move"), "sozinha na camada, a fita ainda tinha para onde ir");
  await placed(bare, "a fita na camada dela");
  await shot("11-outra-camada");
  await page.click('[data-tab="mask"]'); assert.ok(await page.isHidden("#aimControls") && await page.isEnabled("#btnMaskClear"), "a área não virou a máscara da camada");
  await page.keyboard.press("Control+z"); await settle();
  assert.deepEqual(await layers(), names); assert.equal(await canvas(), limitedBefore, "Ctrl+Z não devolveu a fita à camada de antes");
  await page.click('[data-tab="fx"]');

  // os efeitos sem um passo só deles: cada um muda a imagem, e a ponta do eco vai para onde o mouse a leva
  await page.click("#btnNew"); await settle();
  const under = await canvas(), tail = async () => [await page.inputValue("#echoDist-num"), await page.inputValue("#echoAngle-num")].join(), seenBy = {}, others = ["bitsOn", "bendOn", "splitOn", "waveOn", "lensOn", "washOn", "hazeOn", "decoOn", "lowOn", "ditherOn", "crtOn", "skyOn", "waterOn", "falseOn"];
  for (const k of [...others, "echoOn"]) {
    await page.click(`label:has(#${k})`); await settle(); seenBy[k] = await canvas();
    if (k !== "echoOn") await page.click(`label:has(#${k})`);
  }
  assert.equal(new Set([under, ...Object.values(seenBy)]).size, others.length + 2, "um dos efeitos não mudou a imagem");
  await page.mouse.move(...spot(0.5, 0.5)); await page.mouse.down(); await page.mouse.move(...spot(0.7, 0.3), { steps: 12 }); await page.mouse.up(); await settle();
  assert.equal(await tail(), "47 px,34°", "a ponta do eco não foi para onde o mouse a levou"); assert.notEqual(await canvas(), seenBy.echoOn);
  for (const k of others) await page.click(`label:has(#${k})`);
  await settle(); await shot("12-efeitos");
  // em JPEG porque o PNG disto, com mais de 50 MB, derruba a ligação do Playwright com a janela
  assert.equal((await exportTo("efeitos.jpg")).readUInt16BE(0), 0xffd8, "o .jpg não é JPEG");
  // o vidro do CRT fica do tamanho do corte, com os cantos pretos
  await page.keyboard.press("c"); await page.click('[data-ratio="1:1"]'); await page.click("#btnCropDone"); await settle();
  assert.deepEqual(await page.evaluate(() => { const v = document.getElementById("view"), x = v.getContext("2d"); return [[0, 0], [v.width - 1, 0], [0, v.height - 1], [v.width - 1, v.height - 1]].map(p => [...x.getImageData(...p, 1, 1).data].join()); }), Array(4).fill("0,0,0,255"), "o vidro não acompanhou o corte");
  for (let i = 0; i < 2 + others.length; i++) await page.keyboard.press("Control+z");
  await settle();
  assert.equal(await tail(), "0 px,90°"); await shows(seenBy.echoOn, "Ctrl+Z não devolveu o eco");
  await page.click("#btnDelete"); await settle();
  assert.equal(await canvas(), under);

  // um texto por cima de tudo: as palavras, o estilo, o lugar e o tamanho, mexidos na própria foto
  const wordless = await canvas(), others0 = await layers();
  await page.keyboard.press("a"); await until("o texto novo", () => document.activeElement.id === "say");
  await page.keyboard.type("Olá, Windows"); await page.keyboard.press("Escape"); await settle();
  assert.deepEqual(await layers(), ["Olá, Windows", ...others0]);
  await preset("s:Weirdcore"); await settle();
  assert.equal(await page.inputValue("#say"), "Olá, Windows", "o estilo trocou as palavras");
  const middle = ({ box: [x0, y0, x1, y1] }) => [(x0 + x1) / 2, (y0 + y1) / 2], close = (a, b, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.02, `${msg}: ${a} e ${b}`));
  const written = await canvas(), text0 = await changes(wordless);
  close(middle(text0), [0.5, 0.5], "o texto novo não está no meio");
  await page.mouse.move(...spot(0.5, 0.5)); await page.mouse.down(); await page.mouse.move(...spot(0.6, 0.8), { steps: 12 }); await page.mouse.up(); await page.mouse.move(5, 5); await settle();
  const text1 = await changes(wordless);
  close(middle(text1), [0.6, 0.8], "o texto não foi para onde o mouse o levou");
  const letter = async () => parseFloat(await page.inputValue("#t-size-num")), small = await letter(), [cx, cy] = middle(text1), corner = [text1.box[2], text1.box[3]], away = k => [cx + (corner[0] - cx) * k, cy + (corner[1] - cy) * k];
  const [hx, hy] = spot(...corner); await page.mouse.move(hx + 5, hy + 5); await page.mouse.down(); await page.mouse.move(...spot(...away(0.5)), { steps: 12 }); await page.mouse.up(); await page.mouse.move(5, 5); await settle();
  assert.ok(await letter() < small * 0.65, `puxar o canto não mudou o tamanho: ${small} e ${await letter()}`);
  for (let i = 0; i < 2; i++) await page.keyboard.press("Control+z");
  await settle();
  assert.equal(await canvas(), written, "Ctrl+Z não devolveu o texto ao meio");
  // todas as fontes abrem, e os ideogramas dos estilos têm desenho neste Windows: sem ele, sairiam todos com o mesmo quadradinho
  assert.deepEqual(await page.evaluate(async () => {
    await Lettering.load(Object.keys(Lettering.FONTS).map(font => ({ ...Lettering.BASE, font })));
    const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true }), bad = [];
    for (const [name, { say, text }] of Object.entries(TEXT_STYLES)) {
      const seen = new Map();
      for (const c of new Set(say.join("").match(/[\u3040-\u9fff]/g) || [])) {
        g.clearRect(0, 0, 300, 150); g.font = "60px " + Lettering.familyOf(text.font); g.fillText(c, 20, 90);
        const d = g.getImageData(0, 0, 120, 120).data.join(); if (seen.has(d) || !/[1-9]/.test(d)) bad.push(name + " " + c); seen.set(d, c);
      }
    }
    return bad;
  }), []);
  await shot("13-texto");
  // embaixo das outras camadas, o glitch delas pega no texto; e um que ninguém arrastou se ajeita no corte
  await preset("s:VHS"); await page.click("label:has(#t-hurt)"); await settle();
  assert.deepEqual(await layers(), [...others0.slice(0, -1), "Olá, Windows", others0.at(-1)]);
  assert.notEqual(await canvas(), wordless);

  // corte: vale na tela, no arquivo e depois de reabrir, e não mexe no glitch
  const whole = await canvas(), stack = await layers();
  await page.keyboard.press("c"); await page.click('[data-ratio="1:1"]'); await settle();
  await shot("14-corte");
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
  await page.click("#layers li:first-child .name"); await page.click('[data-tab="color"]');      // voltou com o texto escolhido, e as predefinições são das camadas de glitch
  await until("as predefinições salvas", () => ["u:Da 0.5.0", "u:Teste e2e"].every(k => document.querySelector(`.tile[data-key="${k}"]`)));
  await shot("15-de-volta");

  // a mudança vai para o disco sem esperar a imagem: aqui ela nunca fica pronta, o app cai, e nada se perde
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
  await shot("16-raw");
  await page.keyboard.press("Control+z"); await settle();
  assert.equal(await canvas(), plain, "Ctrl+Z não desfez a revelação");
  for (const name of ["raw.png", "raw.jpg"]) {
    await exportTo(name);
    assert.deepEqual(props(name), ["Canon EOS RP", "RF35mm F1.8 MACRO IS STM", 35, 1 / 400, 1.8, 800, 1, 6240, 4160], `os dados da câmera não foram para ${name}`);
  }
  await page.keyboard.press("i");
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#infoCamera, #infoLens, #infoList dd")].slice(0, 6).map(n => n.textContent)),
    ["Canon EOS RP", "RF35mm F1.8 MACRO IS STM", "35 mm", "1/400 s", "f/1.8", "800"]);
  await shot("17-info");

  // as exportadas: só elas, com a miniatura, e a grande
  await page.keyboard.press("Shift+E");
  const doneNames = () => page.evaluate(() => [...document.querySelectorAll("#done .name")].map(n => n.textContent).sort());
  const all = ["cortadaPNG", "efeitosJPG", "rawJPG", "rawPNG", "saidaJPG", "saidaPNG"];
  await until("as exportadas", () => { const all = [...document.querySelectorAll("#done img")]; return all.length === 6 && all.every(i => i.naturalWidth > 0); });
  assert.deepEqual(await doneNames(), all);
  await shot("18-exportadas");
  await page.click("#done .cell");
  await until("a imagem grande", () => document.getElementById("seeImage").naturalWidth === 6240);
  await shot("19-grande");
  await page.click("#btnSeeFolder");
  // no Windows do GitHub a pasta abre, mas nem a função do próprio Windows deixa o arquivo escolhido: confere só a pasta
  const windowsAt = () => execFileSync("pwsh", ["-NoProfile", "-Command", "(New-Object -ComObject Shell.Application).Windows() | % { $_.Document.Folder.Self.Path }"]).toString().split(/\r?\n/);
  for (let i = 0; !windowsAt().includes(out); i++) { assert.ok(i < 10, `o Explorador não abriu em ${out}: ${windowsAt()}`); await wait(1500); }
  await page.keyboard.press("Escape");
  // com a pasta padrão, exportar não abre janela nem troca um arquivo que já existe
  const saves = path.join(out, "minhas exportações"); fs.mkdirSync(saves);
  await page.click("#btnDoneFolder"); answerDialog("Pasta das exportações", saves);
  await until("a pasta padrão", dir => document.getElementById("doneFolder").textContent === dir, saves);
  await page.keyboard.press("e");
  for (const name of ["IMG_0001-glitch.png", "IMG_0001-glitch 2.png"]) {
    await page.keyboard.press("Control+e"); await info(`Salvo em "minhas exportações": ${name}$`);
    assert.deepEqual(pngSize(fs.readFileSync(path.join(saves, name))), [6240, 4160]);
  }
  await page.keyboard.press("Control+Shift+E"); answerDialog("Exportar", path.join(out, "outra.jpg")); await info("Salvo: outra.jpg$");
  fs.rmSync(path.join(out, "outra.jpg"));
  await page.keyboard.press("Shift+E");
  await until("as novas na lista", () => document.querySelectorAll("#done .cell").length === 8);
  await page.click("#btnDoneAsk"); await page.keyboard.press("e");
  assert.ok(await page.isHidden("#btnExportAs"));

  // o texto do post vai para a área de transferência do Windows, com os dados da foto
  await page.keyboard.press("l");
  await page.fill("#postPhrase", "testing a new app");
  await page.click("#btnPostCopy");
  await until("a legenda copiada", () => document.getElementById("btnPostCopy").textContent === "Copiado!");
  const clip = execFileSync("pwsh", ["-NoProfile", "-Command", "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Clipboard -Raw)))"]);
  assert.equal(Buffer.from(clip.toString(), "base64").toString().replace(/\r/g, "").trim(),
    "ᵗᵉˢᵗⁱⁿᵍ ᵃ ⁿᵉʷ ᵃᵖᵖ\nf / 1.8\n35 mm\nISO 800\n-------------\n#photography #glitchcore #glitch");
  await shot("20-legenda");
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

  // uma cópia da foto: começa com a edição dela, segue sozinha, e o app reabre nela; o arquivo não é duplicado
  await preset("b:Neon"); await settle();
  const first = await canvas(), size = `${W} × ${H}`;
  await page.click("#btnClone"); await opened("praia.jpg cópia 1 ·", size); await settle();
  assert.equal(await canvas(), first, "a cópia não começou com a edição da foto");
  assert.ok(await page.evaluate(() => { const h = document.querySelector("header"); return h.scrollWidth <= h.clientWidth; }), "os botões do topo não cabem na janela");
  await preset("b:Chuva"); await settle();
  const second = await canvas(); assert.notEqual(second, first);
  await shot("21-copia");
  await page.keyboard.press("Control+Shift+D"); await opened("praia.jpg cópia 2 ·", size); await settle();
  assert.ok(![first, second].includes(await canvas()), "a cópia limpa veio com edição");
  await pick("film", "praia.jpg"); await opened("praia.jpg", size); await settle();
  assert.equal(await canvas(), first, "mexer na cópia mudou a foto");
  await pick("film", "praia.jpg (cópia 1)"); await opened("praia.jpg cópia 1 ·", size);
  await settle(); await crash(); await start();
  await opened("praia.jpg cópia 1 ·", size); await settle();
  assert.equal(await canvas(), second, "o app não reabriu na cópia");
  await page.keyboard.press("g");
  assert.deepEqual(await listed("grid"), ["praia.jpg", "praia.jpg (cópia 1)", "praia.jpg (cópia 2)"]);
  await page.hover('#grid .cell[title="praia.jpg (cópia 1)"]'); await shot("22-copias");
  const trash = page.locator('#grid .cell[title="praia.jpg (cópia 1)"] .erase');
  await trash.click(); await trash.click();
  await until("a cópia apagada", () => document.querySelectorAll("#grid .cell").length === 2);
  await pick("grid", "praia.jpg"); await opened("praia.jpg", size); await settle();
  assert.equal(await canvas(), first, "apagar a cópia mexeu na foto");
  assert.deepEqual(fs.readdirSync(outra), ["praia.jpg"]);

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
