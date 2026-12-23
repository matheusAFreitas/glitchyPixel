// Testa o erro de bits, o eco e a separação RGB sem abrir o app: node --test scripts/effects.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const Engine = global.Engine = require(path.join(__dirname, "..", "frontend", "engine.js"));
const W = 90, H = 120, { mulberry32 } = Engine;

const paint = (w, h, color) => { const d = new Uint8ClampedArray(w * h * 4); for (let p = 0, o = 0; o < d.length; p++, o += 4) d.set([...color(p % w, (p / w) | 0), 255], o); return d; };
const run = (data, w, h, fx, s = 1) => { const P = { ...Engine.BASE, src: "chan", ...fx }; return Engine.run(data.slice(), w, h, s, P, Engine.lutsFor(P).u); };
const at = (d, w, x, y) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
// um céu claro, uma torre escura e um sol, com um pouco de tudo
const scene = paint(W, H, (x, y) => (x > 30 && x < 45 && y > 50 ? [40 + y / 4, 30 + x / 3, 60] : Math.hypot(x - 65, y - 25) < 12 ? [250, 220, 90] : [90 + y / 2, 130 + x / 4, 190 - y / 3]));
const ramp = paint(256, 40, x => [x, x, x]);

test("bits: trocar, girar e inverter não perdem nenhum valor, e um bit preso perde a metade", () => {
  for (const [way, many] of [["swap", 256], ["turn", 256], ["flip", 256], ["stuck", 128]]) for (let force = 3; force <= 8; force++) for (let seed = 0; seed < 12; seed++) {
    const out = run(ramp, 256, 40, { bitsOn: true, bitsWay: way, bitsForce: force, bitsRows: 100, bitsEach: false, bitsSeed: seed });
    for (let c = 0; c < 3; c++) {
      const row = Array.from({ length: 256 }, (_, x) => out[x * 4 + c]), far = Math.max(...row.map((v, x) => Math.abs(v - x)));
      assert.equal(new Set(row).size, many, [way, force, seed, c].join());
      assert.ok(far < 2 ** force, `${way}, ${force} bits: um valor andou ${far}`);
    }
    assert.ok(!Buffer.from(out).equals(Buffer.from(ramp)), [way, force, seed].join() + ": nada mudou");
  }
});

test("bits: a cor poupada fica inteira, e as outras quebram", () => {
  for (const bitsWay of ["mix", "swap", "turn", "flip", "stuck", "late"]) for (let c = 0; c < 3; c++) {
    let changed = 0;
    for (let seed = 0; seed < 10; seed++) {
      const out = run(scene, W, H, { bitsOn: true, bitsWay, bitsRows: 100, bitsSkip: "rgb"[c], bitsSeed: seed });
      for (let o = 0; o < out.length; o += 4) { assert.equal(out[o + c], scene[o + c]); if (out[o + (c + 1) % 3] !== scene[o + (c + 1) % 3]) changed++; }
    }
    assert.ok(changed > W * H, bitsWay);
  }
  assert.equal(Engine.spare("", "r", "rgb"), "r");
  assert.equal(Engine.spare("rg", "b", "rgb"), "rg", "uma cor sempre sobra");
  assert.equal(Engine.spare("rg", "r", "rgb"), "g");
});

test("bits: alguma faixa sempre quebra, em 100% quebram todas, e são as mesmas na exportação", () => {
  const broken = (fx, k = 1) => { const big = paint(W * k, H * k, () => [90, 140, 200]), out = run(big, W * k, H * k, { bitsOn: true, bitsWay: "flip", ...fx }, k); return Array.from({ length: H }, (_, y) => (at(out, W * k, 5, y * k + (k >> 1)).join() !== "90,140,200" ? 1 : 0)); };
  for (let bitsSeed = 0; bitsSeed < 60; bitsSeed++) {
    const few = { bitsSeed, bitsRows: 1, bitsBand: 60 }, some = { bitsSeed, bitsRows: 40, bitsBand: 12 };
    assert.ok(broken(few).includes(1), "nada quebrou no sorteio " + bitsSeed);
    assert.ok(!broken({ ...some, bitsRows: 100 }).includes(0));
    for (const fx of [few, some]) assert.deepEqual(broken(fx, 3), broken(fx), JSON.stringify(fx));
  }
});

test("bits: o atraso só aparece quando algum fio se atrasa", () => {
  assert.equal(Engine.lagged({ ...Engine.BASE, bitsWay: "late" }), true);
  for (const bitsWay of ["swap", "turn", "flip", "stuck"]) assert.equal(Engine.lagged({ ...Engine.BASE, bitsWay }), false);
  for (let bitsSeed = 0; bitsSeed < 40; bitsSeed++) {
    const fx = { bitsOn: true, bitsRows: 100, bitsEach: false, bitsSeed }, moved = !Buffer.from(run(scene, W, H, { ...fx, bitsLag: 9 })).equals(Buffer.from(run(scene, W, H, { ...fx, bitsLag: 30 })));
    if (moved) assert.ok(Engine.lagged({ ...Engine.BASE, ...fx }), "sorteio " + bitsSeed);
  }
});

test("eco: uma cópia sem cor é a própria foto deslocada", () => {
  for (const [echoAngle, dx, dy] of [[0, 10, 0], [90, 0, -10], [180, -10, 0], [270, 0, 10]]) {
    const out = run(scene, W, H, { echoOn: true, echoCount: 1, echoSize: 100, echoDist: 10, echoAngle, echoTint: 0, echoForce: 100 });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inside = x - dx >= 0 && x - dx < W && y - dy >= 0 && y - dy < H;
      assert.deepEqual(at(out, W, x, y), inside ? at(scene, W, x - dx, y - dy) : at(scene, W, x, y), [echoAngle, x, y].join());
    }
  }
});

test("eco: cada cópia cabe na anterior, e fora da primeira a foto fica inteira", () => {
  const out = run(scene, W, H, { echoOn: true, echoSize: 80 });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(x + 0.5 - W / 2) > 0.4 * W + 1 || Math.abs(y + 0.5 - H / 2) > 0.4 * H + 1) assert.deepEqual(at(out, W, x, y), at(scene, W, x, y));
  const P = { ...Engine.BASE, echoSize: 80, echoSpin: 10, echoDist: 12, echoAngle: 30 }, list = Engine.copiesOf(P);
  assert.equal(list.length, P.echoCount);
  // a segunda está para a primeira como a primeira está para a foto
  const [a, b] = list, t = 10 * Math.PI / 180, x = (a.x * Math.cos(t) - a.y * Math.sin(t)) * 0.8 + a.x, y = (a.x * Math.sin(t) + a.y * Math.cos(t)) * 0.8 + a.y;
  assert.ok(Math.hypot(b.x - x, b.y - y) < 1e-9 && Math.abs(b.size - 0.64) < 1e-9);
});

test("eco: no rastro, a parte que se repete fica por cima, inteira", () => {
  const Y = Array.from({ length: W * H }, (_, p) => { const [r, g, b] = at(scene, W, p % W, (p / W) | 0); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }), order = Y.map((v, p) => [v, p]).sort((a, b) => a[0] - b[0]).map(a => a[1]);
  for (const echoOf of ["light", "dark"]) for (const echoPart of [5, 20, 50, 80, 95]) {
    const out = run(scene, W, H, { echoOn: true, echoOf, echoPart, echoSize: 100, echoDist: 6, echoAngle: 0, echoCount: 5 }), changed = p => at(out, W, p % W, (p / W) | 0).join() !== at(scene, W, p % W, (p / W) | 0).join();
    const ranked = echoOf === "light" ? [...order].reverse() : order, sure = Math.floor((echoPart / 100 - 0.03) * ranked.length);
    assert.ok(!ranked.slice(0, sure).some(changed), `${echoOf}, ${echoPart}%: o rastro passou por cima do que se repete`);
    assert.ok(ranked.slice(sure).some(changed), `${echoOf}, ${echoPart}%: não apareceu`);
  }
  // em faixas chapadas, vale a divisão mais próxima da pedida
  const flat = paint(W, H, x => (x < 60 ? [200, 200, 200] : [20, 20, 20])), out = run(flat, W, H, { echoOn: true, echoOf: "light", echoPart: 10, echoSize: 100, echoDist: 8, echoAngle: 0, echoCount: 2 });
  assert.deepEqual(at(out, W, 30, 60), [200, 200, 200]);
  assert.notDeepEqual(at(out, W, 70, 60), [20, 20, 20]);
  const plain = paint(W, H, () => [80, 80, 80]);
  assert.ok(Buffer.from(run(plain, W, H, { echoOn: true, echoOf: "dark" })).equals(Buffer.from(plain)), "numa foto lisa, não há o que repetir");
});

test("separação RGB: em linha, o vermelho vai para um lado, o azul para o outro, e o verde fica", () => {
  const out = run(scene, W, H, { splitOn: true, splitDist: 7, splitAngle: 0 });
  for (let y = 0; y < H; y++) for (let x = 7; x < W - 7; x++) assert.deepEqual(at(out, W, x, y), [at(scene, W, x - 7, y)[0], at(scene, W, x, y)[1], at(scene, W, x + 7, y)[2]]);
  const up = run(scene, W, H, { splitOn: true, splitDist: 7, splitAngle: 90 });
  for (let y = 7; y < H - 7; y++) for (let x = 0; x < W; x++) assert.equal(at(up, W, x, y)[0], at(scene, W, x, y + 7)[0]);
});

test("separação RGB: na lente, o centro escolhido fica inteiro, e a distância cresce até a borda", () => {
  const lines = paint(W, H, (x, y) => ((x >> 1) + (y >> 1)) % 2 ? [255, 255, 255] : [0, 0, 0]);
  for (const [splitX, splitY] of [[50, 50], [20, 80], [100, 0]]) {
    const out = run(lines, W, H, { splitOn: true, splitWay: "out", splitDist: 15, splitX, splitY }), cx = W * splitX / 100, cy = H * splitY / 100, off = { near: [0, 0], far: [0, 0] };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), kind = d < 1 ? "near" : d > 30 ? "far" : "", [r, g, b] = at(out, W, x, y);
      assert.equal(g, at(lines, W, x, y)[1]);
      if (kind) { off[kind][0]++; if (r !== g || b !== g) off[kind][1]++; }
    }
    assert.equal(off.near[1], 0, "o centro mudou");
    assert.ok(off.far[1] > 0.4 * off.far[0], "longe do centro, quase nada mudou");
  }
});

// a mesma foto, k vezes maior, tem de dar o mesmo desenho: é assim que a exportação sai igual à tela
test("os três saem iguais na tela e na exportação", () => {
  const rng = mulberry32(5), pick = l => l[Math.floor(rng() * l.length)], whole = (a, b) => Math.floor(a + rng() * (b - a + 1)), k = 3;
  const big = paint(W * k, H * k, (x, y) => at(scene, W, (x / k) | 0, (y / k) | 0));
  const ideas = {
    bits: () => ({ bitsOn: true, bitsWay: pick(["mix", "swap", "turn", "flip", "stuck", "late"]), bitsForce: whole(3, 8), bitsRows: whole(1, 100), bitsBand: whole(1, 60), bitsEach: rng() < 0.5, bitsLag: whole(1, 60), bitsSeed: whole(0, 1e6) }),
    eco: () => ({ echoOn: true, echoOf: pick(["all", "light", "dark"]), echoPart: whole(5, 95), echoCount: whole(1, 24), echoSize: whole(80, 120), echoSpin: whole(-45, 45), echoDist: whole(0, 30), echoAngle: whole(0, 360), echoTint: whole(0, 100), echoForce: whole(10, 100), echoSeed: whole(0, 1e6) }),
    separação: () => ({ splitOn: true, splitWay: pick(["line", "fan", "out"]), splitDist: whole(1, 30), splitAngle: whole(0, 360), splitX: whole(0, 100), splitY: whole(0, 100), splitVary: whole(0, 100), splitSeed: whole(0, 1e6) })
  };
  for (const [name, idea] of Object.entries(ideas)) for (let i = 0; i < 60; i++) {
    const fx = idea(), a = run(scene, W, H, fx), b = run(big, W * k, H * k, fx, k);
    let off = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = at(a, W, x, y), q = at(b, W * k, x * k + 1, y * k + 1); if (p.some((v, c) => Math.abs(v - q[c]) > 40)) off++; }
    assert.ok(off < 0.08 * W * H, `${name}: ${off} de ${W * H} pontos diferentes, ${JSON.stringify(fx)}`);
  }
});
