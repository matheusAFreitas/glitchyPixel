// Testa o empilhamento das camadas sem abrir o app: node --test scripts/layers.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
const Mask = global.Mask = front("mask.js");
global.Contour = front("contour.js");
global.Develop = front("develop.js");
const Layers = front("layers.js"), PRESETS = front("presets.js");

const W = 48, H = 72, N = W * H * 4;
const fxOf = (name, seed = 1977) => ({ ...Engine.BASE, ...PRESETS[name], seed });
const layer = (id, fx, more) => ({ id, ...Layers.NEW, fx, ...more });
const lone = fx => Engine.run(photo(), W, H, 1, fx, Engine.lutsFor(fx).u);
const same = (a, b, msg) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), msg);

function photo() {
  const d = new Uint8ClampedArray(N);
  for (let p = 0, o = 0; o < N; p++, o += 4) {
    const x = p % W, y = (p / W) | 0;
    d[o] = x * 5; d[o + 1] = y * 3 + (x > 20 && x < 26 ? 90 : 0); d[o + 2] = 255 - y * 3; d[o + 3] = 255;
  }
  return d;
}
function mask(rng) {
  const m = new Uint8ClampedArray(W * H), x0 = rng() * W, y0 = rng() * H, r = 6 + rng() * 25;
  for (let p = 0; p < m.length; p++) m[p] = Math.max(0, Math.min(255, (Math.hypot((p % W) - x0, ((p / W) | 0) - y0) - r) * 60));
  return m;
}
const frame = (R, layers, masks = {}, sel = 0) => R.frame({ dev: null, layers, masks, sel, thumb: 12 });
const fresh = (layers, masks) => { const R = Layers.renderer(); R.open({ w: W, h: H, data: photo() }); return frame(R, layers, masks).image; };
const whole = (layers, masks = {}) => Layers.full(photo(), W, H, 1, layers, l => (masks[l.id] ? masks[l.id].data : null));

test("uma camada só sai igual ao que as versões sem camadas faziam", () => {
  for (const name of Object.keys(PRESETS)) {
    const list = [layer(1, fxOf(name))];
    same(fresh(list), lone(fxOf(name)), "tela: " + name);
    same(whole(list), lone(fxOf(name)), "exportação: " + name);
  }
});

test("cada curva tem o seu traçado, e um nome só vale para as três", () => {
  const P = { ...fxOf("Derretido"), src: "chan" }, WAYS = ["linear", "smooth", "step"], luts = interp => Engine.lutsFor({ ...P, interp });
  assert.equal(new Set(WAYS.map(w => String(luts(w).u.g))).size, 3);
  for (const r of WAYS) for (const g of WAYS) for (const b of WAYS) {
    const mix = luts({ r, g, b });
    assert.deepEqual([mix.u.r, mix.u.g, mix.u.b], [luts(r).u.r, luts(g).u.g, luts(b).u.b], [r, g, b].join());
    if (r === g && g === b) assert.deepEqual(mix, luts(r));
  }
  const list = [layer(1, { ...P, interp: { r: "step", g: "linear", b: "smooth" } })];
  same(fresh(list), whole(list), "a exportação difere da tela");
});
test("cada efeito tem o seu sorteio, e sem ele vale o da camada", () => {
  const KEYS = { bitsOn: "bitsSeed", moshOn: "moshSeed", blocksOn: "blocksSeed", syncOn: "syncSeed", smearOn: "smearSeed", echoOn: "echoSeed", splitOn: "splitSeed", waveOn: "waveSeed", vhsOn: "vhsSeed" };
  assert.deepEqual(Object.values(KEYS).sort(), Object.keys(Engine.BASE).filter(k => k.endsWith("Seed")).sort());
  for (const [on, key] of Object.entries(KEYS)) {
    const run = more => lone({ ...Engine.BASE, src: "chan", blocksDensity: 40, lineProb: 60, vhsDrop: 150, splitVary: 100, [on]: true, ...more }), old = run({ seed: 5 });
    same(run({ seed: 9, [key]: 5 }), old, key + ": o número próprio não valeu");
    for (const other of Object.values(KEYS)) if (other !== key) same(run({ seed: 5, [other]: 77 }), old, `${other} mexeu em ${on}`);
    assert.ok(!Buffer.from(run({ seed: 5, [key]: 6 })).equals(Buffer.from(old)), key + ": outro número deu o mesmo desenho");
  }
});

test("sem camadas, ou com todas apagadas, sobra a foto", () => {
  for (const list of [[], [layer(1, fxOf("Térmico"), { on: false })], [layer(1, fxOf("Térmico"), { opacity: 0 })]]) {
    same(fresh(list), photo()); same(whole(list), photo());
  }
});

test("a camada de cima parte da de baixo ou da foto original", () => {
  const a = fxOf("Neon"), b = fxOf("Derretido");
  const under = lone(a), both = Engine.run(under, W, H, 1, b, Engine.lutsFor(b).u);
  same(whole([layer(1, a), layer(2, b)]), both);
  same(whole([layer(1, a), layer(2, b, { over: "photo" })]), lone(b));
});

test("modos, opacidade e máscara", () => {
  const px = (b, t, mode, opacity = 100, m = null) =>
    [...Layers.blend(new Uint8ClampedArray(4), Uint8ClampedArray.from([...b, 255]), Uint8ClampedArray.from([...t, 255]), mode, opacity, m === null ? null : Uint8Array.of(m))].slice(0, 3);
  const b = [200, 100, 50], t = [50, 100, 250];
  assert.deepEqual(px(b, t, "normal"), t);
  assert.deepEqual(px(b, t, "normal", 0), b);
  assert.deepEqual(px(b, t, "normal", 50), [125, 100, 150]);
  assert.deepEqual(px(b, t, "normal", 100, 0), b);
  assert.deepEqual(px(b, t, "darken"), [50, 100, 50]);
  assert.deepEqual(px(b, t, "lighten"), [200, 100, 250]);
  assert.deepEqual(px(b, t, "multiply"), [39, 39, 49]);
  assert.deepEqual(px(b, t, "screen"), [211, 161, 251]);
  assert.deepEqual(px(b, t, "add"), [250, 200, 255]);
  assert.deepEqual(px(b, t, "difference"), [150, 0, 200]);
  assert.deepEqual(px(b, t, "xor"), [250, 0, 200]);
  for (const mode of Object.keys(Layers.MODES)) {
    assert.deepEqual(px(b, t, mode, 0), b, mode + " com opacidade zero");
    const out = px([128, 128, 128], [128, 128, 128], mode);
    assert.ok(out.every(v => v >= 0 && v <= 255), mode);
  }
  const Y = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  assert.ok(Math.abs(Y(px(b, t, "color")) - Y(b)) < 1.5, "Cor mantém o brilho de baixo");
  assert.ok(Math.abs(Y(px(b, t, "luma")) - Y(t)) < 1.5, "Luminosidade traz o brilho da camada");
});

test("a área protegida mostra o de baixo, ou a cor das curvas", () => {
  const fx = fxOf("Derretido"), color = new Uint8ClampedArray(N), none = { 1: { v: 1, data: new Uint8ClampedArray(W * H) } };
  Engine.run(photo(), W, H, 1, fx, Engine.lutsFor(fx).u, { color });
  for (const make of [fresh, whole]) {
    same(make([layer(1, fx)], none), photo());
    same(make([layer(1, fx, { keep: "color" })], none), color);
  }
});

/* Mexe em pilhas ao acaso. O que a tela guarda entre um quadro e outro tem de
   dar o mesmo que calcular do zero, e o mesmo que a exportação. */
test("mil mudanças ao acaso: tela, cálculo do zero e exportação concordam", () => {
  const rng = Engine.mulberry32(42), pick = a => a[(rng() * a.length) | 0], names = Object.keys(PRESETS), modes = Object.keys(Layers.MODES);
  const R = Layers.renderer(); R.open({ w: W, h: H, data: photo() });
  let list = [], masks = {}, id = 1, v = 1, shown = photo();
  for (let i = 0; i < 1000; i++) {
    const l = list.length && pick(list), r = rng();
    if (!l || (r < 0.12 && list.length < 5)) list.splice((rng() * (list.length + 1)) | 0, 0, layer(id++, fxOf(pick(names), (rng() * 1e6) | 0)));
    else if (r < 0.2) { list = list.filter(o => o !== l); delete masks[l.id]; }
    else if (r < 0.3) l.on = !l.on;
    else if (r < 0.4) l.opacity = pick([0, 35, 100, 100]);
    else if (r < 0.5) l.mode = pick([...modes, "normal", "normal"]);
    else if (r < 0.6) l.over = pick(["below", "photo"]);
    else if (r < 0.65) { l.keep = pick(["below", "color"]); l.hold = rng() < 0.5; }
    else if (r < 0.8) { if (masks[l.id] && rng() < 0.4) delete masks[l.id]; else masks[l.id] = { v: v++, data: mask(rng) }; }
    else if (r < 0.9) { list.splice(list.indexOf(l), 1); list.splice((rng() * (list.length + 1)) | 0, 0, l); }
    else l.fx = { ...l.fx, exposure: rng() * 2 - 1, sortOn: rng() < 0.6, sortSkip: pick(["", "", "r", "gb", "n"]), bitsOn: rng() < 0.3, echoOn: rng() < 0.3, echoOf: pick(["all", "light", "dark"]), splitOn: rng() < 0.3, splitWay: pick(["line", "fan", "out"]),
      waveOn: rng() < 0.3, waveAxis: pick(["rows", "cols", "both"]), ditherOn: rng() < 0.2, ditherInk: pick(["photo", "gb", "cga"]), ditherWay: pick(["grid", "loose", "dots"]), crtOn: rng() < 0.2, crtWay: pick(["slots", "dots", "stripes"]), crtSize: pick([4, 9, 20]) };
    const sel = rng() < 0.8 && list.length ? pick(list).id : 0, res = frame(R, list, masks, sel);
    if (res.image) shown = res.image;
    if (i % 5) continue;
    const what = `passo ${i}: ${JSON.stringify(list.map(o => [o.on, o.opacity, o.mode, o.over, o.keep, o.hold, o.fx.sortOn, o.fx.sortSkip, !!masks[o.id]]))}`;
    same(shown, fresh(list, masks), "guardado, " + what);
    same(shown, whole(list, masks), "exportação, " + what);
    if (sel) assert.equal(res.hist.reduce((a, b) => a + b), 3 * W * H, "histograma, " + what);
  }
});

test("só manda de novo o que mudou", () => {
  const R = Layers.renderer(), list = [layer(1, fxOf("Neon")), layer(2, fxOf("Térmico"))];
  R.open({ w: W, h: H, data: photo() });
  const a = frame(R, list, {}, 2);
  assert.ok(a.image && a.input && a.thumbs.length === 2);
  const b = frame(R, list, {}, 2);
  assert.ok(!b.image && !b.input && !b.thumbs.length && b.hist);
  list[1].opacity = 50;
  const c = frame(R, list, {}, 2);
  assert.ok(c.image && !c.thumbs.length, "a opacidade não refaz o glitch");
});

test("miniaturas de qualquer tamanho", () => {
  const R = Layers.renderer(); R.open({ w: W, h: H, data: photo() });
  for (const name of Object.keys(PRESETS)) for (const [tw, th] of [[12, 8], [96, 64], [5, 40]])
    assert.equal(R.tile({ layers: [layer(1, fxOf(name))], tw, th }).length, tw * th * 4);
});
