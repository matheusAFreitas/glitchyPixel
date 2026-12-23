// Testa o contorno do arrasto sem abrir o app: node --test scripts/contour.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
global.Mask = front("mask.js"); global.Develop = front("develop.js");
const Contour = global.Contour = front("contour.js"), Layers = front("layers.js");

/* Uma torre com janelas no meio, dois prédios mais baixos dos lados e céu com
   nuvens. A foto é girada para o céu ficar do lado para onde os riscos vão: `u`
   anda pelos riscos e `v` é a distância até a borda em que eles acabam. */
const ACROSS = 150, DEEP = 220, DIRS = ["up", "down", "left", "right"];
const roof = u => (u >= 45 && u < 105 ? 80 + ((u - 45) >> 3) : u < 45 ? 150 : 175);
const upright = dir => dir === "up" || dir === "down", far = dir => dir === "down" || dir === "right";
function scene(dir, zoom = 1) {
  const [w, h] = (upright(dir) ? [ACROSS, DEEP] : [DEEP, ACROSS]).map(n => n * zoom), d = new Uint8ClampedArray(w * h * 4);
  const each = f => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = Math.floor((upright(dir) ? y : x) / zoom); f(Math.floor((upright(dir) ? x : y) / zoom), far(dir) ? DEEP - 1 - v : v, (y * w + x) * 4); } };
  each((u, v, o) => {
    const grain = Engine.hash2(u, v, 3) * 6, light = v < roof(u) ? 190 + 20 * Math.sin(u / 25) * Math.cos(v / 30) : 60 + (((u >> 3) + (v >> 3)) % 2) * 45;
    d[o] = light + grain; d[o + 1] = light + grain + 4; d[o + 2] = light + grain + 12; d[o + 3] = 255;
  });
  return { w, h, d, each };
}
const depth = (line, dir) => Array.from(line, p => (far(dir) ? 1 - p : p) * DEEP);
const smear = dir => ({ ...Engine.BASE, src: "chan", smearOn: true, smearDir: dir, smearFrom: "edge", smearDensity: 59, smearJitter: 80, smearSeed: 669029 });

test("acha o alto dos prédios nas quatro direções", () => {
  for (const dir of DIRS) {
    const { w, h, d } = scene(dir), line = depth(Contour.find(d, w, h, dir), dir);
    assert.equal(line.length, ACROSS);
    // na quina de um prédio, a parede dele pode cair uma coluna para o lado
    line.forEach((v, u) => assert.ok(Math.min(...[-1, 0, 1].map(k => Math.abs(v - roof(u + k)))) <= 2, `${dir}, coluna ${u}: ${v.toFixed(1)}, e o prédio começa em ${roof(u)}`));
  }
});

test("sem fundo liso não há contorno", () => {
  const w = 120, h = 90, d = new Uint8ClampedArray(w * h * 4);
  for (let o = 0; o < d.length; o++) d[o] = o % 4 === 3 ? 255 : Engine.hash2(o, 1, 1) * 255;
  for (const dir of DIRS) assert.equal(Contour.find(d, w, h, dir), null);
});

test("os riscos nascem no contorno, vão até a borda e deixam o prédio inteiro", () => {
  for (const dir of DIRS) for (const zoom of [1, 3]) {
    const small = scene(dir), at = Contour.find(small.d, small.w, small.h, dir), line = depth(at, dir), { w, h, d, each } = scene(dir, zoom);
    const fx = { ...smear(dir), smearLine: { axis: upright(dir) ? "y" : "x", at } }, out = Engine.run(d.slice(), w, h, zoom, fx, Engine.lutsFor(fx).u), touched = new Set(), reached = new Set();
    each((u, v, o) => {
      if (d[o] === out[o] && d[o + 1] === out[o + 1] && d[o + 2] === out[o + 2]) return;
      assert.ok(v <= line[u] + 1, `${dir}, ${zoom}×: riscou o prédio na coluna ${u}, linha ${v}`);
      touched.add(u); if (v < 4) reached.add(u);
    });
    assert.ok(touched.size > ACROSS * 0.4 && touched.size < ACROSS * 0.8, `${dir}, ${zoom}×: ${touched.size} colunas riscadas`);
    assert.ok(reached.size > touched.size * 0.9, `${dir}, ${zoom}×: ${reached.size} de ${touched.size} chegaram à borda`);
  }
});

test("a imprecisão espalha o começo dos riscos em volta do contorno, igual em qualquer tamanho", () => {
  for (const dir of DIRS) {
    const small = scene(dir), at = Contour.find(small.d, small.w, small.h, dir), line = depth(at, dir);
    // quanto cada coluna riscada passa do contorno, para dentro do prédio (positivo) ou para fora
    const misses = (loose, zoom) => {
      const { w, h, d, each } = scene(dir, zoom), fx = { ...smear(dir), smearDensity: 100, smearJitter: 0, smearLine: { axis: upright(dir) ? "y" : "x", at }, smearLoose: loose };
      if (loose === undefined) delete fx.smearLoose;
      const out = Engine.run(d.slice(), w, h, zoom, { ...Engine.BASE, ...fx }, Engine.lutsFor(fx).u), deep = new Array(ACROSS).fill(-1);
      each((u, v, o) => { if (d[o] !== out[o] || d[o + 1] !== out[o + 1] || d[o + 2] !== out[o + 2]) deep[u] = Math.max(deep[u], v); });
      return { out, miss: deep.map((v, u) => (v < 0 ? null : v - line[u])) };
    };
    const near = m => m.filter(v => v !== null && Math.abs(v) <= 2).length / m.filter(v => v !== null).length;
    const none = misses(0, 1), some = misses(35, 1), full = misses(100, 1);
    assert.ok(Buffer.from(none.out).equals(Buffer.from(misses(undefined, 1).out)), dir + ": as edições antigas mudaram");
    assert.ok(near(none.miss) > 0.9, `${dir}: sem imprecisão, ${near(none.miss)} nascem na borda`);
    assert.ok(near(some.miss) < 0.75 && near(some.miss) > 0.25 && near(full.miss) < near(some.miss), `${dir}: na borda, ${near(some.miss)} em 35% e ${near(full.miss)} em 100%`);
    for (const [m, loose] of [[some, 0.35], [full, 1]]) assert.ok(Math.max(...m.miss) <= loose * 0.045 * DEEP + 1.5, `${dir}, ${loose}: entrou ${Math.max(...m.miss)} no prédio`);
    const big = misses(100, 3).miss, off = full.miss.filter((v, u) => (v === null) !== (big[u] === null) || Math.abs(v - big[u]) > 2.5);
    assert.ok(off.length <= ACROSS * 0.06, `${dir}: ${off.length} colunas diferentes na exportação`);
  }
});

test("a tela e a exportação usam o mesmo contorno, achado ou desenhado", () => {
  for (const dir of DIRS) {
    const { w, h, d } = scene(dir), R = Layers.renderer(), list = [{ id: 1, ...Layers.NEW, fx: smear(dir) }];
    const draw = () => { R.open({ w, h, data: d.slice() }); return R.frame({ dev: null, layers: list, masks: {}, sel: 1, thumb: 0 }); };
    const auto = draw(), file = Layers.full(d.slice(), w, h, 1, R.ready(list), () => null);
    assert.equal(auto.line.axis, upright(dir) ? "y" : "x");
    assert.ok(Buffer.from(auto.image).equals(Buffer.from(file)), dir + ": a exportação saiu diferente");
    assert.equal(list[0].fx.smearLine, null, "a edição não pode mudar sozinha");
    list[0].fx = { ...list[0].fx, smearLine: { axis: auto.line.axis, at: new Array(ACROSS).fill(0.5) } };
    const hand = draw();
    assert.deepEqual(hand.line, list[0].fx.smearLine);
    assert.ok(!Buffer.from(hand.image).equals(Buffer.from(auto.image)), dir + ": o desenho não valeu");
    // um desenho feito para os riscos de pé não serve para os deitados, e volta a valer quando a direção volta
    list[0].fx = { ...list[0].fx, smearDir: upright(dir) ? "left" : "up" };
    const turned = draw(); if (turned.line) assert.notEqual(turned.line.axis, auto.line.axis);
  }
});

test("o traço à mão gruda na borda que está perto, e só nela", () => {
  for (const dir of DIRS) {
    const { w, h, d } = scene(dir), flat = new Float32Array(ACROSS).fill(0.5), s = Contour.stroke(flat, w, h, dir), place = v => (far(dir) ? DEEP - v : v);
    const go = (u, v) => (upright(dir) ? s.to(u + 0.5, place(v)) : s.to(place(v), u + 0.5));
    for (let u = 50; u <= 100; u += 5) go(u, roof(u) + (u % 2 ? 4 : -4));      // tremido, em volta do alto da torre
    const line = depth(s.snap(d, 9), dir);
    for (let u = 53; u <= 97; u++) assert.ok(Math.abs(line[u] - roof(u)) <= 2, `${dir}, coluna ${u}: ${line[u]}, e a torre começa em ${roof(u)}`);
    for (const u of [0, 30, 48, 102, 149]) assert.ok(Math.abs(line[u] - DEEP / 2) < 0.01, `${dir}, coluna ${u}: mudou sem ninguém passar por ela`);
    const t = Contour.stroke(flat, w, h, dir);                                  // no meio do céu não há borda
    if (upright(dir)) { t.to(50.5, place(30)); t.to(100.5, place(30)); } else { t.to(place(30), 50.5); t.to(place(30), 100.5); }
    const drawn = depth(t.snap(d, 9), dir);
    for (let u = 51; u < 100; u++) assert.ok(Math.abs(drawn[u] - 30) < 3, `${dir}, coluna ${u}: o traço no céu foi para ${drawn[u]}`);
  }
});
