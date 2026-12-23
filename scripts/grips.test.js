// Testa o que dá para agarrar na foto sem abrir o app: node --test scripts/grips.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
global.Develop = front("develop.js");
const Grips = front("grips.js"), Controls = front("controls.js");

const W = 400, H = 1000, none = () => null;
const vhs = { ...Engine.BASE, vhsOn: true, vhsTrackPos: 40, vhsTrackH: 10 };
const at = (fx, x, y, lineOf = none, reach = 7) => Grips.near(Grips.all(fx, lineOf), x, y, W, H, reach);

test("a faixa da fita é pega pelo meio e pelas beiradas", () => {
  assert.equal(at(vhs, 200, 450).k, "band");
  assert.equal(at(vhs, 200, 396).k, "top"); assert.equal(at(vhs, 200, 404).k, "top");
  assert.equal(at(vhs, 200, 505).k, "bottom"); assert.equal(at(vhs, 200, 496).k, "bottom");
  for (const y of [380, 520]) assert.equal(at(vhs, 200, y), null);
  // uma faixa de 8 pontos ainda pode ser movida
  assert.equal(at({ ...vhs, vhsTrackH: 0.8 }, 200, 404).k, "band");
  for (const fx of [{ ...vhs, vhsOn: false }, { ...vhs, vhsTrackH: 0 }]) assert.equal(at(fx, 200, 450), null);
});

test("a faixa anda com o mouse, muda de altura e nunca some da foto", () => {
  const move = (y, dy, seen) => Grips.drag(at(vhs, 200, y), 0.3, dy, seen);
  assert.deepEqual(move(450, 0.123), { vhsTrackPos: 52.3 });
  assert.deepEqual(move(450, -0.9), { vhsTrackPos: 0 }); assert.deepEqual(move(450, 0.9), { vhsTrackPos: 97 });
  assert.deepEqual(move(500, 0.05), { vhsTrackH: 15 }); assert.deepEqual(move(500, -0.5), { vhsTrackH: 1 });
  assert.deepEqual(move(500, 0.9), { vhsTrackH: 30 });
  assert.deepEqual(move(400, 0.05), { vhsTrackPos: 45, vhsTrackH: 5 }); assert.deepEqual(move(400, 0.5), { vhsTrackPos: 49, vhsTrackH: 1 });
  assert.deepEqual(move(400, -0.9), { vhsTrackPos: 20, vhsTrackH: 30 });
  // numa foto cortada, ela fica no pedaço que aparece
  assert.deepEqual(move(450, 0.9, [0.3, 0.7]), { vhsTrackPos: 67 }); assert.deepEqual(move(450, -0.9, [0.3, 0.7]), { vhsTrackPos: 23 });
  // uma faixa mais fina do que isso encosta na beirada e aparece inteira
  const thin = at({ ...vhs, vhsTrackH: 2 }, 200, 410);
  assert.deepEqual([Grips.drag(thin, 0, -0.9), Grips.drag(thin, 0, 0.9)], [{ vhsTrackPos: 0 }, { vhsTrackPos: 98 }]);
  const tall = Controls.EFFECTS.flatMap(e => e.controls).find(c => c.k === "vhsTrackH");
  assert.equal(Grips.TALL * 100, tall.max, "a altura arrastada tem de caber no controle");
});

test("a linha reta do arrasto: cada direção tem a sua, e puxar uma leva a outra junto", () => {
  const both = { ...Engine.BASE, smearOn: true, smearStart: 70, smearDir: { down: 0, up: 1, left: 2 } };
  const down = at(both, 200, 703), up = at(both, 200, 298), left = at(both, 123, 500);
  assert.deepEqual([down.dir, up.dir, left.dir], ["down", "up", "left"]);
  assert.deepEqual(Grips.drag(down, 0, 0.1), { smearStart: 80 }); assert.deepEqual(Grips.drag(up, 0, 0.1), { smearStart: 60 });
  assert.deepEqual(Grips.drag(left, -0.05, 0.4), { smearStart: 75 }); assert.deepEqual(Grips.drag(left, 1, 0), { smearStart: 0 });
  assert.equal(at({ ...both, smearOn: false }, 200, 703), null);
});

test("o contorno é pego em qualquer ponto dele, até na parede de um prédio, e anda inteiro", () => {
  const line = Array.from({ length: W }, (_, x) => (x < 200 ? 0.8 : 0.3)), fx = { ...Engine.BASE, smearOn: true, smearDir: "up", smearFrom: "edge" }, lineOf = dir => (dir === "up" ? line : null);
  for (const [x, y] of [[50, 796], [300, 305], [203, 550], [196, 420]]) assert.equal(at(fx, x, y, lineOf).k, "edge", `${x}, ${y}`);
  for (const [x, y] of [[50, 550], [300, 550], [220, 780]]) assert.equal(at(fx, x, y, lineOf), null, `${x}, ${y}`);
  const moved = Grips.drag(at(fx, 50, 800, lineOf), 0.4, 0.25).line;
  assert.equal(moved.length, W); assert.equal(moved[10], 1); assert.ok(Math.abs(moved[300] - 0.55) < 1e-9);
  // sem contorno naquele lado, os riscos partem da reta, e é ela que se pega
  assert.equal(at({ ...fx, smearDir: "down" }, 200, 552, lineOf).k, "start");
});

test("dentro da faixa, a linha do arrasto que passa por baixo só é pega bem de perto", () => {
  const fx = { ...vhs, smearOn: true, smearStart: 45 };
  assert.equal(at(fx, 200, 452).k, "start"); assert.equal(at(fx, 200, 456).k, "band"); assert.equal(at({ ...fx, vhsOn: false }, 200, 456).k, "start");
});
