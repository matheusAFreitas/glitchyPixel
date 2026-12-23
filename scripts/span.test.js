// Testa o trecho marcado da curva sem abrir o app: node --test scripts/span.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const front = f => require(path.join(__dirname, "..", "frontend", f));
const Engine = global.Engine = front("engine.js"), Span = front("span.js");

const N = Engine.LUTN, WAYS = ["linear", "smooth", "step"], x = i => i / (N - 1);
/* Curvas como as que o app faz: de dois a oito pontos, com degraus bem juntos, e às
   vezes sem ponto nenhum nas pontas do eixo, onde a curva segue plana. */
function* cases(n) {
  const rnd = Engine.mulberry32(20261223), y = () => (rnd() < 0.5 ? Math.round(rnd()) : rnd()), four = v => +v.toFixed(4);
  for (let k = 0; k < n; k++) {
    const xs = Array.from({ length: Math.floor(rnd() * 7) }, () => 0.02 + rnd() * 0.96);
    if (rnd() < 0.3 && xs.length) xs.push(xs[0] + 0.002);
    if (rnd() < 0.8 || xs.length < 2) xs.push(0);
    if (rnd() < 0.8 || xs.length < 2) xs.push(1);
    const pts = xs.sort((a, b) => a - b).map(v => [v, y()]), wide = [0.02, 0.05, 0.2, 0.6][Math.floor(rnd() * 4)];
    let a = four(rnd() * (1 - wide)), b = four(a + wide);
    if (rnd() < 0.12) a = 0; else if (rnd() < 0.12) b = 1;
    yield { pts, span: [a, b], interp: WAYS[k % 3], rnd, y };
  }
}
const lut = (pts, interp) => Engine.buildLut(pts, interp);
// as diferenças entre duas curvas dentro ou fora do trecho; as beiradas em que uma passa para a outra não contam como dentro
function gap(a, b, [from, to], inside, by = () => 0) {
  let far = 0;
  for (let i = 0; i < N; i++) {
    const v = x(i), out = v < from || v > to, deep = (from <= 0 || v >= from + Span.EDGE + 1e-6) && (to >= 1 || v <= to - Span.EDGE - 1e-6);
    if (inside ? deep : out) far = Math.max(far, Math.abs(a[i] - b[i] - by(b[i])));
  }
  return far;
}
const order = pts => pts.every((p, i) => !i || p[0] > pts[i - 1][0]);

test("marcar um trecho não muda o desenho da curva", () => {
  for (const { pts, span, interp } of cases(3000)) {
    const old = lut(pts, interp), now = Span.cut(pts, span, interp), where = JSON.stringify([interp, span, pts]);
    assert.ok(order(now), where);
    assert.ok(gap(lut(now, interp), old, span, false) < 1e-3, `fora, ${gap(lut(now, interp), old, span, false)}: ${where}`);
    assert.ok(gap(lut(now, interp), old, span, true) < 4e-3, `dentro, ${gap(lut(now, interp), old, span, true)}: ${where}`);
    // marcar de novo o mesmo trecho não acumula pontos
    const again = Span.cut(now, span, interp);
    assert.equal(again.length, now.length, where);
    assert.ok(gap(lut(again, interp), lut(now, interp), [2, 3], false) < 1e-6, where);
  }
});

test("mexer no trecho não toca no resto da curva", () => {
  let moved = 0, all = 0;
  for (const { pts, span, interp, rnd, y } of cases(3000)) {
    const old = lut(pts, interp), base = Span.cut(pts, span, interp), d = rnd() * 1.6 - 0.8, where = JSON.stringify([interp, span, pts]);
    const piece = [[0, y()], ...(rnd() < 0.5 ? [[0.3 + rnd() * 0.4, y()]] : []), [1, y()]];
    const one = Span.cut(pts, span, interp), k = one.findIndex(p => Span.within(p, span)); one[k][1] = y();
    for (const [how, now] of Object.entries({ shift: Span.shift(base, span, d), flip: Span.flip(base, span), fill: Span.fill(base, span, piece), line: Span.fill(base, span, Span.line(span)), one: Span.settle(one, span) })) {
      assert.ok(order(now), how + where);
      assert.ok(gap(lut(now, interp), old, span, false) < 1e-3, `${how}, ${gap(lut(now, interp), old, span, false)}: ${where}`);
      all++; if (gap(lut(now, interp), old, span, true) > 0.02) moved++;
    }
    assert.ok(gap(lut(base, interp), old, span, false) < 1e-3, "a curva cortada mudou junto: " + where);
  }
  assert.ok(moved > all * 0.6, `só ${moved} de ${all} mudaram alguma coisa dentro do trecho`);
});
