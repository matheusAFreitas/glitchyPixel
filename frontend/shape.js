"use strict";
/* glitchyPixel: as formas da máscara. Linha, retângulo, elipse ou pontos ligados, com o
   traço da grossura que a pessoa quiser e, se ela pedir, preenchidos; e o balde, que enche
   o que um contorno fecha. Funções puras, sem tocar na tela.
   Uma forma: { kind: "line", "rect", "oval" ou "poly", pts: [[x, y], ...], closed,
     shapeSize: a grossura em px, shapeSoft: 0 a 100, shapeFill }. No retângulo e na elipse,
   pts são dois cantos opostos; `closed` só conta nos pontos ligados. */
const Shape = (() => {
  const step = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };
  const boxed = s => s.kind === "rect" || s.kind === "oval";
  const shut = s => boxed(s) || (s.kind === "poly" && s.closed);

  // os pontos por onde o traço passa
  function path(s) {
    if (!boxed(s)) return s.pts;
    const [[ax, ay], [bx, by]] = s.pts;
    if (s.kind === "rect") return [[ax, ay], [bx, ay], [bx, by], [ax, by]];
    const N = 128, cx = (ax + bx) / 2, cy = (ay + by) / 2, rx = Math.abs(bx - ax) / 2, ry = Math.abs(by - ay) / 2;
    return Array.from({ length: N }, (_, i) => { const t = i / N * 2 * Math.PI; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
  }
  // os pontos que a pessoa agarra
  const corners = s => (boxed(s) ? path({ kind: "rect", pts: s.pts }) : s.pts);
  function middle(s) {
    const c = corners(s), xs = c.map(p => p[0]), ys = c.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { at: [(x0 + x1) / 2, (y0 + y1) / 2], size: Math.max(x1 - x0, y1 - y0) };
  }

  /* Quanto a forma cobre de cada ponto, de 0 a 255. Como no pincel, o traço cobre tudo até
     `core` e nada a partir de `edge`, com pelo menos 1 px de borda. */
  function draw(s, w, h) {
    const out = new Uint8ClampedArray(w * h), pts = path(s), n = pts.length;
    const R = s.shapeSize / 2, soft = R * s.shapeSoft / 100, more = Math.max(0, (1 - soft) / 2), core = Math.max(0, R - soft - more), edge = R + more;
    const put = (p, d) => { if (d < edge) { const v = 255 * (1 - step(core, edge, d)); if (v > out[p]) out[p] = v; } };
    if (s.shapeFill && s.kind !== "line" && n > 2) fill(out, pts, w, h);
    if (s.kind === "rect") {                 // cantos vivos, e não redondos
      const [[ax, ay], [bx, by]] = s.pts, cx = (ax + bx) / 2, cy = (ay + by) / 2, hw = Math.abs(bx - ax) / 2, hh = Math.abs(by - ay) / 2;
      for (let y = Math.max(0, Math.floor(cy - hh - edge)), y1 = Math.min(h - 1, Math.ceil(cy + hh + edge)); y <= y1; y++)
        for (let x = Math.max(0, Math.floor(cx - hw - edge)), x1 = Math.min(w - 1, Math.ceil(cx + hw + edge)); x <= x1; x++)
          put(y * w + x, Math.abs(Math.max(Math.abs(x + 0.5 - cx) - hw, Math.abs(y + 0.5 - cy) - hh)));
      return out;
    }
    for (let i = 0; i < (shut(s) ? n : n - 1); i++) segment(pts[i], pts[(i + 1) % n]);
    return out;

    function segment([ax, ay], [bx, by]) {
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - edge)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + edge)); y <= y1; y++) {
        const cy = y + 0.5;
        // só o pedaço da linha que chega perto desta fileira: uma diagonal comprida não percorre a foto toda
        let t0 = 0, t1 = 1;
        if (Math.abs(dy) > 1e-6) { const a = (cy - edge - ay) / dy, b = (cy + edge - ay) / dy; t0 = Math.min(1, Math.max(0, Math.min(a, b))); t1 = Math.max(0, Math.min(1, Math.max(a, b))); }
        const xa = ax + dx * t0, xb = ax + dx * t1;
        for (let x = Math.max(0, Math.floor(Math.min(xa, xb) - edge - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(xa, xb) + edge + 1)); x <= x1; x++) {
          const px = x + 0.5 - ax, py = cy - ay, t = len2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
          put(y * w + x, Math.hypot(px - dx * t, py - dy * t));
        }
      }
    }
  }
  // o lado de dentro. Onde o contorno passa por cima dele mesmo, como numa estrela, também é dentro
  function fill(out, pts, w, h) {
    for (let y = 0; y < h; y++) {
      const cy = y + 0.5, hits = [];
      pts.forEach(([ax, ay], i) => {
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= cy) !== (by <= cy)) hits.push([ax + (bx - ax) * (cy - ay) / (by - ay), by > ay ? 1 : -1]);
      });
      hits.sort((a, b) => a[0] - b[0]);
      for (let i = 0, turns = 0; i < hits.length - 1; i++) {
        turns += hits[i][1];
        if (turns) out.fill(255, y * w + Math.min(w, Math.max(0, Math.ceil(hits[i][0] - 0.5))), y * w + Math.min(w, Math.max(0, Math.ceil(hits[i + 1][0] - 0.5))));
      }
    }
  }

  // com Shift: a linha anda de 45 em 45 graus, e o retângulo e a elipse ficam com os lados iguais
  function snap(kind, [ax, ay], [x, y]) {
    const dx = x - ax, dy = y - ay;
    if (kind === "rect" || kind === "oval") { const d = Math.max(Math.abs(dx), Math.abs(dy)); return [ax + (dx < 0 ? -d : d), ay + (dy < 0 ? -d : d)]; }
    const turn = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, d = dx * Math.cos(turn) + dy * Math.sin(turn);
    return [ax + d * Math.cos(turn), ay + d * Math.sin(turn)];
  }

  // o que está a até r px do ponto: o número de um canto, "all" para a forma inteira (o meio ou o contorno) ou null
  function grab(s, x, y, r) {
    let best = null, near = r;
    corners(s).forEach(([cx, cy], i) => { const d = Math.hypot(cx - x, cy - y); if (d <= near) { near = d; best = i; } });
    if (best !== null) return best;
    const m = middle(s), pts = path(s);
    if (m.size > 4 * r && Math.hypot(m.at[0] - x, m.at[1] - y) <= r) return "all";
    for (let i = 0; i < (shut(s) ? pts.length : pts.length - 1); i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= r * 0.75) return "all";
    }
    return null;
  }
  // a forma `s` depois de arrastar o que grab() achou por dx, dy
  function drag(s, held, dx, dy, even) {
    if (held === "all") return { ...s, pts: s.pts.map(([x, y]) => [x + dx, y + dy]) };
    const all = corners(s), to = [all[held][0] + dx, all[held][1] + dy];
    if (boxed(s)) { const still = all[(held + 2) % 4]; return { ...s, pts: [still, even ? snap(s.kind, still, to) : to] }; }
    const beside = s.pts[held ? held - 1 : 1];
    return { ...s, pts: s.pts.map((p, i) => (i !== held ? p : even && beside ? snap(s.kind, beside, to) : to)) };
  }

  /* O balde: enche até o contorno o pedaço da máscara `m` onde o clique caiu, com glitch
     (255) ou proteção (0). Devolve null se ali já está assim. Da borda macia do contorno ele
     pega a subida, para não sobrar um risco entre os dois. */
  function pour(m, w, h, x, y, value) {
    const x0 = Math.floor(x), y0 = Math.floor(y), WALL = 64, at = value ? p => m[p] : p => 255 - m[p];
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h || at(y0 * w + x0) >= WALL) return null;
    const out = m.slice(), seen = new Uint8Array(w * h), todo = [y0 * w + x0]; seen[todo[0]] = 1;
    while (todo.length) {
      const p = todo.pop(), now = at(p), px = p % w; out[p] = value;
      const go = q => { if (seen[q]) return; const v = at(q); if (v < WALL ? now < WALL : v >= now) { seen[q] = 1; todo.push(q); } };
      if (px) go(p - 1); if (px < w - 1) go(p + 1); if (p >= w) go(p - w); if (p < w * (h - 1)) go(p + w);
    }
    return out;
  }

  return { path, corners, middle, shut, draw, snap, grab, drag, pour };
})();

if (typeof module !== "undefined") module.exports = Shape;
