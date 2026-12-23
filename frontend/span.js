"use strict";
/* glitchyPixel: mexer só num trecho da curva. Um trecho é [de, até] no eixo de
   baixo, de 0 a 1. cut() põe pontos nas duas beiradas dele sem mudar o desenho, e
   daí em diante o que acontecer com os pontos de dentro não sai dali, em nenhum
   dos três traçados. São funções puras sobre listas de pontos, em ordem. O terceiro
   número de um ponto, a inclinação, só existe em volta de um trecho e só vale no
   traçado suave: sem ela, mexer num ponto entortaria a curva também do lado de
   fora (ver slopes() em engine.js). */
const Span = (() => {
  const EDGE = 0.004;                        // onde a curva passa do que ficou para o que mudou
  const tidy = v => +v.toFixed(4);
  const ends = ([a, b]) => [a > 0 ? tidy(a + EDGE) : 0, b < 1 ? tidy(b - EDGE) : 1];
  const within = (p, [a, b]) => (a <= 0 || p[0] > a) && (b >= 1 || p[0] < b);

  // a altura e a inclinação da curva em x, como buildLut() a desenha
  function read(p, m, interp, x) {
    const k = p.findLastIndex(q => q[0] <= x), a = p[k], b = p[k + 1];
    if (!a || !b || interp === "step") return [(a || b)[1], m && !b && a[0] === x ? m[k] : 0];
    const dx = (b[0] - a[0]) || 1e-6, t = (x - a[0]) / dx, t2 = t * t, t3 = t2 * t;
    if (interp !== "smooth") return [a[1] + (b[1] - a[1]) * t, 0];
    return [(2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * dx * m[k] + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * dx * m[k + 1],
      ((6 * t2 - 6 * t) * (a[1] - b[1])) / dx + (3 * t2 - 4 * t + 1) * m[k] + (3 * t2 - 2 * t) * m[k + 1]];
  }

  // um ponto encostado num degrau se inclina só para o outro lado; os outros não guardam inclinação
  function lean(pts, k) {
    const p = pts[k], [l, r] = [pts[k - 1], pts[k + 1]], [cl, cr] = [l, r].map(q => !!q && Math.abs(q[0] - p[0]) < 1.5 * EDGE);
    p.length = 2;
    if (cl !== cr) { const q = cl ? r : l; p[2] = q ? (q[1] - p[1]) / (q[0] - p[0]) : 0; }
  }

  function cut(pts, span, interp) {
    const p = pts.map(q => q.slice()).sort((q, r) => q[0] - r[0]), smooth = interp === "smooth", [a, b] = span, [lo, hi] = ends(span);
    if (smooth) {
      // antes do primeiro ponto e depois do último a curva é plana, e tem de continuar plana com um ponto a mais ali
      const f = p[0], l = p[p.length - 1], m = Engine.slopes(p);
      if (a < f[0]) { f[2] = m[0]; p.unshift([f[0] - Math.min(1e-6, f[0]), f[1], 0]); }
      if (b > l[0]) { l[2] = m[m.length - 1]; p.push([l[0] + Math.min(1e-6, 1 - l[0]), l[1], 0]); }
    }
    const m = smooth ? Engine.slopes(p) : null, at = x => [x, ...read(p, m, interp, x)];
    const left = p.filter(q => a > 0 && q[0] < a), mid = p.filter(q => q[0] > lo && q[0] < hi), right = p.filter(q => b < 1 && q[0] > b);
    if (smooth) for (const q of [left[left.length - 1], mid[0], mid[mid.length - 1], right[0]]) if (q) q[2] = m[p.indexOf(q)];
    const edge = [a > 0 ? at(a) : null, at(lo), at(hi), b < 1 ? at(b) : null], out = [...left, edge[0], edge[1], ...mid, edge[2], edge[3], ...right].filter(Boolean);
    if (!smooth) for (const q of edge) if (q) lean(out, out.indexOf(q));
    return out;
  }

  // o trecho inteiro para cima ou para baixo, e de cabeça para baixo, numa curva já cortada
  const shift = (pts, span, d) => pts.map(p => (within(p, span) ? [p[0], Engine.clamp01(p[1] + d), ...p.slice(2)] : p));
  const flip = (pts, span) => pts.map(p => (within(p, span) ? [p[0], 1 - p[1], ...p.slice(2).map(t => -t)] : p));
  // depois de mexer num ponto de dentro, as inclinações do trecho são refeitas
  function settle(pts, span) { pts.forEach((p, k) => { if (within(p, span)) lean(pts, k); }); return pts; }
  // troca o que há dentro. `piece` são pontos [onde, saída], com `onde` de 0 a 1 dentro do trecho
  function fill(pts, span, piece) {
    const [lo, hi] = ends(span), k = pts.findIndex(p => within(p, span)), out = pts.filter(p => !within(p, span)).map(p => p.slice());
    out.splice(k, 0, ...piece.map(([t, y]) => [tidy(lo + t * (hi - lo)), y]));
    return settle(out, span);
  }
  const line = span => { const [lo, hi] = ends(span); return [[0, lo], [1, hi]]; };      // o pedaço da reta que passa ali
  // sem trecho marcado: a inclinação guardada num ponto deixa de valer quando ele ou um vizinho muda
  function ease(pts, i) { for (const k of [i - 1, i, i + 1]) if (pts[k] && pts[k].length > 2) lean(pts, k); return pts; }

  /* O pedaço do eixo que mais tem os pontos marcados e menos tem os outros. `some` e
     `all` contam, em cada valor do eixo, os marcados e todos; null se são poucos demais. */
  function match(some, all) {
    const n = some.length, M = [0], T = [0];
    for (let i = 0; i < n; i++) { M.push(M[i] + some[i]); T.push(T[i] + all[i]); }
    if (M[n] < 20) return null;
    let best = 0, a = 0, b = n;
    for (let i = 0; i < n; i++) for (let j = i + 1; j <= n; j++) {
      const score = (M[j] - M[i]) / (M[n] + T[j] - T[i]);
      if (score > best) { best = score; a = i; b = j; }
    }
    const few = (M[b] - M[a]) * 0.01, [from, to] = [M[a], M[b]];
    while (M[a + 1] - from < few) a++;                       // sem esticar por onde quase não há nada
    while (to - M[b - 1] < few) b--;
    return [a / (n - 1), (b - 1) / (n - 1)];
  }

  return { EDGE, within, cut, shift, flip, fill, line, settle, ease, match };
})();

if (typeof module !== "undefined") module.exports = Span;
