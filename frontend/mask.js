"use strict";
/* glitchyPixel: máscara. Diz onde o glitch entra e onde a foto fica protegida.
   Um byte por ponto da pré-visualização: 255 = glitch, 0 = protegido.
   Funções puras, sem tocar na tela. */
const Mask = (() => {
  const step = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

  // sem máscara, o glitch entra na foto toda. Quem o põe num lugar (255) quer que ele fique só ali; quem protege (0), que só ali ele não entre
  const start = (from, n, value) => (from ? from.slice() : new Uint8ClampedArray(n).fill(255 - value));

  /* Um traço do pincel. `cover` guarda o quanto ele já cobriu cada ponto, para
     passar duas vezes no mesmo lugar não endurecer a borda macia.
     brush: { value: 0 ou 255, size: diâmetro em px, soft: 0 a 100,
              tol: 0 a 100, ou null para pintar por cima das bordas }
     Um pincel de 1 px pinta por inteiro o ponto que está debaixo dele, e só ele. */
  function stroke(from, img, w, h, brush) {
    const out = start(from, w * h, brush.value), base = out.slice(), cover = new Float32Array(w * h);
    // de dentro para fora, o pincel cobre tudo até `core` e nada a partir de `edge`: a borda tem pelo menos 1 px, metade para cada lado do tamanho
    const R = brush.size / 2, soft = R * brush.soft / 100, more = Math.max(0, (1 - soft) / 2), core = Math.max(0, R - soft - more), edge = R + more, fine = brush.size < 3 ? 0 : 1;
    const near = brush.tol === null ? 0 : 6 + brush.tol * 1.2, far = near * 1.6;
    let last = null;

    // cor debaixo do centro do pincel, na média de 3 × 3 para o ruído não mandar. Num pincel fino, só a do ponto: a média teria a cor de fora
    function colorAt(cx, cy) {
      const x = Math.min(w - 1, Math.max(0, Math.floor(cx))), y = Math.min(h - 1, Math.max(0, Math.floor(cy)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = Math.max(0, y - fine); j <= Math.min(h - 1, y + fine); j++)
        for (let i = Math.max(0, x - fine); i <= Math.min(w - 1, x + fine); i++) {
          const o = (j * w + i) * 4; r += img[o]; g += img[o + 1]; b += img[o + 2]; n++;
        }
      return [r / n, g / n, b / n];
    }
    function dab(cx, cy) {
      if (brush.size < 2) { cx = Math.floor(cx) + 0.5; cy = Math.floor(cy) + 0.5; }
      const inside = cx >= 0 && cy >= 0 && cx < w && cy < h;
      const ref = brush.tol !== null && inside ? colorAt(cx, cy) : null;
      if (brush.tol !== null && !ref) return;    // fora da foto não há cor para seguir
      const x0 = Math.max(0, Math.floor(cx - edge)), x1 = Math.min(w - 1, Math.ceil(cx + edge));
      const y0 = Math.max(0, Math.floor(cy - edge)), y1 = Math.min(h - 1, Math.ceil(cy + edge));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d >= edge) continue;
        const p = y * w + x; let c = 1 - step(core, edge, d);
        if (c <= cover[p]) continue;
        if (ref) {
          const o = p * 4;
          c *= 1 - step(near, far, Math.hypot(img[o] - ref[0], img[o + 1] - ref[1], img[o + 2] - ref[2]));
          if (c <= cover[p]) continue;
        }
        cover[p] = c; out[p] = base[p] + (brush.value - base[p]) * c;
      }
    }
    return {
      mask: out,
      to(x, y) {
        if (!last) { last = [x, y]; dab(x, y); return; }
        const gap = Math.max(1, R / 5), dx = x - last[0], dy = y - last[1], len = Math.hypot(dx, dy), n = Math.floor(len / gap);
        for (let k = 0; k < n; k++) { last[0] += (dx / len) * gap; last[1] += (dy / len) * gap; dab(last[0], last[1]); }
        if (brush.size < 2) dab(x, y);         // o ponto debaixo do mouse nunca espera o próximo movimento
      }
    };
  }

  const invert = m => m.map(v => 255 - v);
  // põe glitch (255) num pedaço escolhido pela varinha, ou o protege (0)
  function add(from, piece, value) {
    const out = start(from, piece.length, value);
    for (let p = 0; p < out.length; p++) out[p] = value ? Math.max(out[p], piece[p]) : Math.min(out[p], 255 - piece[p]);
    return out;
  }

  /* Leva a máscara para a resolução da exportação. Só esticar deixaria um halo
     em volta de postes e fios: cada ponto da foto grande puxa mais para o
     vizinho da pré-visualização (`small`) que tem cor parecida com a dele. */
  function upscale(m, small, mw, mh, big, w, h) {
    const out = new Uint8ClampedArray(w * h), kx = mw / w, ky = mh / h;
    const near = new Float32Array(1024);         // peso pela distância de cor ao quadrado, / 64
    for (let i = 0; i < 1024; i++) near[i] = Math.exp(-(i * 64) / (2 * 18 * 18)) + 1e-4;
    const like = (o, q) => {
      const r = big[o] - small[q], g = big[o + 1] - small[q + 1], b = big[o + 2] - small[q + 2];
      return near[Math.min(1023, (r * r + g * g + b * b) >> 6)];
    };
    for (let y = 0; y < h; y++) {
      const fy = Math.min(mh - 1, Math.max(0, (y + 0.5) * ky - 0.5)), ya = Math.floor(fy), yb = Math.min(mh - 1, ya + 1), v = fy - ya;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(mw - 1, Math.max(0, (x + 0.5) * kx - 0.5)), xa = Math.floor(fx), xb = Math.min(mw - 1, xa + 1), u = fx - xa;
        const a = ya * mw + xa, b = ya * mw + xb, c = yb * mw + xa, d = yb * mw + xb, p = y * w + x;
        const ma = m[a], mb = m[b], mc = m[c], md = m[d];
        if (ma === mb && ma === mc && ma === md) { out[p] = ma; continue; }
        const o = p * 4;
        const wa = (1 - u) * (1 - v) * like(o, a * 4), wb = u * (1 - v) * like(o, b * 4);
        const wc = (1 - u) * v * like(o, c * 4), wd = u * v * like(o, d * 4);
        out[p] = (ma * wa + mb * wb + mc * wc + md * wd) / (wa + wb + wc + wd);
      }
    }
    return out;
  }

  // junta a parte protegida (`keep`) com o glitch; `out` pode ser um dos dois
  function blend(out, keep, glitch, m) {
    for (let p = 0, o = 0; p < m.length; p++, o += 4) {
      const a = m[p], k = 255 - a;
      out[o] = (keep[o] * k + glitch[o] * a) / 255;
      out[o + 1] = (keep[o + 1] * k + glitch[o + 1] * a) / 255;
      out[o + 2] = (keep[o + 2] * k + glitch[o + 2] * a) / 255;
      out[o + 3] = 255;
    }
    return out;
  }

  return { stroke, invert, add, upscale, blend };
})();

if (typeof module !== "undefined") module.exports = Mask;
