// Testa o pincel, a varinha e a máscara na exportação sem abrir o app: node --test scripts/mask.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f));
const Mask = front("mask.js"), Wand = front("wand.js"), { mulberry32 } = front("engine.js");

const paint = (w, h, color) => { const d = new Uint8ClampedArray(w * h * 4); for (let p = 0, o = 0; o < d.length; p++, o += 4) d.set([...color(p % w, (p / w) | 0), 255], o); return d; };
const line = (img, w, h, brush, spots, from = null) => { const s = Mask.stroke(from, img, w, h, { value: 0, soft: 20, tol: null, ...brush }); for (const [x, y] of spots) s.to(x, y); return s.mask; };
const covered = m => m.reduce((sum, v) => sum + (255 - v) / 255, 0);

/* ---------- pincel ---------- */
const W = 60, H = 40, gray = paint(W, H, () => [120, 120, 120]);

test("um pincel de 1 px pinta por inteiro um ponto só, onde quer que o mouse esteja dentro dele", () => {
  for (const soft of [0, 20, 100]) for (const tol of [null, 1, 20]) for (const [x, y] of [[10, 7], [10.01, 7.99], [10.5, 7.5], [10.99, 7.2]]) {
    const m = line(gray, W, H, { size: 1, soft, tol }, [[x, y]]);
    assert.deepEqual([m[7 * W + 10], covered(m)], [0, 1], [soft, tol, x, y].join());
  }
});

test("um pincel sem borda macia cobre o que o tamanho dele diz", () => {
  for (const size of [2, 3, 4, 6, 10, 30]) {
    const c = covered(line(gray, W, H, { size, soft: 0 }, [[30.3, 20.6]])), ideal = Math.PI * size * size / 4;
    assert.ok(Math.abs(c - ideal) < Math.max(0.4, ideal * 0.06), `${size} px: cobriu ${c.toFixed(1)}, e o círculo tem ${ideal.toFixed(1)}`);
  }
});

test("com 1 px, um traço não tem falhas nem engorda", () => {
  for (const [x, y] of [[50.2, 7.4], [50.2, 30.9], [13.7, 35.1], [2.1, 11.3]]) {
    const m = line(gray, W, H, { size: 1, tol: 20 }, [[10.4, 7.4], [x, y]]), on = [...m.keys()].filter(p => m[p] < 255), far = Math.max(Math.abs(Math.floor(x) - 10), Math.abs(Math.floor(y) - 7));
    assert.ok(on.every(p => m[p] === 0));
    assert.ok(on.length > far && on.length <= far * 1.5 + 2, `${on.length} pontos para andar ${far}`);
    for (const p of on) if (p !== on[on.length - 1]) assert.ok(on.some(q => q !== p && Math.abs(q % W - p % W) < 2 && Math.abs(((q / W) | 0) - ((p / W) | 0)) < 2), "um ponto ficou solto");
  }
});

test("um fio escuro de 1 px no céu é pego sem pegar o céu", () => {
  const sky = paint(W, H, x => (x === 25 ? [30, 25, 20] : [200, 170, 190]));
  for (const size of [1, 2]) {
    const m = line(sky, W, H, { size, tol: 20 }, [[25.5, 5.5], [25.5, 30.5]]);
    for (let y = 6; y < 30; y++) for (let x = 20; x < 30; x++) assert.equal(m[y * W + x], x === 25 ? 0 : 255, `${size} px, em ${x},${y}`);
  }
});

test("sem máscara, pôr glitch num lugar o tira do resto, e proteger um lugar deixa o resto como está", () => {
  const put = line(gray, W, H, { size: 9, value: 255 }, [[20.5, 20.5]]), keep = line(gray, W, H, { size: 9, value: 0 }, [[20.5, 20.5]]), at = 20 * W + 20;
  assert.deepEqual([put[at], put[0], keep[at], keep[0]], [255, 0, 0, 255]);
  assert.ok(line(gray, W, H, { size: 9, value: 0 }, [[20.5, 20.5]], put).reduce((a, b) => a + b) < 0.2 * put.reduce((a, b) => a + b), "com máscara, o traço mexe na que já existe");
  const piece = Uint8ClampedArray.from({ length: 6 }, (_, i) => [0, 100, 255, 255, 0, 255][i]);
  assert.deepEqual([...Mask.add(null, piece, 255)], [0, 100, 255, 255, 0, 255]);
  assert.deepEqual([...Mask.add(null, piece, 0)], [255, 155, 0, 0, 255, 0]);
  const was = Uint8ClampedArray.of(255, 255, 0, 40, 0, 255);
  assert.deepEqual([...Mask.add(was, piece, 255)], [255, 255, 255, 255, 0, 255]);
  assert.deepEqual([...Mask.add(was, piece, 0)], [255, 155, 0, 0, 0, 0]);
  assert.deepEqual([...was], [255, 255, 0, 40, 0, 255], "a máscara antiga é do desfazer: não pode mudar");
});

test("o que um pincel de 1 px pinta não some na exportação", () => {
  const k = 5, fio = (x, w) => (x * W / w | 0) === 25, small = paint(W, H, x => (x === 25 ? [30, 25, 20] : [200, 170, 190])), big = paint(W * k, H * k, x => (fio(x, W * k) ? [30, 25, 20] : [200, 170, 190]));
  const m = line(small, W, H, { size: 1, tol: 20 }, [[25.5, 0.5], [25.5, 39.5]]), out = Mask.upscale(m, small, W, H, big, W * k, H * k);
  for (let y = 20; y < H * k - 20; y++) for (let x = 0; x < W * k; x++) { const v = out[y * W * k + x]; assert.ok(fio(x, W * k) ? v < 12 : v > 243, `em ${x},${y}: ${v}`); }
});

/* ---------- varinha ---------- */
const w = 480, h = 360;
/* Um céu que escurece para o alto, com ruído, e uma árvore: copa de folhas com o céu
   aparecendo entre elas, tronco e um fio de poste que divide o céu. haze: quanto a neblina
   deixa a árvore parecida com o céu, de 0 a 1. */
const leaf = (() => { const rnd = mulberry32(3), blobs = Array.from({ length: 420 }, () => { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 88; return [240 + Math.cos(a) * r, 170 + Math.sin(a) * r, 3 + rnd() * 6]; }), m = new Uint8Array(w * h);
  for (const [cx, cy, r] of blobs) for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) < r) m[y * w + x] = 1;
  return m; })();
const what = (x, y) => (y > 290 ? "ground" : Math.abs(y - 60 - x / 40) < 1 ? "wire" : leaf[y * w + x] || (Math.abs(x - 240) < 7 && y > 170) ? "tree" : "sky");
function scene(haze, noise) {
  const rnd = mulberry32(9), near = 1 - haze;
  return paint(w, h, (x, y) => {
    const sky = [225 - y * 0.05 - x * 0.02, 170 + y * 0.12, 190 + y * 0.08], one = what(x, y), n = (rnd() - 0.5) * noise;
    const own = one === "tree" ? [70 + rnd() * 40, 80 + rnd() * 40, 50 + rnd() * 30] : one === "wire" ? [40, 40, 45] : one === "ground" ? [60 + rnd() * 50, 75 + rnd() * 50, 40] : sky;
    return own.map((v, c) => sky[c] + (v - sky[c]) * (one === "ground" ? 1 : near) + n + (rnd() - 0.5) * noise);
  });
}
// quanto de cada coisa o clique pegou, de 0 a 1. `edge` pontos em volta da divisa não contam
function share(m, thing, edge = 2) {
  let sum = 0, n = 0;
  for (let y = edge; y < h - edge; y++) for (let x = edge; x < w - edge; x++) {
    if (what(x, y) !== thing) continue;
    let pure = true;
    for (let j = -edge; pure && j <= edge; j++) for (let i = -edge; i <= edge; i++) if (what(x + i, y + j) !== thing) { pure = false; break; }
    if (pure) { sum += m[y * w + x] / 255; n++; }
  }
  return sum / n;
}

test("varinha: um clique no céu pega o céu inteiro e deixa a árvore, mesmo com neblina e ruído", () => {
  for (const [haze, noise] of [[0, 0], [0, 24], [0.4, 12], [0.65, 8]]) {
    const m = Wand.pick(scene(haze, noise), w, h, 60, 30, { tol: 20 }), told = `neblina ${haze}, ruído ${noise}: `;
    assert.ok(share(m, "sky") > 0.97, told + "do céu, só " + share(m, "sky").toFixed(3));
    assert.ok(share(m, "tree") < 0.03, told + "da árvore, " + share(m, "tree").toFixed(3));
    assert.ok(share(m, "ground") < 0.01, told + "do chão, " + share(m, "ground").toFixed(3));
  }
});

test("varinha: o fio não separa o céu, e com o clique em qualquer lado o pedaço é o mesmo", () => {
  const img = scene(0, 12), a = Wand.pick(img, w, h, 60, 30, { tol: 20 }), b = Wand.pick(img, w, h, 430, 250, { tol: 20 });
  let apart = 0; for (let p = 0; p < a.length; p++) if (Math.abs(a[p] - b[p]) > 60) apart++;
  assert.ok(apart / a.length < 0.02, `${(100 * apart / a.length).toFixed(1)}% dos pontos diferem`);
  for (let x = 40; x < 120; x++) assert.ok(a[Math.round(60 + x / 40) * w + x] < 128, "o fio devia ficar de fora");
});

test("varinha: só o pedaço clicado, ou tudo o que se parece com ele", () => {
  // duas janelas do mesmo céu numa parede, e um céu de outra cor
  const img = paint(200, 120, (x, y) => (y > 20 && y < 100 && ((x > 20 && x < 80) || (x > 120 && x < 180)) ? [150, 180, 230] : [90, 60, 50])), at = (m, x, y) => m[y * 200 + x];
  const one = Wand.pick(img, 200, 120, 50, 60, { tol: 20, near: true }), all = Wand.pick(img, 200, 120, 50, 60, { tol: 20, near: false });
  assert.deepEqual([at(one, 50, 60), at(one, 150, 60), at(one, 100, 60), at(one, 5, 5)], [255, 0, 0, 0]);
  assert.deepEqual([at(all, 50, 60), at(all, 150, 60), at(all, 100, 60), at(all, 5, 5)], [255, 255, 0, 0]);
});

test("varinha: mais tolerância pega mais, e o clique sempre pega o que está debaixo dele", () => {
  const steps = paint(300, 80, x => [x * 0.8, 100, 255 - x * 0.8].map(v => Math.round(v / 24) * 24)), size = tol => Wand.pick(steps, 300, 80, 150, 40, { tol }).reduce((sum, v) => sum + v / 255, 0) / (300 * 80);
  const many = [1, 20, 50, 100].map(size);
  assert.ok(many.every((v, i) => !i || v >= many[i - 1]) && many[3] > many[0] + 0.3, many.join(" "));
  // nos cantos, na copa e no chão, com bastante ruído
  const img = scene(0.3, 40);
  for (const [x, y] of [[0, 0], [w - 1, h - 1], [240, 170], [12, 200], [100, 320]]) for (const tol of [20, 60]) {
    const m = Wand.pick(img, w, h, x, y, { tol }); let sum = 0, n = 0;
    for (let j = Math.max(0, y - 6); j <= Math.min(h - 1, y + 6); j++) for (let i = Math.max(0, x - 6); i <= Math.min(w - 1, x + 6); i++) { sum += m[j * w + i] / 255; n++; }
    assert.ok(sum / n > 0.7, `em volta de ${x},${y}, com ${tol}: ${(sum / n).toFixed(2)}`);
  }
});
