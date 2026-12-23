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
// a distância de um ponto do contorno até o prédio. Na quina, a linha desce pela parede, que pode cair duas colunas para o lado
const off = (v, u) => { const near = [-2, -1, 0, 1, 2].map(k => roof(u + k)); return Math.max(Math.min(...near) - v, 0, v - Math.max(...near)); };
const depth = (line, dir) => Array.from(line, p => (far(dir) ? 1 - p : p) * DEEP);
const smear = dir => ({ ...Engine.BASE, src: "chan", smearOn: true, smearDir: dir, smearFrom: "edge", smearDensity: 59, smearJitter: 80, smearSeed: 669029 });

test("acha o alto dos prédios nas quatro direções", () => {
  for (const dir of DIRS) {
    const { w, h, d } = scene(dir), line = depth(Contour.find(d, w, h, dir), dir);
    assert.equal(line.length, ACROSS);
    line.forEach((v, u) => assert.ok(off(v, u) <= 2, `${dir}, coluna ${u}: ${v.toFixed(1)}, e o prédio começa em ${roof(u)}`));
  }
});

test("sem fundo liso não há contorno", () => {
  const w = 120, h = 90, d = new Uint8ClampedArray(w * h * 4);
  for (let o = 0; o < d.length; o++) d[o] = o % 4 === 3 ? 255 : Engine.hash2(o, 1, 1) * 255;
  for (const dir of DIRS) assert.equal(Contour.find(d, w, h, dir), null);
});

test("o contorno não vaza para dentro de um prédio alto de fachada lisa", () => {
  const w = 400, h = 900, d = new Uint8ClampedArray(w * h * 4), top = x => (x >= 150 && x < 250 ? 200 : 700);
  for (let o = 0, p = 0; o < d.length; o += 4, p++) { const v = ((p / w) | 0) < top(p % w) ? 190 : 70; d[o] = d[o + 1] = v; d[o + 2] = v + 5; d[o + 3] = 255; }
  const leaked = Array.from(Contour.find(d, w, h, "up"), (v, x) => Math.abs(v * h - top(x)) > 3).filter(Boolean).length;
  assert.ok(leaked <= 6, `${leaked} colunas fora do lugar`);
});

test("os riscos nascem no contorno, vão até a borda e deixam o prédio inteiro", () => {
  for (const dir of DIRS) for (const zoom of [1, 3]) {
    const small = scene(dir), at = Contour.find(small.d, small.w, small.h, dir), line = depth(at, dir), { w, h, d, each } = scene(dir, zoom);
    const fx = { ...smear(dir), smearLine: { [dir]: at } }, out = Engine.run(d.slice(), w, h, zoom, fx, Engine.lutsFor(fx).u), touched = new Set(), reached = new Set();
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
      const { w, h, d, each } = scene(dir, zoom), fx = { ...smear(dir), smearDensity: 100, smearJitter: 0, smearLine: { [dir]: at }, smearLoose: loose };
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
    assert.deepEqual(Object.keys(auto.line), [dir]);
    assert.ok(Buffer.from(auto.image).equals(Buffer.from(file)), dir + ": a exportação saiu diferente");
    assert.equal(list[0].fx.smearLine, null, "a edição não pode mudar sozinha");
    list[0].fx = { ...list[0].fx, smearLine: { [dir]: new Array(ACROSS).fill(0.5) } };
    const hand = draw();
    assert.deepEqual(hand.line, list[0].fx.smearLine);
    assert.ok(!Buffer.from(hand.image).equals(Buffer.from(auto.image)), dir + ": o desenho não valeu");
    // o desenho é só desta direção: outra procura o dela, e ele volta a valer quando a direção volta
    const other = DIRS[(DIRS.indexOf(dir) + 1) % 4];
    list[0].fx = { ...list[0].fx, smearDir: other };
    assert.deepEqual(Object.keys(draw().line), [other]);
    list[0].fx = { ...list[0].fx, smearDir: dir };
    assert.ok(Buffer.from(draw().image).equals(Buffer.from(hand.image)), dir + ": o desenho se perdeu");
  }
});

test("para vários lados ao mesmo tempo: o meio fica inteiro, e um lado não mexe no outro", () => {
  const w = 160, h = 200, d = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 40 + Engine.hash2(i, 1, 7) * 180));
  const run = (smearDir, more) => { const fx = { ...Engine.BASE, src: "chan", smearOn: true, smearDir, smearDensity: 70, smearSeed: 4, smearJitter: 20, ...more }; return Engine.run(d.slice(), w, h, 1, fx, Engine.lutsFor(fx).u); };
  // de onde até onde a imagem mudou, na altura ou na largura, contando só as linhas de um lado do meio
  const span = (out, across) => { const at = []; for (let o = 0, p = 0; o < d.length; o += 4, p++) if (out[o] !== d[o] || out[o + 1] !== d[o + 1]) at.push(across ? p % w : (p / w) | 0); return [Math.min(...at), Math.max(...at), at]; };
  for (const [a, b, across] of [["up", "down", false], ["left", "right", true]]) {
    const size = across ? w : h, n = across ? h : w, line = v => new Array(n).fill(v), edge = { smearFrom: "edge", smearLine: { [a]: line(0.3), [b]: line(0.7) } };
    for (const more of [edge, { smearStart: 70, smearJitter: 0 }]) {
      const both = run({ [a]: 0, [b]: 1 }, more), [first, last, at] = span(both, across);
      assert.ok(first < 3 && last > size - 4, `${a} e ${b}: os riscos não chegaram às bordas: ${first}, ${last}`);
      assert.ok(!at.some(v => v > 0.3 * size + 1 && v < 0.7 * size - 1), `${a} e ${b}: o meio foi riscado`);
      // cada lado é o mesmo que sairia sozinho
      const one = [run({ [a]: 0 }, more), run({ [b]: 1 }, more)];
      for (let o = 0, p = 0; o < both.length; o++, p = o >> 2) assert.equal(both[o], one[(across ? p % w : (p / w) | 0) < size / 2 ? 0 : 1][o]);
      assert.ok(Buffer.from(run({ [a]: 0 }, more)).equals(Buffer.from(run(a, more))), "o primeiro número muda o sorteio");
    }
    // os riscos de um lado não repetem os do outro
    const twin = [0, 1].map(k => run({ [b]: k }, { smearStart: 0, smearJitter: 0 })).map(o => Array.from({ length: n }, (_, i) => o[(across ? i * w + w - 1 : (h - 1) * w + i) * 4]));
    assert.ok(twin[0].filter((v, i) => v !== twin[1][i]).length > n * 0.2);
  }
});

test("ligar e desligar direções: uma sempre fica, e as outras não mudam de sorteio", () => {
  const go = (dir, ...clicks) => clicks.reduce((smearDir, c) => Engine.turn({ smearDir }, c), dir);
  assert.deepEqual(go("down", "up"), { down: 0, up: 1 });
  assert.equal(go("down", "down"), "down");
  assert.equal(go("down", "up", "up"), "down", "a edição volta a ser a mesma");
  assert.deepEqual(go("down", "up", "down"), { up: 1 });
  assert.deepEqual(go("down", "up", "down", "up"), { up: 1 });
  assert.deepEqual(go("down", "up", "down", "left"), { up: 1, left: 0 });
  assert.deepEqual(go("up", "down", "left", "right", "down", "down"), { up: 0, left: 2, right: 3, down: 1 });
  assert.deepEqual(Engine.dirsOf({ smearDir: "left" }), [["left", 0]]);
});

test("uma edição até a 1.5.1 abre com o contorno que tinha", () => {
  const at = [0.2, 0.4, 0.6], old = (smearDir, axis) => Layers.renewed({ ...Engine.BASE, smearDir, smearLine: { axis, at } }).smearLine;
  assert.deepEqual(old("up", "y"), { up: at }); assert.deepEqual(old("down", "y"), { down: at }); assert.deepEqual(old("left", "x"), { left: at }); assert.deepEqual(old("right", "x"), { right: at });
  // desenhado para os riscos de pé, com os deitados ligados: valia para os dois lados
  assert.deepEqual(old("left", "y"), { up: at, down: at });
  for (const fx of [Engine.BASE, { ...Engine.BASE, smearLine: { up: "auto" } }]) assert.equal(Layers.renewed(fx), fx);
});

test("o app procura o contorno de quem começou nele agora, e do jeito antigo nas edições antigas", () => {
  const flat = { ...Engine.BASE, smearOn: true }, edge = { ...flat, smearFrom: "edge" }, asked = fx => { const list = []; Layers.lined(fx, (dir, old) => { list.push(dir + (old ? " antigo" : "")); return null; }); return list; };
  assert.deepEqual(asked(edge), ["down antigo"]);
  assert.deepEqual(asked(flat), []);
  assert.deepEqual(Layers.sought(flat, edge), { down: "auto" });
  const more = { ...edge, smearDir: { down: 0, up: 1 } }; more.smearLine = Layers.sought(edge, more);
  assert.deepEqual(more.smearLine, { up: "auto" }, "ligar uma direção não pode mexer no contorno da outra");
  assert.deepEqual(asked(more), ["down antigo", "up"]);
  assert.deepEqual(asked({ ...more, smearLine: { up: [0.5], down: "auto" } }), ["down"]);
  assert.equal(Layers.sought(flat, { ...flat, smearDir: "up" }), null);
  // numa predefinição, o que foi desenhado fica para trás
  assert.deepEqual(Layers.unhanded({ up: [0.5, 0.6], down: "auto" }), { up: "auto", down: "auto" }); assert.equal(Layers.unhanded(null), null);
});

test("o ruído da foto não esconde o contorno", () => {
  for (const dir of DIRS) for (const noise of [3, 8, 14]) {
    const { w, h, d } = scene(dir, 2), gauss = o => Math.sqrt(-2 * Math.log(Engine.hash2(o, 1, 5) + 1e-9)) * Math.cos(2 * Math.PI * Engine.hash2(o, 2, 5));
    for (let o = 0; o < d.length; o++) if (o % 4 < 3) d[o] += noise * gauss(o);
    const at = Contour.find(d, w, h, dir), miss = at && depth(at, dir).map((v, i) => off(v, i >> 1)).sort((a, b) => a - b);
    assert.ok(at && miss[Math.floor(miss.length * 0.9)] <= 3, `${dir}, ruído ${noise}: ${at ? miss[Math.floor(miss.length * 0.9)] : "não achou"}`);
    // e o traço tremido gruda na borda, não nos grãos
    const s = Contour.stroke(new Float32Array(ACROSS * 2).fill(0.5), w, h, dir), place = v => (far(dir) ? DEEP - v : v) * 2;
    for (let u = 100; u <= 200; u += 5) { const v = place(roof(u / 2) + (u % 2 ? 3 : -3)); if (upright(dir)) s.to(u + 0.5, v); else s.to(v, u + 0.5); }
    const line = depth(s.snap(d, 14), dir);
    for (let u = 106; u <= 194; u++) assert.ok(Math.abs(line[u] - roof(u >> 1)) <= 2, `${dir}, ruído ${noise}, coluna ${u}: ${line[u]}, e a torre começa em ${roof(u >> 1)}`);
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
