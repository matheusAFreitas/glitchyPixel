// Testa o erro de bits, o eco, a separação RGB, a onda, o dithering e o CRT sem abrir o app: node --test scripts/effects.test.js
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

test("onda: sem variação, cada linha só anda, e na beira a foto se repete no espelho", () => {
  const flat = { waveOn: true, waveWay: "square", waveForce: 7, waveSize: 20, waveVary: 0, waveApart: 0 }, mirror = (v, n) => (v < 0 ? -v - 1 : v >= n ? 2 * n - 1 - v : v), way = p => ((p + 0.5) / 20 % 1 < 0.5 ? 7 : -7);
  const rows = run(scene, W, H, { ...flat, waveAxis: "rows" }), cols = run(scene, W, H, { ...flat, waveAxis: "cols" }), both = run(scene, W, H, { ...flat, waveAxis: "both" });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    assert.deepEqual(at(rows, W, x, y), at(scene, W, mirror(x - way(y), W), y), `linha ${y}, ${x}`);
    assert.deepEqual(at(cols, W, x, y), at(scene, W, x, mirror(y - way(x), H)), `coluna ${x}, ${y}`);
  }
  assert.ok(Buffer.from(both).equals(Buffer.from(run(rows, W, H, { ...flat, waveAxis: "cols" }))), "as duas não são uma depois da outra");
});

test("onda: a posição dá a volta, o sorteio só conta com variação, e sem força nada muda", () => {
  const same = (a, b) => Buffer.from(a).equals(Buffer.from(b)), wave = more => run(scene, W, H, { waveOn: true, waveSize: 40, ...more });
  for (const waveWay of ["sine", "saw", "square"]) {
    const [a, b] = [0, 100].map(waveAt => wave({ waveWay, waveAt }));
    assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 1), waveWay + ": em 100% a onda não voltou para onde estava em 0%");
    assert.ok(same(wave({ waveWay, waveVary: 0, waveSeed: 1 }), wave({ waveWay, waveVary: 0, waveSeed: 2 })));
    assert.ok(!same(wave({ waveWay, waveVary: 30, waveSeed: 1 }), wave({ waveWay, waveVary: 30, waveSeed: 2 })));
  }
  assert.ok(same(wave({ waveForce: 0 }), scene));
  const gray = paint(W, H, (x, y) => { const v = 60 + ((x * 7 + y * 3) % 150); return [v, v, v]; }), split = d => { let n = 0; for (let o = 0; o < d.length; o += 4) if (d[o] !== d[o + 1] || d[o + 2] !== d[o + 1]) n++; return n; };
  assert.equal(split(run(gray, W, H, { waveOn: true, waveApart: 0 })), 0); assert.ok(split(run(gray, W, H, { waveOn: true, waveApart: 50 })) > W * H / 2);
});

const DITHER = { bw: 2, gb: 4, amber: 4, cga: 4, c64: 16 }, WAYS = ["grid", "loose", "dots"];
test("dithering: só saem as cores da lista, em quadradinhos do tamanho pedido", () => {
  for (const ditherWay of WAYS) {
    for (const [ditherInk, many] of Object.entries(DITHER)) {
      const out = run(scene, W, H, { ditherOn: true, ditherWay, ditherInk, ditherSize: 1 }), used = new Set(Array.from({ length: W * H }, (_, p) => at(out, W, p % W, (p / W) | 0).join()));
      assert.ok(used.size > 1 && used.size <= many, `${ditherInk}, ${ditherWay}: ${used.size} cores`);
    }
    for (let ditherTones = 2; ditherTones <= 8; ditherTones++) {
      const out = run(ramp, 256, 40, { ditherOn: true, ditherWay, ditherTones, ditherSize: 1 });
      assert.deepEqual([...new Set(out.filter((_, i) => i % 4 < 3))].sort((a, b) => a - b), [...Uint8ClampedArray.from({ length: ditherTones }, (_, i) => i * 255 / (ditherTones - 1))], `${ditherTones} tons, ${ditherWay}`);
    }
    const cell = ditherWay === "dots" ? 3 : 6, out = run(scene, W, H, { ditherOn: true, ditherWay, ditherSize: 6 });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.deepEqual(at(out, W, x, y), at(out, W, x - x % cell, y - y % cell));
  }
});

test("dithering: de longe, o brilho e a cor são os da foto", () => {
  const N = 96, mean = (d, c) => { let sum = 0; for (let o = c; o < d.length; o += 4) sum += d[o]; return sum * 4 / d.length; };
  for (const ditherWay of WAYS) for (let v = 5; v < 255; v += 25) {
    const gray = run(paint(N, N, () => [v, v, v]), N, N, { ditherOn: true, ditherWay, ditherInk: "bw", ditherSize: 1 });
    assert.ok(Math.abs(mean(gray, 0) - v) <= 8.5, `${ditherWay}: o cinza ${v} virou ${mean(gray, 0).toFixed(1)}`);
    const color = [v, 255 - v, 90], out = run(paint(N, N, () => color), N, N, { ditherOn: true, ditherWay, ditherSize: 1 });
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(mean(out, c) - color[c]) <= 3.5, `${ditherWay}: ${color} virou ${[0, 1, 2].map(i => mean(out, i).toFixed(1))}`);
    // sem pontinhos, uma cor lisa continua lisa
    assert.equal(new Set(run(paint(N, N, () => color), N, N, { ditherOn: true, ditherWay, ditherForce: 0 }).filter((_, i) => i % 4 === 0)).size, 1);
  }
  // as cores que a lista de cada computador consegue misturar
  for (const [ditherInk, color] of [["cga", [128, 160, 200]], ["cga", [60, 60, 60]], ["c64", [120, 90, 80]], ["c64", [110, 140, 150]], ["c64", [200, 200, 200]]]) {
    const out = run(paint(N, N, () => color), N, N, { ditherOn: true, ditherInk, ditherSize: 1 });
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(mean(out, c) - color[c]) <= 20, `${ditherInk}: ${color} virou ${[0, 1, 2].map(i => mean(out, i).toFixed(1))}`);
  }
});

const TUBES = ["slots", "dots", "stripes"], luma = (d, w, x0, y0, x1, y1) => { let sum = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const [r, g, b] = at(d, w, x, y); sum += 0.2126 * r + 0.7152 * g + 0.0722 * b; } return sum / (x1 - x0) / (y1 - y0); };
test("CRT: a foto fica no lugar e quase com o mesmo brilho, e com tudo em zero ela não muda", () => {
  const flat = { crtOn: true, crtGlow: 0, crtCurve: 0 };
  for (const crtWay of TUBES) {
    for (const crtSize of [4, 5, 9, 23]) for (const v of [30, 90, 150, 210, 250]) {
      const out = run(paint(95, 97, () => [v, v, v]), 95, 97, { ...flat, crtWay, crtSize }), now = luma(out, 95, 0, 0, 95, 97);
      assert.ok(now > 0.78 * v && now < 1.02 * v, `${crtWay}, ${crtSize} px: ${v} virou ${now.toFixed(1)}`);
    }
    const out = run(scene, W, H, { ...flat, crtWay, crtSize: 4, crtDots: 0, crtLines: 0 });
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) if (x > 48 && y > 40) assert.ok(at(out, W, x, y).every((v, c) => Math.abs(v - at(scene, W, x, y)[c]) <= 3), `${crtWay}: ${x}, ${y}`);
    // um pontinho de cada cor: num cinza, elas acendem em lugares diferentes
    const gray = run(paint(96, 96, () => [90, 90, 90]), 96, 96, { ...flat, crtWay, crtSize: 24, crtDots: 100 }), top = [0, 1, 2].map(c => { const row = Array.from({ length: 24 }, (_, x) => { let sum = 0; for (let y = 0; y < 48; y++) sum += gray[(y * 96 + x) * 4 + c]; return sum; }); return row.indexOf(Math.max(...row)) % (crtWay === "dots" ? 12 : 24); });
    assert.equal(new Set(top).size, 3, `${crtWay}: ${top}`);
  }
});

test("CRT: o claro vaza para o escuro em volta, e uma foto escura não ganha luz", () => {
  const lamp = paint(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 20 ? [255, 255, 255] : [10, 10, 10])), glow = crtGlow => run(lamp, 200, 200, { crtOn: true, crtCurve: 0, crtGlow });
  const [none, some, full] = [0, 50, 100].map(glow), ring = (d, a, b) => luma(d, 200, 100 + a, 90, 100 + b, 110);
  assert.ok(ring(none, 26, 34) < 14); assert.ok(ring(some, 26, 34) > ring(none, 26, 34) + 10); assert.ok(ring(full, 26, 34) > ring(some, 26, 34) + 10);
  assert.ok(ring(full, 26, 34) > ring(full, 46, 54) + 10, "não diminui com a distância");
  const dark = crtGlow => luma(run(paint(90, 90, () => [30, 30, 30]), 90, 90, { crtOn: true, crtCurve: 0, crtGlow }), 90, 0, 0, 90, 90);
  assert.ok(dark(100) < dark(0) + 5);
});

test("CRT: o vidro curvo deixa os cantos pretos, do tamanho do corte, e o meio no lugar", () => {
  const white = paint(200, 300, () => [230, 230, 230]), view = (more, d = white) => { const out = run(d, 200, 300, { crtOn: true, ...more }); return (x, y) => luma(out, 200, Math.max(0, x - 2), Math.max(0, y - 2), Math.min(200, x + 3), Math.min(300, y + 3)); };
  const flat = view({ crtCurve: 0 }), bent = view({ crtCurve: 60 });
  for (const [x, y] of [[0, 0], [199, 0], [0, 299], [199, 299]]) { assert.ok(flat(x, y) > 120, `${x}, ${y}: preto numa tela reta`); assert.equal(bent(x, y), 0, `${x}, ${y}`); }
  for (const [x, y] of [[100, 2], [2, 150], [197, 150], [100, 297], [100, 150]]) assert.ok(bent(x, y) > 120, `${x}, ${y}: preto no meio de um lado`);
  // o vidro emoldura só o que o corte deixa, e fora dele não sobra nada
  const cut = view({ crtCurve: 60, crtArea: [0.2, 0.1, 0.7, 0.5] });
  for (const [x, y] of [[42, 32], [137, 32], [42, 147], [137, 147], [100, 200], [180, 90], [20, 90]]) assert.equal(cut(x, y), 0, `${x}, ${y}`);
  for (const [x, y] of [[90, 33], [43, 90], [136, 90], [90, 146], [90, 90]]) assert.ok(cut(x, y) > 120, `${x}, ${y}`);
  const dot = paint(200, 300, (x, y) => (Math.hypot(x - 90, y - 90) < 8 ? [230, 230, 230] : [0, 0, 0])), seen = view({ crtCurve: 100, crtArea: [0.2, 0.1, 0.7, 0.5] }, dot);
  assert.ok(seen(90, 90) > 120 && seen(90, 110) < 60 && seen(110, 90) < 60);
});

// a mesma foto, k vezes maior, tem de dar o mesmo desenho: é assim que a exportação sai igual à tela
test("todos saem iguais na tela e na exportação", () => {
  const rng = mulberry32(5), pick = l => l[Math.floor(rng() * l.length)], whole = (a, b) => Math.floor(a + rng() * (b - a + 1)), k = 3;
  const big = paint(W * k, H * k, (x, y) => at(scene, W, (x / k) | 0, (y / k) | 0));
  const ideas = {
    bits: () => ({ bitsOn: true, bitsWay: pick(["mix", "swap", "turn", "flip", "stuck", "late"]), bitsForce: whole(3, 8), bitsRows: whole(1, 100), bitsBand: whole(1, 60), bitsEach: rng() < 0.5, bitsLag: whole(1, 60), bitsSeed: whole(0, 1e6) }),
    eco: () => ({ echoOn: true, echoOf: pick(["all", "light", "dark"]), echoPart: whole(5, 95), echoCount: whole(1, 24), echoSize: whole(80, 120), echoSpin: whole(-45, 45), echoDist: whole(0, 30), echoAngle: whole(0, 360), echoTint: whole(0, 100), echoForce: whole(10, 100), echoSeed: whole(0, 1e6) }),
    separação: () => ({ splitOn: true, splitWay: pick(["line", "fan", "out"]), splitDist: whole(1, 30), splitAngle: whole(0, 360), splitX: whole(0, 100), splitY: whole(0, 100), splitVary: whole(0, 100), splitSeed: whole(0, 1e6) }),
    onda: () => ({ waveOn: true, waveWay: pick(["sine", "saw", "square"]), waveAxis: pick(["rows", "cols", "both"]), waveForce: whole(0, 60), waveSize: whole(10, 200), waveAt: whole(0, 100), waveVary: whole(0, 100), waveApart: whole(0, 100), waveSeed: whole(0, 1e6) }),
    dithering: () => ({ ditherOn: true, ditherInk: pick(["photo", ...Object.keys(DITHER)]), ditherTones: whole(2, 8), ditherWay: pick(WAYS), ditherSize: whole(1, 24), ditherForce: whole(0, 100) }),
    CRT: () => ({ crtOn: true, crtWay: pick(TUBES), crtSize: whole(4, 40), crtDots: whole(0, 100), crtLines: whole(0, 100), crtGlow: whole(0, 100), crtCurve: whole(0, 100), crtArea: pick([undefined, [0.1, 0.2, 0.8, 0.9]]) }),
    "cor falsa": () => ({ falseOn: true, falseWide: whole(0, 100), falseShift: whole(-50, 50), falseRest: pick(["gray", "photo"]), falseHue: whole(0, 360), falseNoise: whole(0, 100), falseSize: whole(1, 24), falseForce: whole(0, 100), falseSeed: whole(0, 1e6) }),
    "circuit bending": () => ({ bendOn: true, bendWire: pick(["both", "blue", "red", "cut"]), bendRings: pick([0, 0, whole(1, 16)]), bendDark: whole(0, 100), bendGain: whole(1, 8), bendMix: whole(0, 100), bendHue: whole(0, 360), bendNoise: whole(0, 100), bendSize: whole(1, 12), bendLines: whole(0, 100), bendForce: whole(0, 100), bendSeed: whole(0, 1e6) })
  };
  // no CRT, cada ponto da tela junta a luz de vários da exportação, e a borda de um pontinho cai no meio dele
  const joined = (d, x, y) => { const sum = [0, 0, 0]; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) at(d, W * k, x * k + i, y * k + j).forEach((v, c) => { sum[c] += v / k / k; }); return sum; };
  for (const [name, idea] of Object.entries(ideas)) for (let i = 0; i < 60; i++) {
    const fx = idea(), a = run(scene, W, H, fx), b = run(big, W * k, H * k, fx, k);
    let off = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = at(a, W, x, y), q = name === "CRT" ? joined(b, x, y) : at(b, W * k, x * k + 1, y * k + 1); if (p.some((v, c) => Math.abs(v - q[c]) > (name === "CRT" ? 60 : 40))) off++; }
    assert.ok(off < 0.08 * W * H, `${name}: ${off} de ${W * H} pontos diferentes, ${JSON.stringify(fx)}`);
  }
});

/* ---------- cor falsa ---------- */
test("cor falsa: do escuro ao claro, as cores vêm na ordem do Expert RAW, com cinza entre elas", () => {
  const wide = more => { const d = run(ramp, 256, 40, { falseOn: true, falseNoise: 0, falseSize: 1, ...more }), seen = []; for (let x = 0; x < 256; x++) { const c = at(d, 256, x, 5).join(); if (c !== seen.at(-1)) seen.push(c); } return seen; };
  const [purple, blue, green, pink, yellow, red] = ["200,46,250", "28,8,112", "21,255,33", "230,155,205", "255,255,30", "255,32,24"], gray = v => [v, v, v].join();
  for (const falseWide of [0, 40, 90]) assert.deepEqual(wide({ falseWide }), [purple, blue, gray(57), green, gray(128), pink, gray(195), yellow, red], falseWide + "%");
  assert.deepEqual(wide({ falseWide: 100 }), [purple, blue, green, pink, yellow, red]);
  assert.deepEqual(wide({ falseWide: 100, falseHue: 360 }), wide({ falseWide: 100 }));
  assert.equal(wide({ falseWide: 100, falseHue: 120 })[2], "33,21,255", "o verde girado 120° é azul");
});

test("cor falsa: o que fica entre as cores pode ser a foto, deslocar anda com elas, e em 0% nada muda", () => {
  const fx = more => run(ramp, 256, 40, { falseOn: true, falseNoise: 0, falseSize: 1, ...more }), photo = fx({ falseRest: "photo" });
  assert.deepEqual(at(photo, 256, 190, 5), [190, 190, 190]); assert.deepEqual(at(photo, 256, 100, 5), [21, 255, 33]);
  const greens = d => Array.from({ length: 256 }, (_, x) => x).filter(x => at(d, 256, x, 5).join() === "21,255,33"), mid = d => { const g = greens(d); return (g[0] + g.at(-1)) / 2; };
  assert.ok(Math.abs(mid(fx()) - mid(fx({ falseShift: 20 })) - 51) <= 1);
  assert.deepEqual([...fx({ falseForce: 0 })], [...ramp]);
  assert.notDeepEqual([...fx({ falseNoise: 50, falseSeed: 1 })], [...fx({ falseNoise: 50, falseSeed: 2 })]);
});

/* ---------- circuit bending ---------- */
test("circuit bending: o cinza estoura em cor, o preto continua preto, e em 0% nada muda", () => {
  const gray = paint(200, 200, x => [x, x, x].map(v => 30 + v)), bend = more => run(gray, 200, 200, { bendOn: true, bendLines: 0, ...more }), wide = d => { let n = 0; for (let o = 0; o < d.length; o += 4) if (Math.max(d[o], d[o + 1], d[o + 2]) - Math.min(d[o], d[o + 1], d[o + 2]) > 120) n++; return n; };
  assert.ok(wide(bend()) > 0.6 * 200 * 200);
  assert.deepEqual([...bend({ bendForce: 0 })], [...gray]);
  assert.notDeepEqual([...bend({ bendSeed: 1 })], [...bend({ bendSeed: 2 })]);
  // o brilho chega certo: o lado claro continua mais claro que o escuro
  for (const bendWire of ["both", "blue", "red"]) { const d = bend({ bendWire }), side = x0 => { let sum = 0; for (let y = 0; y < 200; y++) for (let x = x0; x < x0 + 40; x++) { const [r, g, b] = at(d, 200, x, y); sum += 0.299 * r + 0.587 * g + 0.114 * b; } return sum; }; assert.ok(side(160) > 2 * side(0), bendWire); }
  // sem ruído, sem mistura e com os dois fios soltos, o cinza é verde
  const [r, g, b] = at(bend({ bendNoise: 0, bendMix: 0 }), 200, 120, 100); assert.ok(g > r + 100 && g > b + 100, [r, g, b].join());
  for (const v of [0, 128, 255]) assert.equal(run(paint(1, 1, () => [v, v, v]), 1, 1, { bendOn: true }).length, 4);
});

test("circuit bending: com os fios cortados tudo é verde, e as faixas partem o brilho como no vídeo da câmera", () => {
  const wide = paint(256, 20, x => [x, x, x]), bend = more => run(wide, 256, 20, { bendOn: true, bendWire: "cut", bendNoise: 0, bendSize: 1, bendLines: 0, ...more }), plain = bend(), cut = bend({ bendRings: 8 });
  for (const d of [plain, cut]) for (let x = 0; x < 256; x++) { const [r, g, b] = at(d, 256, x, 5); assert.ok(g > 100 && g >= r + 100 && b < 60, `${x}: ${r}, ${g}, ${b}`); }
  const falls = d => { let n = 0; for (let x = 1; x < 256; x++) if (at(d, 256, x, 5)[1] < at(d, 256, x - 1, 5)[1] - 40) n++; return n; };
  assert.equal(falls(plain), 0); assert.ok(falls(cut) >= 8, String(falls(cut)));
  // no vídeo, o branco estourado é um verde médio e liso
  assert.ok(Math.abs(at(cut, 256, 255, 5)[1] - 220) < 12, String(at(cut, 256, 255, 5)));
  const night = paint(60, 60, () => [0, 0, 0]), black = bendDark => at(run(night, 60, 60, { bendOn: true, bendNoise: 0, bendMix: 0, bendLines: 0, bendDark }), 60, 30, 30);
  assert.ok(black(0)[1] < 30 && black(100)[1] > 110 && black(100)[0] < 10, `${black(0)} e ${black(100)}`);
  assert.deepEqual([...bend({ bendRings: 1 })], [...bend({ bendRings: 2 })]);
});

/* ---------- os efeitos das estéticas ---------- */
const { BUILTIN_PRESETS: PRESETS, PRESET_EXTRAS } = require(path.join(__dirname, "..", "frontend", "presets.js")), same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const KINDS = ["spark", "star", "heart", "flower", "bubble", "light", "ring", "cloud", "eye", "cross"];

test("saturação: em zero nada muda, em -100 a foto fica cinza com o mesmo brilho", () => {
  assert.ok(same(run(scene, W, H, { sat: 0 }), scene));
  const out = run(scene, W, H, { sat: -100 });
  for (let p = 0; p < W * H; p++) {
    const [r, g, b] = at(out, W, p % W, (p / W) | 0), [R, G, B] = at(scene, W, p % W, (p / W) | 0);
    assert.ok(r === g && g === b && Math.abs(r - (0.2126 * R + 0.7152 * G + 0.0722 * B)) <= 1);
  }
});

test("lente: sem nada ligado a foto fica igual, a curva aumenta o meio, e os cantos seguem o corte", () => {
  assert.ok(same(run(scene, W, H, { lensOn: true, lensBend: 0, lensDark: 0 }), scene));
  const dot = paint(W, H, (x, y) => (Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2) < 10 ? [255, 255, 255] : [0, 0, 0])), lit = d => { let n = 0; for (let o = 0; o < d.length; o += 4) if (d[o] > 127) n++; return n; };
  assert.ok(lit(run(dot, W, H, { lensOn: true, lensBend: 80, lensDark: 0 })) > 1.5 * lit(dot));
  const gray = paint(W, H, () => [120, 120, 120]);
  for (const [lensInk, sign] of [["black", -1], ["white", 1]]) for (const crtArea of [undefined, [0.2, 0.1, 0.7, 0.5]]) {
    const out = run(gray, W, H, { lensOn: true, lensBend: 0, lensDark: 80, lensInk, crtArea }), [x0, y0, x1, y1] = crtArea || [0, 0, 1, 1];
    assert.ok((at(out, W, Math.round(x0 * W) + 1, Math.round(y0 * H) + 1)[0] - 120) * sign > 40, `${lensInk}: o canto não mudou`);
    assert.ok(Math.abs(at(out, W, Math.floor((x0 + x1) * W / 2), Math.floor((y0 + y1) * H / 2))[0] - 120) <= 1);
  }
});

test("degradê: tingir guarda o brilho, iluminar só clareia, e as cores ficam do lado certo", () => {
  const Y = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b, wash = more => run(scene, W, H, { washOn: true, washTop: "#ff0000", washEnd: "#0000ff", washForce: 100, ...more });
  const tint = wash({ washWay: "tint" }), light = wash({ washWay: "light" });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const was = at(scene, W, x, y);
    assert.ok(Math.abs(Y(at(tint, W, x, y)) - Y(was)) <= 1.5, `${x}, ${y}`);
    assert.ok(at(light, W, x, y).every((v, c) => v >= was[c] - 1));
  }
  const [r, , b] = at(tint, W, 5, 2), [r2, , b2] = at(tint, W, 5, H - 2);
  assert.ok(r > b && b2 > r2, "270° é a segunda cor embaixo");
});

test("brilho difuso: só clareia, e abaixo do limite nada brilha", () => {
  const lamp = paint(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 20 ? [255, 255, 255] : [10, 10, 10])), out = run(lamp, 200, 200, { hazeOn: true, hazeFrom: 50, hazeForce: 100 });
  assert.ok(out.every((v, i) => v >= lamp[i]));
  assert.ok(at(out, 200, 100, 75)[0] > at(out, 200, 100, 60)[0] && at(out, 200, 100, 75)[0] > 30);
  const dark = paint(60, 60, () => [40, 40, 40]);
  assert.ok(same(run(dark, 60, 60, { hazeOn: true, hazeFrom: 50 }), dark));
});

test("enfeites: todos aparecem, o sorteio muda o lugar deles, e o resto da foto fica igual", () => {
  for (const decoKind of KINDS) {
    const deco = more => run(scene, W, H, { decoOn: true, decoKind, decoMany: 3, decoSize: 24, decoGlow: 0, decoInk: "#ff00ff", decoSeed: 4, ...more }), out = deco();
    let n = 0; for (let p = 0; p < W * H; p++) if (at(out, W, p % W, (p / W) | 0).join() !== at(scene, W, p % W, (p / W) | 0).join()) n++;
    assert.ok(n > 40 && n < 0.35 * W * H, `${decoKind}: ${n} pontos`);
    assert.ok(!same(out, deco({ decoSeed: 5 })), decoKind);
    assert.ok(same(deco({ decoForce: 0 }), scene));
  }
});

/* ---------- céu, água e os enfeites que partem da foto ---------- */
// uma foto pequena: céu cinza, um poste com um fio, um viaduto e, debaixo dele, um pedaço claro que não é céu
const VW = 240, VH = 300, NEW = ["glint", "glass", "drop", "bokeh", "hearts", "stars", "ribbon", "gaze", "sigil"];
const view = (x, y) => (x >= 110 && x < 122 ? [70, 66, 60] : y === 60 ? [90, 90, 92] : y >= 160 && y < 190 ? [96, 92, 88] : y < 160 ? [186 + y / 12, 194 + y / 12, 200 + y / 12] : y < 230 ? [150, 150, 146] : [60, 92, 44]), town = paint(VW, VH, view);
const blue = ([r, , b]) => b - r > 60, skyFx = { skyOn: true, skyTop: "#0b52d6", skyEnd: "#3f8cff", skyClouds: 0, skySun: "none" };

test("céu: troca o céu, e deixa o poste, o viaduto e o que está embaixo dele", () => {
  const out = run(town, VW, VH, skyFx);
  for (const [x, y] of [[20, 10], [60, 100], [200, 30], [200, 140], [60, 52]]) assert.ok(blue(at(out, VW, x, y)), `${x}, ${y}: ${at(out, VW, x, y)}`);
  for (const [x, y] of [[116, 40], [116, 120], [40, 175], [200, 175], [40, 210], [200, 210], [60, 270]]) assert.ok(at(out, VW, x, y).every((v, c) => Math.abs(v - view(x, y)[c]) < 12), `${x}, ${y}: ${at(out, VW, x, y)}`);
  assert.ok(same(run(town, VW, VH, { ...skyFx, skyForce: 0 }), town));
  const wall = paint(VW, VH, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [30, 30, 30] : [200, 180, 160]);
  assert.ok(same(run(wall, VW, VH, skyFx), wall), "numa foto sem céu, nada muda");
});

test("céu: pega embaixo de uma copa que não vai de lado a lado, e nos vãos entre as folhas", () => {
  const leaf = (x, y) => x < 100 && y >= 70 && y < 190 && !(x >= 40 && x < 52 && y >= 168 && y < 182), look = (x, y) => (leaf(x, y) ? [24, 30, 16] : x > 190 && y > 40 ? [90, 86, 84] : [240 - y / 60, 243 - y / 60, 247 - y / 60]);
  const out = run(paint(VW, VH, look), VW, VH, skyFx);
  for (const [x, y] of [[20, 20], [150, 120], [150, 280], [95, 215], [50, 215], [8, 215], [8, 290], [46, 175]]) assert.ok(blue(at(out, VW, x, y)), `${x}, ${y}: ${at(out, VW, x, y)}`);
  for (const [x, y] of [[20, 120], [80, 100], [220, 200]]) assert.ok(at(out, VW, x, y).every((v, c) => Math.abs(v - look(x, y)[c]) < 12), `${x}, ${y}: ${at(out, VW, x, y)}`);
});

test("céu: pega também o que está dentro de uma roda-gigante, entre os raios, e não a rua da mesma cor lá embaixo", () => {
  const hub = [210, 250], ring = (x, y) => Math.hypot(x - hub[0], y - hub[1]), beam = (x, y) => Math.abs(Math.sin(Math.atan2(y - hub[1], x - hub[0]) * 9)) * ring(x, y) < 5;
  for (const [name, air] of [["azul", (x, y) => [96 + x / 12 + y / 6, 150 + x / 12 + y / 6, 196 + y / 9]], ["cinza", (x, y) => [165 + y / 40, 171 + y / 40, 176 + y / 40]], ["laranja", (x, y) => [215, 140 + y / 12, 90 + y / 9]]]) {
    const look = (x, y) => { const d = ring(x, y); return (d > 170 && d < 188) || d < 16 ? [70, 60, 52] : d < 170 && beam(x, y) ? [235, 215, 180] : air(x, y); };
    const out = run(paint(VW, VH, look), VW, VH, skyFx);
    let all = 0, got = 0, held = 0, firm = 0;
    for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) { const d = ring(x, y), near = at(out, VW, x, y).every((v, c) => Math.abs(v - look(x, y)[c]) < 25); if (d > 30 && d < 165 && !beam(x, y)) { all++; if (!near) got++; } if (d > 173 && d < 185) { firm++; if (near) held++; } }
    assert.ok(got > 0.93 * all, `${name}: do céu de dentro, só ${(got / all).toFixed(2)}`); assert.ok(held > 0.95 * firm, `${name}: do aro, ficou ${(held / firm).toFixed(2)}`);
  }
  const road = (x, y) => (y >= 130 && y < 150 ? [96, 92, 88] : y >= 150 && y < 220 ? [120, 124, 126] : [190, 196, 200]), out = run(paint(VW, VH, road), VW, VH, skyFx);
  assert.ok(blue(at(out, VW, 60, 60))); assert.deepEqual(at(out, VW, 60, 270), [190, 196, 200]);
});

test("água: só pega da linha para baixo", () => {
  const out = run(town, VW, VH, { waterOn: true, waterAt: 60, waterWave: 50 });
  for (let y = 0; y < VH * 0.5; y++) for (let x = 0; x < VW; x++) assert.deepEqual(at(out, VW, x, y), at(town, VW, x, y));
  const [r, , b] = at(out, VW, 60, 280); assert.ok(b > r + 40, `${r}, ${b}`);
});

test("os enfeites que partem da foto aparecem, e em zero somem", () => {
  for (const decoKind of NEW) {
    const deco = more => run(town, VW, VH, { decoOn: true, decoKind, decoMany: 5, decoSize: 90, decoInk: "#ff00ff", decoSeed: 4, ...more }), out = deco();
    let n = 0; for (let p = 0; p < VW * VH; p++) if (at(out, VW, p % VW, (p / VW) | 0).some((v, c) => Math.abs(v - town[p * 4 + c]) > 3)) n++;
    assert.ok(n > 300 && n < 0.8 * VW * VH, `${decoKind}: ${n} pontos`);
    assert.ok(!same(out, deco({ decoSeed: 5 })), decoKind);
    assert.ok(same(deco({ decoForce: 0 }), town), decoKind);
  }
});

test("céu, água e enfeites saem iguais na tela e na exportação", () => {
  const k = 3, big = paint(VW * k, VH * k, (x, y) => view((x / k) | 0, (y / k) | 0));
  const all = { céu: { ...skyFx, skyClouds: 60 }, sol: { ...skyFx, skyClouds: 60, skySun: "sun" }, listrado: { ...skyFx, skySun: "lines", skyX: 40, skyY: 30 }, água: { waterOn: true, waterAt: 55 }, ...Object.fromEntries(NEW.map(decoKind => [decoKind, { decoOn: true, decoKind, decoMany: 5, decoSize: 90 }])) };
  for (const [name, more] of Object.entries(all)) {
    const fx = { ...more, seed: 11 }, a = run(town, VW, VH, fx), b = run(big, VW * k, VH * k, fx, k);
    let off = 0;
    for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) if (at(a, VW, x, y).some((v, c) => Math.abs(v - at(b, VW * k, x * k + 1, y * k + 1)[c]) > 40)) off++;
    assert.ok(off < 0.05 * VW * VH, `${name}: ${off} pontos diferentes`);
  }
});

test("baixa resolução: quadradinhos do tamanho pedido, e o JPEG guarda o brilho geral", () => {
  const out = run(scene, W, H, { lowOn: true, lowSize: 6, lowCrush: 60 });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.deepEqual(at(out, W, x, y), at(out, W, x - x % 6, y - y % 6));
  for (const v of [20, 128, 230]) for (const lowWay of ["hard", "soft"]) assert.ok(run(paint(W, H, () => [v, v, v]), W, H, { lowOn: true, lowWay, lowCrush: 30 }).every((n, i) => i % 4 === 3 || Math.abs(n - v) < 8), `${lowWay}: ${v}`);
});

test("os cinco saem iguais na tela e na exportação", () => {
  const rng = mulberry32(8), pick = l => l[Math.floor(rng() * l.length)], whole = (a, b) => Math.floor(a + rng() * (b - a + 1)), k = 3, ink = () => pick(["#ff7ad9", "#ffffff", "#20c0ff", "#000000", "#9dff6b"]);
  const big = paint(W * k, H * k, (x, y) => at(scene, W, (x / k) | 0, (y / k) | 0));
  const ideas = {
    lente: () => ({ lensOn: true, lensBend: whole(0, 100), lensDark: whole(0, 100), lensInk: pick(["black", "white"]) }),
    degradê: () => ({ washOn: true, washWay: pick(["tint", "light", "over"]), washTop: ink(), washEnd: ink(), washAngle: whole(0, 360), washForce: whole(0, 100) }),
    brilho: () => ({ hazeOn: true, hazeForce: whole(0, 100), hazeFrom: whole(0, 95), hazeSize: whole(2, 60), hazeTint: whole(0, 100), hazeInk: ink() }),
    enfeites: () => ({ decoOn: true, decoKind: pick(KINDS), decoMany: whole(1, 20), decoSize: whole(10, 60), decoVary: whole(0, 60), decoInk: ink(), decoHues: whole(0, 100), decoForce: whole(0, 100), decoGlow: whole(0, 100), decoSeed: whole(0, 1e6) }),
    "baixa resolução": () => ({ lowOn: true, lowSize: whole(1, 12), lowWay: pick(["hard", "soft"]), lowCrush: whole(0, 60) })
  };
  for (const [name, idea] of Object.entries(ideas)) for (let i = 0; i < 40; i++) {
    const fx = idea(), a = run(scene, W, H, fx), b = run(big, W * k, H * k, fx, k);
    let off = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(a, W, x, y).some((v, c) => Math.abs(v - at(b, W * k, x * k + 1, y * k + 1)[c]) > 40)) off++;
    assert.ok(off < 0.08 * W * H, `${name}: ${off} pontos diferentes, ${JSON.stringify(fx)}`);
  }
});

test("toda predefinição só usa valores que existem, dentro dos controles", () => {
  global.Develop = require(path.join(__dirname, "..", "frontend", "develop.js")); global.Lettering = require(path.join(__dirname, "..", "frontend", "lettering.js")); global.TextBox = require(path.join(__dirname, "..", "frontend", "textbox.js"));
  const C = require(path.join(__dirname, "..", "frontend", "controls.js")), all = new Map([...C.CURVE, ...C.COLOR, ...C.EFFECTS.flatMap(e => [{ k: e.toggle, t: "toggle" }, ...e.controls])].map(c => [c.k, c]));
  for (const name of Object.keys(PRESET_EXTRAS)) assert.ok(PRESETS[name] && !PRESETS[name].decoOn, `${name}: os enfeites têm uma camada só deles`);
  for (const [name, state] of [...Object.entries(PRESETS), ...Object.entries(PRESET_EXTRAS)]) for (const [key, v] of Object.entries(state)) {
    if (key === "curves") { for (const pts of Object.values(v)) assert.ok(pts[0][0] === 0 && pts.at(-1)[0] === 1 && pts.every(([x, y], i) => y >= 0 && y <= 1 && (!i || x > pts[i - 1][0])), `${name}: ${JSON.stringify(pts)}`); continue; }
    const c = all.get(key), where = `${name}: ${key} = ${v}`;
    assert.ok(c, where);
    if (c.t === "toggle") assert.equal(typeof v, "boolean", where);
    else if (c.t === "color") assert.match(v, /^#[0-9a-f]{6}$/, where);
    else if (c.options) assert.ok(c.options.some(([o]) => o === v), where);
    else assert.ok(v >= c.min && v <= c.max, where);
  }
});
