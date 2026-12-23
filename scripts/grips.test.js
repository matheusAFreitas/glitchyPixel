// Testa o que dá para agarrar na foto sem abrir o app: node --test scripts/grips.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
global.Develop = front("develop.js");
global.Lettering = front("lettering.js"); global.TextBox = front("textbox.js");
const Grips = front("grips.js"), Controls = front("controls.js");

const W = 400, H = 1000, none = () => null;
const vhs = { ...Engine.BASE, vhsOn: true, vhsTrackPos: 40, vhsTrackH: 10 };
const at = (fx, x, y, lineOf = none, reach = 7) => Grips.near(Grips.all(fx, lineOf, W, H), x, y, W, H, reach);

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

test("a onda vai junto com o mouse: ao longo da linha ela anda, e para o lado ganha ou perde força", () => {
  const rng = Engine.mulberry32(21), whole = (a, b) => Math.floor(a + rng() * (b - a + 1));
  let moved = 0;
  for (let i = 0; i < 600; i++) {
    const cols = i % 2 === 1, [n, size] = cols ? [W, H] : [H, W], fx = { ...Engine.BASE, waveOn: true, waveAxis: cols ? "cols" : "rows", waveWay: i % 3 ? "sine" : "saw", waveForce: whole(5, 90), waveSize: whole(60, 400), waveAt: whole(0, 100), waveVary: 0 };
    const p = whole(40, n - 40) + 0.5, sway = q => Engine.swing({ ...fx, waveForce: 1 }, q, 1, cols), spot = v => (cols ? [p, v] : [v, p]);
    const was = sway(p);
    if (Math.abs(was) < 0.5 || Math.abs(was) > 0.95) continue;
    const g = at(fx, ...spot(size / 2 + was * fx.waveForce));
    assert.deepEqual([g.k, g.dir], ["wave", cols ? "down" : "right"]);
    const [along, aside] = [whole(-30, 30), whole(-20, 20)], go = part => Grips.drag(g, ...(cols ? [along * part / W, aside * part / H] : [aside * part / W, along * part / H])), { waveForce, waveAt } = fx;
    Object.assign(fx, go(0.5));          // a camada muda enquanto a mão ainda está no caminho
    const set = go(1);
    assert.ok(set.waveAt >= 0 && set.waveAt <= 100 && set.waveForce >= 0 && set.waveForce <= Grips.SWAY, JSON.stringify(set));
    if (set.waveForce === 0) continue;
    const off = Engine.swing({ ...fx, ...set }, p + along, 1, cols) - was * waveForce - aside;
    assert.ok(Math.abs(off) < 1, `${off.toFixed(2)} px de erro, ${JSON.stringify({ fx: [fx.waveWay, waveForce, fx.waveSize, waveAt], set })}`); moved++;
  }
  assert.ok(moved > 200, String(moved));
  const force = Controls.EFFECTS.flatMap(e => e.controls).find(c => c.k === "waveForce");
  assert.equal(Grips.SWAY, force.max, "a força puxada tem de caber no controle");
});

test("a linha da onda fica no meio do que aparece, e no meio dela a força não dispara", () => {
  const fx = { ...Engine.BASE, waveOn: true, waveAxis: "both", waveForce: 0 }, list = Grips.all(fx, none, W, H, [0.5, 0.2, 1, 0.6]);
  assert.deepEqual(list.map(p => [p.k, p.dir, p.at.length, p.at[7]]), [["wave", "right", H, 0.75], ["wave", "down", W, 0.4]]);
  const flat = at({ ...fx, waveVary: 0 }, 200, 640.5);       // 640 é onde a onda passa pelo meio
  assert.equal(flat.dir, "right"); assert.ok(Math.abs(Grips.drag(flat, 10 / W, 0).waveForce) <= 20);
  assert.equal(at({ ...fx, waveOn: false }, 200, 640), null); assert.deepEqual(Grips.drag(flat, 0, 0), { waveAt: 0, waveForce: 0 });
});

const tail = (fx, area) => Grips.all({ ...Engine.BASE, echoOn: true, ...fx }, none, W, H, area).find(p => p.k === "echo");
test("a ponta do eco vai para onde o mouse a leva, em qualquer forma de eco", () => {
  const rng = Engine.mulberry32(8), whole = (a, b) => Math.floor(a + rng() * (b - a + 1));
  let moved = 0;
  for (let i = 0; i < 400; i++) {
    const fx = { ...Engine.BASE, echoOn: true, echoCount: whole(1, 24), echoSize: whole(70, 130), echoSpin: rng() < 0.4 ? 0 : whole(-45, 45), echoDist: rng() < 0.2 ? 0 : whole(1, 60), echoAngle: whole(0, 360) }, p = tail(fx);
    if (!p) continue;
    assert.ok(Math.hypot(...p.pull) > 0.7, "uma ponta que quase não puxa nada: " + JSON.stringify(fx));
    const to = [0.1 + rng() * 0.8, 0.1 + rng() * 0.8], set = Grips.drag(p, to[0] - p.spot[0], to[1] - p.spot[1]), copy = Engine.copiesOf({ ...fx, ...set })[p.path.length - 1];
    assert.ok(set.echoDist >= 0 && set.echoDist <= Grips.FAR && set.echoAngle >= 0 && set.echoAngle <= 360, JSON.stringify(set));
    if (set.echoDist === Grips.FAR) continue;
    // os valores têm uma casa depois da vírgula, e quanto mais cópias, mais o arredondamento pesa
    const off = Math.hypot(0.5 * W + copy.x - to[0] * W, 0.5 * H + copy.y - to[1] * H), slack = Math.hypot(...p.pull) * (0.08 + set.echoDist * 0.001);
    assert.ok(off <= slack, `${off.toFixed(2)} px de erro, ${JSON.stringify({ fx, set })}`); moved++;
  }
  assert.ok(moved > 200, String(moved));
});

test("a ponta do eco é a cópia mais funda que ainda aparece, e parada ela não muda nada", () => {
  const far = { echoCount: 20, echoSize: 100, echoDist: 50, echoAngle: 0 };       // sai da foto depois da quarta
  assert.equal(tail(far).path.length, 4); assert.deepEqual(tail(far).spot, [1, 0.5]);
  assert.equal(tail(far, [0, 0, 0.8, 1]).path.length, 2, "numa foto cortada, conta o que aparece");
  assert.equal(tail(far, [0, 0, 0.55, 1]), undefined);
  assert.equal(tail({ echoCount: 8, echoSize: 100, echoSpin: 45, echoDist: 20 }).path.length, 5, "a volta inteira acaba onde começou: a ponta é a mais longe");
  assert.deepEqual(Grips.drag(tail({ echoDist: 24, echoAngle: 35 }), 0, 0), { echoDist: 24, echoAngle: 35 });
  assert.deepEqual(tail({ echoDist: 0 }).spot, [0.5, 0.5]);
  assert.deepEqual(Grips.drag(tail({ echoDist: 0, echoAngle: 35 }), 0, 0), { echoDist: 0, echoAngle: 35 }, "sem distância, a direção fica a que estava");
  const dist = Controls.EFFECTS.flatMap(e => e.controls).find(c => c.k === "echoDist");
  assert.equal(Grips.FAR, dist.max, "a distância arrastada tem de caber no controle");
});

test("o centro da lente é pego perto dele, anda com o mouse e não sai da foto", () => {
  const fx = { ...Engine.BASE, splitOn: true, splitWay: "out", splitX: 30, splitY: 60 }, p = at(fx, 125, 607);
  assert.equal(p.k, "lens");
  assert.deepEqual(Grips.drag(p, 0.123, -0.2), { splitX: 42.3, splitY: 40 }); assert.deepEqual(Grips.drag(p, 5, -5), { splitX: 100, splitY: 0 });
  assert.equal(at(fx, 150, 600), null); assert.equal(at({ ...fx, splitWay: "fan" }, 120, 600), null); assert.equal(at({ ...fx, splitOn: false }, 120, 600), null);
  // por cima da faixa da fita, o ponto vem primeiro, e em volta dele a faixa continua pegável
  const both = { ...vhs, ...fx, vhsOn: true, vhsTrackPos: 55, vhsTrackH: 10 };
  assert.equal(at(both, 122, 600).k, "lens"); assert.equal(at(both, 200, 600).k, "band");
});
