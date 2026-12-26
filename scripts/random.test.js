// Testa as predefinições inventadas sem abrir o app: node --test scripts/random.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
global.Mask = front("mask.js");
global.Develop = front("develop.js");
global.Contour = front("contour.js");
global.Lettering = front("lettering.js"); global.TextBox = front("textbox.js");
const Layers = global.Layers = front("layers.js"), Controls = front("controls.js"), Random = front("random.js");

// uma foto de mentira: paint(x, y) dá a cor de cada ponto, com x e y de 0 a 1
function photo(paint, w = 107, h = 160) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let p = 0, o = 0; o < data.length; p++, o += 4) { const c = paint((p % w) / w, ((p / w) | 0) / h); for (let i = 0; i < 3; i++) data[o + i] = c[i]; data[o + 3] = 255; }
  return { data, w, h, s: Math.max(w, h) / 1200 };
}
// manchas macias de 0 a 1
const cloud = (x, y) => 0.5 + 0.2 * Math.sin(7 * x + 3 * Math.sin(5 * y)) + 0.2 * Math.sin(11 * y - 4 * Math.sin(6 * x)) + 0.1 * Math.sin(41 * x + 37 * y), tower = (x, y) => x > 0.4 && x < 0.6 && y > 0.35;
const gray = v => [v, v, v], COMMON = {
  "céu nublado": photo((x, y) => (tower(x, y) ? gray(40 + 50 * x) : gray(150 + 45 * cloud(x, y)))),
  "céu azul": photo((x, y) => (y > 0.7 ? [70 + 60 * cloud(x, y), 90, 40] : [60 + 90 * y, 120 + 80 * y, 240])),
  "noite": photo((x, y) => (tower(x, y) ? [255 * cloud(x * 3, y * 3), 180 * cloud(x * 3, y * 3), 60] : gray(3 + 14 * cloud(x, y)))),
  "neblina": photo((x, y) => gray(215 + 35 * cloud(x, y)))
};
const ODD = {
  "toda preta": photo(() => gray(0)), "toda branca": photo(() => gray(255)), "toda cinza": photo(() => gray(128)),
  "preto e branco": photo(x => gray(x < 0.5 ? 0 : 255)), "um ponto": photo(() => [200, 30, 90], 1, 1), "uma tira": photo(x => gray(255 * x), 160, 1), "em pé": photo((x, y) => gray(255 * y), 1, 160)
};
const pick = (input, seed) => Random.preset(input, Engine.mulberry32(seed));
const run = ({ data, w, h, s }, fx) => { const P = Layers.lined({ ...Engine.BASE, ...fx }, dir => Contour.find(data, w, h, dir)); return Engine.run(data, w, h, s, P, Engine.lutsFor(P).u); };

test("os valores cabem nos controles, e as curvas andam sempre para a direita", () => {
  const all = [...Controls.CURVE, ...Controls.COLOR, ...Controls.EFFECTS.flatMap(e => [{ k: e.toggle, t: "toggle" }, ...e.controls])], limits = new Map(all.map(c => [c.k, c])), seeds = Controls.EFFECTS.map(e => e.seed);
  for (const [name, input] of Object.entries({ ...COMMON, ...ODD })) for (let k = 0; k < (name in ODD ? 6 : 30); k++) {
    const { curves = Engine.BASE.curves, ...rest } = pick(input, k), where = `${name}, ${k}: `;
    assert.deepStrictEqual(Object.keys(curves), ["r", "g", "b"]);
    for (const pts of Object.values(curves)) {
      assert.ok(pts.length >= 2 && pts[0][0] === 0 && pts[pts.length - 1][0] === 1, where + JSON.stringify(pts));
      assert.ok(pts.every(([x, y], i) => y >= 0 && y <= 1 && (!i || x > pts[i - 1][0])), where + JSON.stringify(pts));
    }
    for (const [key, v] of Object.entries(rest)) {
      const c = limits.get(key);
      if (key === "smearLine") assert.ok(v === null || Object.entries(v).every(([dir, at]) => at === "auto" && dir in Object.fromEntries(Engine.dirsOf(rest))), where + JSON.stringify(v));
      else if (key === "smearDir") assert.ok(Engine.dirsOf(rest).every(([dir]) => c.options.some(([o]) => o === dir)), where + JSON.stringify(v));
      else if (key === "bitsSkip") assert.match(v, /^[rgb]?$/, where + key);
      else if (key === "seed" || seeds.includes(key)) assert.ok(Number.isInteger(v) && v >= 0 && v < 1e6, where + key);
      else if (c.t === "color") assert.match(v, /^#[0-9a-f]{6}$/, where + key);
      else if (c.t === "toggle") assert.strictEqual(typeof v, "boolean", where + key);
      else if (c.options) assert.ok(c.options.some(([o]) => o === v), `${where}${key} = ${v}`);
      else assert.ok(Number.isInteger(v) && v >= c.min && v <= c.max, `${where}${key} = ${v}`);
    }
  }
});

test("a foto continua reconhecível, e o visual sai forte", () => {
  const off = Object.fromEntries(Controls.EFFECTS.map(e => [e.toggle, false]));
  for (const [name, input] of Object.entries(COMMON)) {
    const seen = Random.study(input.data), worst = Array.from({ length: 40 }, (_, k) => {
      const fx = pick(input, 100 + k);
      return Math.min(...Random.rate(seen, run(input, { ...fx, ...off, noise: 0 }), run(input, fx)));
    }).sort((a, b) => a - b);
    // quando nenhuma das tentativas passa, vale a melhor delas
    assert.ok(worst[0] >= 0.8 && worst[2] >= 1, `${name}: ${worst.slice(0, 5).map(v => v.toFixed(2))}`);
  }
});

test("o mesmo sorteio inventa o mesmo visual, e outro inventa outro", () => {
  const list = Array.from({ length: 30 }, (_, k) => JSON.stringify(pick(COMMON["céu nublado"], k)));
  assert.strictEqual(new Set(list).size, list.length);
  assert.strictEqual(JSON.stringify(pick(COMMON["céu nublado"], 7)), list[7]);
});

test("o risco só começa no contorno quando a foto tem um", () => {
  const starts = input => Array.from({ length: 60 }, (_, k) => pick(input, k)).filter(fx => fx.smearOn).map(fx => fx.smearFrom), checks = photo((x, y) => gray((Math.floor(x * 30) + Math.floor(y * 45)) % 2 ? 230 : 20));
  assert.ok(starts(COMMON["céu azul"]).includes("edge"));
  assert.deepStrictEqual([...new Set(starts(checks))], ["flat"]);
});

test("às vezes os riscos vão para os dois lados", () => {
  const many = Array.from({ length: 240 }, (_, k) => pick(COMMON["céu nublado"], k)).filter(fx => fx.smearOn).map(fx => Engine.dirsOf(fx).length), both = many.filter(n => n === 2).length;
  assert.ok(both > 0 && both < many.length / 2 && Math.max(...many) === 2, `${both} de ${many.length}`);
});

test("reduzir só um pedaço dá o mesmo que cortar antes", () => {
  const { data, w } = COMMON["céu azul"], from = { x: 20, y: 30, w: 60, h: 90 }, cut = new Uint8ClampedArray(from.w * from.h * 4);
  for (let y = 0; y < from.h; y++) cut.set(data.subarray(((from.y + y) * w + from.x) * 4, ((from.y + y) * w + from.x + from.w) * 4), y * from.w * 4);
  assert.deepStrictEqual(Layers.crop(data, w, 160, 20, 30, from).data, Layers.crop(cut, from.w, from.h, 20, 30).data);
});
