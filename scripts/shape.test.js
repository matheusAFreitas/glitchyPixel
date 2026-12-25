// Testa as formas da máscara e o balde sem abrir o app: node --test scripts/shape.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f));
const Shape = front("shape.js"), Mask = front("mask.js");

const W = 200, H = 150, make = (kind, pts, more) => ({ kind, pts, closed: false, shapeSize: 4, shapeSoft: 0, shapeFill: false, ...more });
const area = m => m.reduce((sum, v) => sum + v / 255, 0), at = (m, x, y) => m[y * W + x];
const near = (got, want, slack, what) => assert.ok(Math.abs(got - want) <= want * slack, `${what}: ${got.toFixed(1)}, e devia ser ${want.toFixed(1)}`);
const star = Array.from({ length: 5 }, (_, i) => { const t = i * 4 * Math.PI / 5 - Math.PI / 2; return [100 + 60 * Math.cos(t), 75 + 60 * Math.sin(t)]; });

test("cada forma cobre a área que a grossura dela diz, em qualquer direção", () => {
  for (const size of [1, 2, 6, 20]) for (const [a, b] of [[[30, 40], [170, 40]], [[30.5, 20], [31, 130]], [[30, 20], [160, 120]], [[160, 30], [40, 110]]]) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    near(area(Shape.draw(make("line", [a, b], { shapeSize: size }), W, H)), len * size + Math.PI * size * size / 4, 0.06, `linha de ${size} px`);
  }
  near(area(Shape.draw(make("rect", [[150, 110], [30, 20]]), W, H)), 2 * 4 * (120 + 90), 0.02, "retângulo");
  near(area(Shape.draw(make("rect", [[30, 20], [150, 110]], { shapeFill: true }), W, H)), 124 * 94, 0.01, "retângulo cheio");
  near(area(Shape.draw(make("oval", [[30, 20], [150, 110]], { shapeFill: true }), W, H)), Math.PI * 62 * 47, 0.01, "elipse cheia");
});

test("preenchida, a forma não tem buracos, nem onde o contorno se cruza, e não sai da foto", () => {
  const full = Shape.draw(make("poly", star, { closed: true, shapeFill: true }), W, H), empty = Shape.draw(make("poly", star, { closed: true }), W, H);
  assert.deepEqual([at(full, 100, 75), at(empty, 100, 75), at(full, 5, 5)], [255, 0, 0]);
  assert.ok(empty.every((v, p) => full[p] >= v), "o traço sumiu ao preencher");
  assert.ok(Shape.draw(make("rect", [[-50, -50], [400, 300]], { shapeFill: true }), W, H).every(v => v === 255));
  assert.equal(area(Shape.draw(make("rect", [[300, 10], [400, 90]], { shapeFill: true }), W, H)), 0);
  const line = make("line", [[20, 20], [90, 90]]);
  assert.deepEqual(Shape.draw({ ...line, shapeFill: true }, W, H), Shape.draw(line, W, H), "uma linha não tem o que preencher");
});

test("com Shift, a linha fica reta e os lados ficam iguais", () => {
  assert.deepEqual(Shape.snap("line", [10, 10], [80, 14]).map(Math.round), [80, 10]);
  assert.deepEqual(Shape.snap("line", [50, 50], [20, 22]).map(Math.round), [21, 21]);
  assert.deepEqual(Shape.snap("rect", [50, 50], [90, 35]), [90, 10]);
});

test("dá para pegar um canto, o meio e o contorno, e arrastar", () => {
  const r = make("rect", [[30, 20], [150, 110]]);
  assert.deepEqual([[31, 21], [149, 22], [90, 65], [60, 20], [60, 50]].map(([x, y]) => Shape.grab(r, x, y, 6)), [0, 1, "all", "all", null]);
  assert.deepEqual(Shape.corners(Shape.drag(r, 1, 10, -5)).map(String).sort(), ["160,110", "160,15", "30,110", "30,15"], "o canto oposto não podia sair do lugar");
  assert.deepEqual(Shape.drag(r, "all", 5, 6).pts, [[35, 26], [155, 116]]);
  assert.deepEqual(Shape.drag(make("poly", star), 2, 3, 4).pts.filter((p, i) => p !== star[i]).length, 1);
});

test("o balde enche o contorno até a borda, sem vazar nem deixar um risco", () => {
  const n = W * H, forms = [make("poly", star.map(([x, y], i) => [100 + 60 * Math.cos(i * 1.2566), 75 + 60 * Math.sin(i * 1.2566)]), { closed: true }), make("oval", [[30, 20], [150, 110]]), make("rect", [[30, 20], [150, 110]])];
  for (const form of forms) for (const shapeSize of [1, 2, 7]) for (const shapeSoft of [0, 100]) for (const value of [255, 0]) {
    const s = { ...form, shapeSize, shapeSoft }, m = Mask.add(undefined, Shape.draw(s, W, H), value), full = Shape.pour(m, W, H, 90, 65, value), what = `${s.kind}, ${shapeSize} px, borda ${shapeSoft}, ${value}`;
    assert.equal(at(full, 3, 3), 255 - value, "vazou: " + what);
    const solid = Shape.draw({ ...s, shapeFill: true }, W, H); let seam = 0;
    for (let p = 0; p < n; p++) if (solid[p] === 255 && full[p] !== value) seam++;
    assert.equal(seam, 0, "sobrou um risco: " + what);
    assert.equal(Shape.pour(full, W, H, 90, 65, value), null, "encheu o que já estava cheio");
  }
  assert.equal(Shape.pour(new Uint8ClampedArray(n), W, H, -1, 5, 255), null);
});
