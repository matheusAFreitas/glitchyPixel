// Testa os textos em cima da foto sem abrir o app: node --test scripts/text.test.js
// O navegador é quem desenha as letras. Aqui elas são retângulos, todas da mesma largura.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f)), FONTS = path.join(__dirname, "..", "frontend", "fonts");
global.OffscreenCanvas = class {
  constructor(width, height) { Object.assign(this, { width, height }); }
  getContext() { return { canvas: this, measureText: t => { const w = 630 * [...t].length; return { width: w, actualBoundingBoxLeft: -35, actualBoundingBoxRight: w - 35, actualBoundingBoxAscent: 700, actualBoundingBoxDescent: 0 }; } }; }
};
global.FontFace = class { load() { return Promise.resolve(); } };
global.self = { fonts: { add() {} } };
const Engine = global.Engine = front("engine.js");
global.Mask = front("mask.js"); global.Develop = front("develop.js"); global.Contour = front("contour.js");
const Lettering = global.Lettering = front("lettering.js"), TextBox = global.TextBox = front("textbox.js"), Layers = global.Layers = front("layers.js");
const Controls = front("controls.js"), Random = front("random.js"), { TEXT_STYLES, TEXT_PHRASES } = front("styles.js"), { BUILTIN_PRESETS: PRESETS } = front("presets.js");

const text = more => ({ ...Lettering.BASE, say: "oi", ...more }), near = (a, b, msg, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${msg || "perto"}: ${a} e ${b}`);
const SPOTS = { deitada: [1200, 800], "em pé": [800, 1200], tira: [1200, 260], quadrada: [900, 900] }, all = (w, h) => ({ x: 0, y: 0, w, h });
// o texto dentro da área, com o que sobra em cada lado
const inside = (T, w, h, area, msg) => {
  const q = TextBox.of(T, w, h), at = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => TextBox.out(q, q.box[i], q.box[j]));
  for (const [x, y] of at) assert.ok(x > area.x - 1 && x < area.x + area.w + 1 && y > area.y - 1 && y < area.y + area.h + 1, `${msg}: ${Math.round(x)}, ${Math.round(y)}`);
};
// as frases prontas são em inglês ou japonês: o português é de quem escreve
const foreign = say => /^[ -~\n\u3040-\u9fff]+$/.test(say);
// um texto com as chaves que o painel sabe mexer, cada uma dentro do que ele deixa
function valid(name, T) {
  const known = new Map(Controls.TEXT.flatMap(g => g.controls).map(c => [c.k, c]));
  for (const [k, v] of Object.entries(T)) {
    if (["say", "seed", "title"].includes(k)) continue;
    if (k === "place") { assert.ok(v.length === 2 && v.every(p => p >= 0 && p <= 1), name); continue; }
    const c = known.get(k);
    assert.ok(c, `${name}: ${k} não está no painel`);
    if (c.t === "color") assert.match(v, /^#[0-9a-f]{6}$/, `${name}: ${k}`);
    else if (c.options) assert.ok(c.options.some(([o]) => o === v), `${name}: ${k} = ${v}`);
    else if (c.t === "toggle") assert.equal(typeof v, "boolean", `${name}: ${k}`);
    else assert.ok(v >= c.min && v <= c.max, `${name}: ${k} = ${v}`);
  }
}

test("cada estilo só usa o que o painel sabe mexer", () => {
  for (const [name, { say, mode, text: T }] of Object.entries(TEXT_STYLES)) {
    valid(name, T);
    assert.ok(say.length > 1 && say.every(s => s.trim()), name + ": frases"); assert.ok(say.every(foreign), name + ": frase com acento"); assert.equal(new Set(say).size, say.length, name + ": frase repetida");
    if (mode) assert.ok(Controls.LAYER.find(c => c.k === "mode").options.some(([o]) => o === mode), name);
  }
  for (const k of Object.keys(Lettering.BASE)) if (!["say", "typed", "want", "place", "x", "y", "seed", "title"].includes(k)) assert.ok(Controls.TEXT.some(g => g.controls.some(c => c.k === k && c.base === Lettering.BASE[k])), k + " não tem controle");
  assert.equal(new Set(TEXT_PHRASES).size, TEXT_PHRASES.length); assert.ok(TEXT_PHRASES.every(foreign));
});

test("a janela de erro de uma linha só: a de agora é em inglês, e a guardada pela 1.11.0 não muda", () => {
  const title = T => Lettering.lay(text(T)).window.name;
  assert.equal(title({ back: "window" }), "Erro");
  assert.equal(title(TEXT_STYLES.Erro.text), "Error");
  assert.equal(title({ ...TEXT_STYLES.Erro.text, say: "sonho.exe\nacordou" }), "sonho.exe");
});

test("cada fonte tem o arquivo dela, e a licença de todas acompanha o app", () => {
  const licences = fs.readFileSync(path.join(FONTS, "LICENCAS.txt"), "utf8"), files = Object.values(Lettering.FONTS).map(f => f[1]).filter(Boolean);
  assert.equal(new Set(files).size, files.length);
  for (const f of files) assert.equal(fs.readFileSync(path.join(FONTS, f + ".woff2")).toString("latin1", 0, 4), "wOF2", f);
  for (const f of fs.readdirSync(FONTS)) if (f.endsWith(".woff2")) assert.ok(licences.includes(f), f + " sem licença");
});

test("um texto espera todas as fontes que ele usa", async () => {
  const file = path.join(__dirname, "..", "frontend", "lettering.js");
  for (const back of ["none", "bar", "window", "paper"]) for (const font of Object.keys(Lettering.FONTS)) for (const say of ["Erro\numa frase", "Erro\n"]) {
    delete require.cache[file];                // como num app recém-aberto, sem nenhuma fonte lida
    const L = require(file), T = { ...L.BASE, say, font, back };
    assert.ok(!L.loaded(T)); await L.load([T]); assert.ok(L.loaded(T));
    const G = L.lay(T);
    for (const f of [G.font, ...G.list.map(q => q.font)]) assert.ok(L.loaded({ ...L.BASE, font: f }), `${font}, ${back}: falta ${f}`);
  }
});

test("a linha quebra entre as palavras, e só uma palavra comprida demais é partida", () => {
  const rows = (say, wrap, more) => Lettering.lay(text({ say, wrap, ...more })).lines.map(l => l.cs.join(""));
  assert.deepEqual(rows("um texto que quebra", 0), ["um texto que quebra"]);
  assert.deepEqual(rows("um texto que quebra", 8), ["um texto", "que", "quebra"]);
  assert.deepEqual(rows("aa\n\nbb", 0), ["aa", "", "bb"]);
  assert.deepEqual(rows("abcdefgh", 3.7), ["abcd", "efgh"]);
  assert.deepEqual(rows("ação é", 0, { caps: "up" }), ["AÇÃO É"]); assert.deepEqual(rows("Oi Tchau", 0, { caps: "mix" }), ["oI tChAu"]);
  // o alinhamento só muda o começo de cada linha
  const start = align => Lettering.lay(text({ say: "comprida\noi", align })).lines.map(l => l.x), W = 0.9 * 8;
  near(start("left")[1], -W / 2); near(start("center")[1], -0.9); near(start("right")[1], W / 2 - 1.8);
});

test("um texto novo cabe em qualquer foto e em qualquer corte, com qualquer estilo", async () => {
  await Lettering.load([{ font: "mix" }, ...Object.values(TEXT_STYLES).map(s => s.text)]);
  for (const [photo, [w, h]] of Object.entries(SPOTS)) for (const [name, { say, text: T }] of Object.entries(TEXT_STYLES)) for (const s of [...say, "oi", "uma frase comprida que a pessoa escreveu sem pensar no tamanho"]) {
    for (const area of [all(w, h), { x: w * 0.3, y: h * 0.1, w: w * 0.5, h: h * 0.7 }]) {
      const now = TextBox.dress(null, { ...T, say: s }, w, h, area), whole = new Set(s.toLowerCase().split(/\s+/)); inside(now, w, h, area, `${name} numa foto ${photo}: ${s}`);
      for (const l of Lettering.lay(now).lines) for (const word of l.cs.join("").toLowerCase().split(/\s+/)) assert.ok(!word || whole.has(word), `${name} numa foto ${photo} partiu “${s}” em “${word}”`);
    }
  }
  // cada um no lugar que o estilo pede: a fita no alto à esquerda, a data embaixo à direita, a legenda embaixo, o resto no meio
  const [w, h] = SPOTS.deitada, box = (name, say) => { const T = TextBox.dress(null, { ...TEXT_STYLES[name].text, say }, w, h, all(w, h)), q = TextBox.of(T, w, h); return [q.cx + q.box[0], q.cy + q.box[1], q.cx + q.box[2], q.cy + q.box[3]]; };
  for (const say of ["REW", "PLAY\nSP 0:00:13"]) { const [x, y] = box("VHS", say); assert.ok(x > 40 && x < 75 && y > 40 && y < 60, "VHS " + [x, y]); }
  const [, , x, y] = box("Câmera", "98 12 25"), [a, , c, d] = box("Cinema", "Não olhe agora."), [, t, , b] = box("Dreamcore", "are you lost?");
  assert.ok(x > w - 80 && x < w - 40 && y > h - 60, "Câmera " + [x, y]); near((a + c) / 2, w / 2, "Cinema"); assert.ok(d > h - 90, "Cinema " + d); near((t + b) / 2, h / 2, "Dreamcore");
});

test("trocar de estilo fica com o que é da pessoa", () => {
  const [w, h] = SPOTS.deitada, a = all(w, h), dream = TEXT_STYLES.Dreamcore, fresh = TextBox.dress(null, { ...dream.text, say: "are you lost?" }, w, h, a);
  // sem mexer em nada, o texto passa a ser o do outro estilo, no lugar dele
  const swapped = TextBox.dress(fresh, { ...TEXT_STYLES["Câmera"].text, say: "98 12 25" }, w, h, a);
  assert.deepEqual([swapped.say, swapped.font, swapped.glowInk, swapped.charm], ["98 12 25", "digits", "#ff5a00", "none"]); assert.ok(swapped.x > 0.7 && swapped.y > 0.85);
  // o que ela escreveu, o lugar e o giro continuam, e as cores e a letra mudam
  const mine = { ...fresh, say: "meu texto", typed: true, place: null, x: 0.2, y: 0.3, spin: 20 }, dressed = TextBox.dress(mine, { ...TEXT_STYLES.Breakcore.text, say: "BREAKCORE" }, w, h, a);
  assert.deepEqual([dressed.say, dressed.typed, dressed.place, dressed.x, dressed.y, dressed.spin, dressed.font], ["meu texto", true, null, 0.2, 0.3, 20, "dela"]); assert.ok(dressed.want > 0);
  // com o tamanho escolhido por ela, o texto continua da mesma largura
  const sized = { ...mine, want: 0, size: 40, wrap: 6 }, wide = T => { const [x0, , x1] = TextBox.of(T, w, h).box; return x1 - x0; }, kept = TextBox.dress(sized, { ...TEXT_STYLES.Vaporwave.text, say: "" }, w, h, a);
  assert.deepEqual([kept.want, kept.wrap], [0, 6]); near(wide(kept), wide(sized), "largura", 2);
});

test("escrever mais, cortar a foto e guardar o lugar num estilo", () => {
  const [w, h] = SPOTS.deitada, a = all(w, h), fresh = TextBox.dress(null, { ...TEXT_STYLES.VHS.text, say: "PLAY" }, w, h, a), left = T => { const q = TextBox.of(T, w, h); return TextBox.out(q, q.box[0], 0); };
  // enquanto é automático, o tamanho se refaz e o texto continua no canto dele
  const longer = TextBox.settle({ ...fresh, say: "uma frase bem mais comprida do que a que estava aqui antes, que nem cabe numa linha" }, w, h, a);
  assert.ok(longer.wrap > 0); inside(longer, w, h, a, "frase comprida"); near(left(longer)[0], left(fresh)[0], "canto", 25); assert.deepEqual(TextBox.settle({ ...longer, say: "PLAY" }, w, h, a), fresh);
  // num corte, ele vai para o canto do corte
  const cut = { x: 500, y: 200, w: 400, h: 500 }, inCut = TextBox.settle(fresh, w, h, cut); inside(inCut, w, h, cut, "corte"); assert.ok(left(inCut)[0] < 540);
  // depois que a pessoa mexe, nada se refaz sozinho
  const mine = { ...fresh, want: 0, place: null, x: 0.9, y: 0.9, size: 200 }; assert.deepEqual(TextBox.settle(mine, w, h, cut), mine);
  // e, ao escrever, o lado em que o texto está alinhado é o que fica parado, também num texto girado
  for (const spin of [0, 50]) for (const align of ["left", "right", "center"]) {
    const was = { ...mine, x: 0.5, y: 0.5, size: 60, spin, align }, now = TextBox.keep(was, { ...was, say: "PLAY SP 0:00" }, w, h), end = T => { const q = TextBox.of(T, w, h); return TextBox.out(q, align === "left" ? q.box[0] : align === "right" ? q.box[2] : 0, 0); };
    end(now).forEach((v, i) => near(v, end(was)[i], `${align} a ${spin}°`, 0.2));
  }
  // o lugar guardado num estilo é o mesmo quando ele volta
  for (const at of [[0.3, 0.2], [0.7, 0.85], [0.5, 0.5]]) {
    const T = { ...fresh, place: null, x: at[0], y: at[1] }, back = TextBox.dress(null, { ...T, want: undefined, place: TextBox.placeOf(T, w, h, a), size: 56 }, w, h, a);
    near(back.x, at[0], "x", 0.002); near(back.y, at[1], "y", 0.002);
  }
});

test("o quadro na foto: cada alça faz uma coisa, também num texto girado", () => {
  const [w, h] = SPOTS.deitada, a = all(w, h), T = text({ say: "abcdef", size: 100, x: 0.5, y: 0.5 }), drag = (T, part, from, to, by = 0) => TextBox.drag(T, part, from, to, w, h, a, by);
  for (const spin of [0, 30, 90, -135]) {
    const t = { ...T, spin }, q = TextBox.of(t, w, h), at = (u, v) => TextBox.out(q, u, v), hit = (u, v) => TextBox.grab(q, ...at(u, v), 11, 26), [x0, y0, x1, y1] = q.box;
    assert.equal(hit(0, 0).k, "move"); assert.equal(hit(x1, y1).k, "size"); assert.equal(hit(x0 - 5, y0 + 4).k, "size"); assert.equal(hit(x1, (y0 + y1) / 2).k, "wrap"); assert.equal(hit((x0 + x1) / 2, y0 - 26).k, "turn"); assert.equal(hit(x1 + 40, 0), null);
    // um canto puxado para o dobro da distância dobra o texto, e o centro não anda
    const far = Math.hypot(...[x1, y1]), dir = [x1 / far, y1 / far];
    near(drag(t, hit(x1, y1), at(x1, y1), at(dir[0] * far * 2, dir[1] * far * 2)).set.size, 200, "dobro"); near(drag(t, hit(x1, y1), at(x1, y1), at(0, 0)).set.size, TextBox.SIZE[0], "mínimo");
    // um lado diz até onde a linha vai
    near(drag(t, hit(x1, 0), at(x1, 0), at(150, 40)).set.wrap, 3, "quebra");
  }
  assert.deepEqual([0, 45, 90, 135].map(spin => { const q = TextBox.of({ ...T, spin }, w, h); return TextBox.cursor(q, { k: "wrap", at: [q.box[2], 0] }); }), ["ew", "nwse", "ns", "nesw"]);
  // girar: a alça de cima segue o mouse e gruda de 45 em 45 graus
  const turn = (x, y) => drag(T, { k: "turn" }, [600, 300], [x, y]).set.spin;
  assert.equal(turn(700, 400), 90); assert.equal(turn(600, 500), 180); assert.equal(turn(500, 400), -90); assert.equal(turn(605, 300), 0); assert.equal(turn(660, 300), 31);
  // mover: gruda no meio da parte que aparece e não sai da foto
  const move = (dx, dy, area = a) => TextBox.drag(T, { k: "move" }, [600, 400], [600 + dx, 400 + dy], w, h, area, 7);
  assert.deepEqual(move(5, 90), { set: { x: 0.5, y: 0.6125 }, mids: [true, false] }); assert.deepEqual(move(-5000, 5000).set, { x: 0, y: 1 });
  assert.deepEqual(move(-297, 2, { x: 0, y: 0, w: 600, h: 800 }), { set: { x: 0.25, y: 0.5 }, mids: [true, true] });
});

/* ---------- na pilha de camadas ---------- */
const W = 48, H = 72, fxOf = (name, seed = 1977) => ({ ...Engine.BASE, ...PRESETS[name], seed }), same = (a, b, msg) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), msg);
const photo = () => { const d = new Uint8ClampedArray(W * H * 4); for (let p = 0, o = 0; o < d.length; p++, o += 4) { const x = p % W, y = (p / W) | 0; d[o] = x * 5; d[o + 1] = y * 3; d[o + 2] = 255 - y * 3; d[o + 3] = 255; } return d; };
// um texto de mentira: um retângulo da cor `ink`, com metade da força nas linhas ímpares
const painted = new Map();
Lettering.render = (T, w, h, s) => {
  painted.set(T.say, (painted.get(T.say) || 0) + 1);
  const x = Math.round(T.x * w), y = Math.round(T.y * h), pw = Math.round(20 * s), ph = Math.round(16 * s), data = new Uint8ClampedArray(pw * ph * 4), c = [1, 3, 5].map(i => parseInt(T.ink.slice(i, i + 2), 16));
  for (let o = 0; o < data.length; o += 4) { data.set(c, o); data[o + 3] = ((o / 4 / pw) | 0) % 2 ? 128 : 255; }
  return { x, y, w: pw, h: ph, data, apart: T.split ? [T.split, 0] : null };
};
Lettering.badge = (T, side) => new Uint8ClampedArray(side * side * 4);
const glitch = (id, name, more) => ({ id, ...Layers.NEW, fx: fxOf(name), ...more }), words = (id, more, T) => ({ id, ...Layers.NEW, fx: fxOf("Limpo"), text: { say: "t" + id, x: 0.2, y: 0.3, ink: "#ff8000", ...T }, ...more });
const screen = (R, layers, masks = {}, sel = 0) => R.frame({ dev: null, layers, masks, sel, thumb: 12 }), opened = () => { const R = Layers.renderer(); R.open({ w: W, h: H, data: photo() }); return R; };
const fresh = (layers, masks) => screen(opened(), layers, masks).image, whole = (layers, masks = {}) => Layers.full(photo(), W, H, 1, layers, Object.fromEntries(Object.entries(masks).map(([key, m]) => [key, () => m.data])));
const spot = (d, x, y) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 3)], IN = [15, 24], OUT = [40, 60];      // um ponto do retângulo e um fora dele

test("um texto entra por cima do que está embaixo dele, e só onde há letra", () => {
  const neon = fresh([glitch(1, "Neon")]), top = fresh([glitch(1, "Neon"), words(2)]);
  assert.deepEqual(spot(top, ...IN), [255, 128, 0]); assert.deepEqual(spot(top, ...OUT), spot(neon, ...OUT));
  const [x, y] = [15, 23]; spot(neon, x, y).forEach((v, i) => near(spot(top, x, y)[i], v + ([255, 128, 0][i] - v) * 128 / 255, "meio-tom", 1));
  // escondido ou sem opacidade, é como se ele não existisse
  same(fresh([glitch(1, "Neon"), words(2, { on: false })]), neon); same(fresh([glitch(1, "Neon"), words(2, { opacity: 0 })]), neon);
  // embaixo do glitch, ele é estragado junto com a foto, também pelas camadas que partem da foto limpa
  for (const over of ["below", "photo"]) { const under = fresh([words(2), glitch(1, "Neon", { over })]); assert.notDeepEqual(spot(under, ...IN), spot(neon, ...IN), over); assert.notDeepEqual(spot(under, ...IN), [255, 128, 0], over); assert.deepEqual(spot(under, ...OUT), spot(neon, ...OUT), over); }
  // mas um texto entre dois glitches não faz parte da foto para o de cima
  const between = fresh([glitch(1, "Térmico"), words(2), glitch(3, "Neon", { over: "photo" })]); same(between, neon);
});

test("a máscara, a mistura e a separação de cores de um texto", () => {
  const data = new Uint8ClampedArray(W * H).fill(255); for (let p = 0; p < W * H; p++) if (p % W < 18) data[p] = 0;
  const hidden = fresh([words(2)], { 2: { v: 1, data } }), clean = photo();
  assert.deepEqual(spot(hidden, ...IN), spot(clean, ...IN)); assert.deepEqual(spot(hidden, 20, 24), [255, 128, 0]);
  const [r, g, b] = spot(clean, ...IN); assert.deepEqual(spot(fresh([words(2, { mode: "difference" })]), ...IN), [255 - r, Math.abs(128 - g), b]);
  // o vermelho anda para um lado e o azul para o outro, e o verde fica
  const x0 = Math.round(0.2 * W), apart = fresh([words(2, {}, { split: 4, ink: "#ffffff" })]), at = x => spot(apart, x, 24), was = x => spot(clean, x, 24);
  assert.deepEqual([at(x0 - 3)[0], at(x0 - 3)[2]], [was(x0 - 3)[0], 255]); assert.deepEqual([at(x0 + 1)[0], at(x0 + 1)[1]], [was(x0 + 1)[0], 255]); assert.deepEqual([at(x0 + 21)[0], at(x0 + 21)[1]], [255, was(x0 + 21)[1]]);
});

test("com textos, a exportação sai igual à tela e a foto guardada não muda", () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, one = a => a[Math.floor(rnd() * a.length)], names = Object.keys(PRESETS);
  for (let k = 0; k < 160; k++) {
    const list = Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, i) => {
      const more = { on: rnd() < 0.85, opacity: one([100, 100, 60, 0]), mode: one(["normal", "normal", "screen", "xor", "difference"]) };
      return rnd() < 0.5 ? words(i + 1, more, { x: rnd() * 1.1 - 0.2, y: rnd() * 1.1 - 0.2, split: rnd() < 0.3 ? 3 : 0, ink: one(["#ffffff", "#ff8000", "#101010"]) }) : glitch(i + 1, one(names), { ...more, over: one(["below", "photo"]), keep: one(["below", "color"]) });
    });
    const masks = {}; for (const l of list) if (rnd() < 0.3) { const data = new Uint8ClampedArray(W * H), cut = rnd() * W; for (let p = 0; p < data.length; p++) data[p] = Math.max(0, Math.min(255, (p % W - cut) * 40)); masks[l.id] = { v: l.id, data }; }
    const R = opened(), first = screen(R, list, masks), text = JSON.stringify(list.map(l => [l.text ? "texto" : "glitch", l.on, l.opacity, l.mode, l.over, !!masks[l.id]]));
    same(first.image || photo(), whole(list, masks), text);
    // esconder tudo mostra a foto como ela era
    same(screen(R, list.map(l => ({ ...l, on: false })), masks).image || photo(), photo(), "a foto mudou: " + text);
  }
});

test("mexer num glitch não desenha o texto de novo, e mexer no texto não refaz o glitch de baixo", () => {
  const R = opened(), list = [glitch(1, "Neon"), words(2), words(3, {}, { x: 0.4 })], times = () => ["t2", "t3"].map(t => painted.get(t) || 0);
  screen(R, list); const [a, b] = times();
  screen(R, [{ ...list[0], fx: fxOf("Térmico") }, ...list.slice(1)]); assert.deepEqual(times(), [a, b]);
  const moved = [list[0], words(2, {}, { x: 0.5 }), list[2]], out = screen(R, moved).image; assert.deepEqual(times(), [a + 1, b]); same(out, fresh(moved));
});

test("o estilo aleatório só sorteia o que o painel sabe mexer, e a letra sempre aparece", () => {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, seen = new Set();
  for (let k = 0; k < 3000; k++) {
    const { text: T, mode } = Random.text(rnd), full = { ...Lettering.BASE, ...T };
    valid("sorteado", T); assert.ok(mode === undefined || mode === "difference"); assert.equal("say" in T, false);
    assert.ok(full.edge || full.edge2 || full.glow || full.deep || full.back !== "none" || full.echo, JSON.stringify(T));
    seen.add(T.font);
  }
  assert.ok(seen.size > 12, [...seen].join());
});
