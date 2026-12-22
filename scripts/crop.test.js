// Testa as contas do corte sem abrir o app: node --test scripts/crop.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const front = f => require(path.join(__dirname, "..", "frontend", f));
const Crop = front("crop.js"), { mulberry32 } = front("engine.js");

// dentro da foto, em pontos inteiros e na proporção escolhida
function fine(c, W, H, what) {
  assert.ok([c.x, c.y, c.w, c.h].every(Number.isInteger) && c.x >= 0 && c.y >= 0 && c.w >= 1 && c.h >= 1 && c.x + c.w <= W && c.y + c.h <= H, "fora da foto: " + what);
  const s = Crop.shape(c.ratio, W, H);
  if (s) assert.ok(Math.abs(c.w / s - c.h) <= 1, "fora da proporção: " + what);
  assert.deepEqual(Crop.check(JSON.parse(JSON.stringify(c)), W, H), c, "não voltaria do disco: " + what);
}

test("cada proporção começa do maior corte que cabe", () => {
  const size = (W, H, ratio) => { const c = Crop.reshape(Crop.all(W, H), ratio, W, H, 1); return [c.w, c.h]; };
  assert.deepEqual(size(4640, 6960, "1:1"), [4640, 4640]);
  assert.deepEqual(size(4640, 6960, "4:3"), [4640, 3480]);
  assert.deepEqual(size(4640, 6960, "3:4"), [4640, 6187]);
  assert.deepEqual(size(6960, 4640, "16:9"), [6960, 3915]);
  assert.deepEqual(size(6960, 4640, "9:16"), [2610, 4640]);
  assert.deepEqual(size(4640, 6960, "orig"), [4640, 6960]);
  assert.ok(!Crop.cuts(Crop.all(4640, 6960), 4640, 6960));
});

test("arrastos ao acaso ficam na foto, na proporção, e o lado oposto não anda", () => {
  const rng = mulberry32(7), pick = a => a[(rng() * a.length) | 0];
  for (let n = 0; n < 3000; n++) {
    const [W, H] = pick([[4640, 6960], [6960, 4640], [300, 5000], [40, 40], [1200, 801]]);
    let c = Crop.all(W, H), area = 1;
    for (let i = 0; i < 12; i++) {
      const was = c;
      if (rng() < 0.3) c = Crop.reshape(c, pick(Crop.RATIOS), W, H, area);
      else {
        const grip = [pick([-1, 0, 1]), pick([-1, 0, 1])], what = JSON.stringify([W, H, was, grip]);
        c = Crop.drag(c, grip, (rng() - 0.5) * W * 1.5, (rng() - 0.5) * H * 1.5, W, H);
        if (!grip[0] && !grip[1]) assert.deepEqual([c.w, c.h], [was.w, was.h], "mover mudou o tamanho: " + what);
        else area = Crop.area(c, W, H);
        if (grip[0] > 0) assert.equal(c.x, was.x, what);
        if (grip[0] < 0) assert.equal(c.x + c.w, was.x + was.w, what);
        if (grip[1] > 0) assert.equal(c.y, was.y, what);
        if (grip[1] < 0) assert.equal(c.y + c.h, was.y + was.h, what);
      }
      fine(c, W, H, JSON.stringify([W, H, was, c]));
      const s = Crop.scale(c, W, H, 480, 720);
      assert.ok(s.w >= 1 && s.h >= 1 && s.x >= 0 && s.y >= 0 && s.x + s.w <= 480 && s.y + s.h <= 720, "fora da pré-visualização: " + JSON.stringify([c, s]));
    }
  }
});

test("trocar de proporção e voltar não encolhe o corte", () => {
  const W = 4640, H = 6960, c = Crop.reshape(Crop.all(W, H), "3:4", W, H, 0.3);
  let d = c;
  for (const r of ["16:9", "1:1", "9:16", "3:4"]) d = Crop.reshape(d, r, W, H, 0.3);
  assert.ok(Math.abs(d.w - c.w) <= 1 && Math.abs(d.h - c.h) <= 1);
});

test("um corte estragado no disco é ignorado", () => {
  const ok = { x: 1, y: 2, w: 30, h: 40, ratio: "free" };
  assert.deepEqual(Crop.check(ok, 100, 100), ok);
  for (const bad of [undefined, null, 7, {}, { ...ok, x: -1 }, { ...ok, w: 0 }, { ...ok, w: 1.5 }, { ...ok, h: 99 }, { ...ok, y: "2" }, { ...ok, ratio: "7:5" }]) assert.equal(Crop.check(bad, 100, 100), null);
});
