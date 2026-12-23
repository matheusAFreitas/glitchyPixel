// Testa o que o pixel sorting deixa parado, as cores poupadas e a área protegida, sem abrir o app: node --test scripts/sort.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js");
global.Mask = front("mask.js");
global.Contour = front("contour.js");
global.Develop = front("develop.js");
const Layers = front("layers.js"), rng = Engine.mulberry32;

const W = 120, H = 160, [CX, CY, R] = [60, 70, 30], DIRS = ["down", "up", "right", "left"];
const sorted = (img, more, s = 1, stop = null, w = W, h = H) => {
  const P = { ...Engine.BASE, src: "chan", sortOn: true, sortLo: 5, sortHi: 95, sortMax: 60, ...more };
  return Engine.run(img, w, h, s, P, Engine.lutsFor(P).u, { stop });
};
const same = (a, b, msg) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), msg);
const dot = (d, x, y, w = W) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
const isRed = ([r, g, b]) => r > 100 && r - Math.max(g, b) > 70;
const each = (f, w = W, h = H) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f(x, y, Math.hypot(x - CX * w / W, y - CY * h / H) * W / w); };

// um disco vermelho num fundo azul e verde de brilhos parecidos, com um pouco de ruído
function scene(w = W, h = H) {
  const d = new Uint8ClampedArray(w * h * 4), next = rng(7), noise = Float64Array.from({ length: W * H }, () => next() * 24);
  each((x, y, r) => {
    const o = (y * w + x) * 4, n = noise[((y * H / h) | 0) * W + ((x * W / w) | 0)], sky = 60 + (y * H / h) * 0.6;
    const c = r < R ? [200 + n, 30, 34] : [20 + n, sky + n, 150 - (x * W / w) * 0.5 + n]; for (let k = 0; k < 3; k++) d[o + k] = c[k]; d[o + 3] = 255;
  }, w, h);
  return d;
}

/* O mesmo efeito, escrito do jeito mais direto possível, para conferir o do app.
   still(x, y) diz que pontos não podem se mexer. */
function plain(img, { sortDir, sortLo, sortHi, sortMax }, still) {
  const d = img.slice(), vertical = sortDir === "down" || sortDir === "up", back = sortDir === "up" || sortDir === "left", [lines, len] = vertical ? [W, H] : [H, W];
  const Y = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  for (let i = 0; i < lines; i++) {
    const at = j => (vertical ? [i, j] : [j, i]);
    let run = [], from = 0;
    const flush = () => {
      const order = run.map((c, k) => ({ c, k, y: (Y(c) * 4) | 0 })).sort((a, b) => a.y - b.y || a.k - b.k); if (back) order.reverse();
      order.forEach(({ c }, k) => { const [x, y] = at(from + k); d.set(c, (y * W + x) * 4); }); run = [];
    };
    for (let j = 0; j < len; j++) {
      const [x, y] = at(j), c = dot(img, x, y), ok = Y(c) >= sortLo * 2.55 && Y(c) <= sortHi * 2.55 && !still(x, y);
      if (run.length && (!ok || run.length === sortMax)) flush();
      if (ok) { if (!run.length) from = j; run.push(c); }
    }
    flush();
  }
  return d;
}

test("sem cor poupada nem máscara, o resultado é o de sempre", () => {
  const img = scene();
  for (const sortDir of DIRS) for (const [sortLo, sortHi, sortMax] of [[5, 95, 60], [20, 40, 300], [0, 100, 7]]) {
    const P = { sortDir, sortLo, sortHi, sortMax };
    same(sorted(img, P), plain(img, P, () => false), JSON.stringify(P));
    same(sorted(img, { ...P, sortSkip: undefined }), sorted(img, P), "uma edição antiga, sem sortSkip, mudou");
  }
});

test("a cor poupada fica inteira e não vai parar em outro lugar", () => {
  const img = scene();
  for (const sortDir of DIRS) {
    const before = sorted(img, { sortDir }), out = sorted(img, { sortDir, sortSkip: "r" });
    let hurt = 0, was = 0, moved = 0;
    each((x, y, r) => {
      const c = dot(out, x, y);
      if (r < R) { assert.deepEqual(c, dot(img, x, y), `${sortDir}: o disco mudou em ${x},${y}`); if (String(dot(before, x, y)) !== String(c)) hurt++; }
      else { assert.ok(!isRed(c), `${sortDir}: vermelho fora do disco em ${x},${y}`); if (isRed(dot(before, x, y))) was++; if (String(c) !== String(dot(img, x, y))) moved++; }
    });
    assert.ok(hurt > 800 && was > 300, "o teste não prova nada: antes o disco já ficava inteiro");
    assert.ok(moved > 9000, `${sortDir}: o fundo parou de ser ordenado (${moved})`);
  }
});

test("um ponto solto da cor poupada não corta os trechos", () => {
  const img = scene(), next = rng(3); let n = 0;
  each((x, y, r) => { if (r > R + 6 && next() < 0.01) { img.set([190, 40, 40], (y * W + x) * 4); n++; } });
  const free = sorted(img, {}), out = sorted(img, { sortSkip: "r" }); let differ = 0, far = 0;
  each((x, y, r) => { if (Math.abs(x - CX) > R + 8) { far++; if (String(dot(free, x, y)) !== String(dot(out, x, y))) differ++; } });
  assert.ok(n > 100 && far > 6000); assert.equal(differ, 0, `${differ} de ${far} pontos longe do disco mudaram`);
});

test("numa foto maior, as cores poupadas são as mesmas da tela", () => {
  const k = 3, big = scene(W * k, H * k), out = sorted(big, { sortSkip: "r" }, k, null, W * k, H * k); let kept = 0, leaked = 0;
  each((x, y, r) => { const c = dot(out, x, y, W * k); if (r < R - 0.5) { if (String(c) === String(dot(big, x, y, W * k))) kept++; else assert.fail(`o disco mudou em ${x},${y}`); } else if (r > R + 1 && isRed(c)) leaked++; }, W * k, H * k);
  assert.ok(kept > 20000); assert.equal(leaked, 0);
});

test("cada cor cai na sua família", () => {
  const T = { r: [[255, 0, 0], [173, 62, 70], [120, 60, 40]], y: [[255, 220, 0], [140, 130, 60]], g: [[40, 200, 60], [60, 90, 50]], c: [[0, 200, 210]], b: [[40, 60, 220], [30, 40, 90]], m: [[240, 40, 220], [150, 60, 160]],
    n: [[255, 255, 255], [128, 128, 128], [0, 0, 0], [20, 12, 10], [214, 206, 190], [255, 240, 222]] };
  assert.deepEqual(Object.keys(T).join(""), Engine.HUES);
  for (const [hue, list] of Object.entries(T)) for (const c of list) assert.equal(Engine.HUES[Engine.hueOf(...c)], hue, c.join());
});

test("clicar numa cor poupa, clicar de novo devolve, e uma sempre sobra", () => {
  const { HUES, spare } = Engine;
  assert.equal(spare("", "r"), "r"); assert.equal(spare("r", "b"), "rb"); assert.equal(spare("b", "r"), "rb"); assert.equal(spare("rb", "r"), "b");
  let skip = ""; for (const hue of HUES) skip = spare(skip, hue);
  assert.equal(skip, HUES.slice(0, -1), "deu para apagar todas, e o efeito ficaria sem ter em que mexer");
});

/* ---------- a área protegida segura o efeito ---------- */
const cover = (() => { const m = new Uint8ClampedArray(W * H).fill(255); each((x, y, r) => { m[y * W + x] = Math.max(0, Math.min(255, (r - R - 1) * 80)); }); return m; })();
const layer = more => ({ id: 1, ...Layers.NEW, fx: { ...Engine.BASE, src: "chan", sortOn: true, sortLo: 5, sortHi: 95, sortMax: 60 }, ...more });
const whole = (list, m = cover) => Layers.full(scene(), W, H, 1, list, { 1: () => m });
const reds = d => { let n = 0; each((x, y, r) => { if (r > R + 1 && isRed(dot(d, x, y))) n++; }); return n; };

test("o que a máscara protege não aparece fora dela", () => {
  const img = scene(), held = whole([layer()]), loose = whole([layer({ hold: false })]);
  assert.ok(reds(loose) > 300, "o teste não prova nada: sem segurar, nada vazava"); assert.equal(reds(held), 0);
  each((x, y, r) => { if (r < R) assert.deepEqual(dot(held, x, y), dot(img, x, y)); });
  // é a conta mais direta, com os pontos protegidos parados e a borda macia misturada
  const P = { sortDir: "down", sortLo: 5, sortHi: 95, sortMax: 60 };
  same(held, Mask.blend(new Uint8ClampedArray(W * H * 4), img, plain(img, P, (x, y) => cover[y * W + x] < 230), cover));
  same(loose, Mask.blend(new Uint8ClampedArray(W * H * 4), img, plain(img, P, () => false), cover), "sem segurar, tem de sair como nas versões anteriores");
});

test("segurar vale igual na tela, na exportação e com a cor da camada na área protegida", () => {
  for (const more of [{}, { keep: "color" }, { hold: false }, { opacity: 60, mode: "screen" }]) {
    const R1 = Layers.renderer(), list = [layer({ ...more, fx: { ...layer().fx, moshOn: true, contrast: 20 } })]; R1.open({ w: W, h: H, data: scene() });
    const draw = (v, data) => R1.frame({ dev: null, layers: list, masks: { 1: { v, data } }, sel: 1, thumb: 0 }).image;
    same(draw(1, cover), whole(list), JSON.stringify(more));
    const wide = cover.map((v, p) => (p % W < 40 ? 0 : v)); same(draw(2, wide), whole(list, wide), "a máscara mudou e o efeito não foi refeito: " + JSON.stringify(more));
  }
});
