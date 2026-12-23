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
// quantos pontos há em cada um dos 256 valores do eixo
const count = values => { const n = new Uint32Array(256); for (const v of values) n[Math.round(v * 255)]++; return n; };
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

test("em outro canal, o trecho vai para onde estão as mesmas cores", () => {
  const rnd = Engine.mulberry32(9), blue = Array.from({ length: 20000 }, () => rnd()), marked = v => v >= 0.6 && v <= 0.8;
  const carry = red => { const all = blue.map(red), got = Span.match(count(all.filter((_, i) => marked(blue[i]))), count(all)); return got && got.map(v => +v.toFixed(2)); };
  const close = (got, want, how) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 0.02), `${how}: ${got}`);
  close(carry(v => v), [0.6, 0.8], "numa foto cinza é o mesmo lugar");
  close(carry(v => v * 0.5), [0.3, 0.4], "com metade do vermelho");
  // metade dos pontos marcados é céu, com pouco vermelho e nada mais ali; a outra metade se mistura com o resto da foto
  const [a, b] = carry((v, i) => (marked(v) && i % 2 ? 0.1 + 0.1 * rnd() : 0.3 + 0.7 * rnd()));
  assert.ok(a >= 0.08 && b <= 0.22, `pegou o que não é do trecho: ${a} a ${b}`);
  assert.equal(Span.match(count([0.5, 0.6]), count(blue)), null, "poucos pontos não dizem nada");
});
