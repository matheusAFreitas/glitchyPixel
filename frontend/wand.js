"use strict";
/* glitchyPixel: varinha. Um clique escolhe o pedaço inteiro da foto que está ali, como o céu
   atrás de uma árvore, e a máscara põe o glitch nele ou o protege.

   A foto é vista em quadradinhos de CELL pontos, e cada um é comparado com a cor que o próprio
   pedaço tem por perto, não com a do ponto clicado: um céu que clareia até o horizonte entra
   inteiro, e uma árvore na neblina, quase da cor dele, fica de fora. O pedaço cresce a cada
   volta, até parar. No fim, cada ponto é decidido sozinho, para a beirada seguir folha por
   folha. Funções puras, sem tocar na tela. */
const Wand = (() => {
  const CELL = 4, REACH = 10;                // REACH: até uns 2 × isto, em quadradinhos, vai o "por perto"
  const step = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

  // foto -> a cor média de cada quadradinho e quanto ela varia dentro dele
  const studied = new WeakMap();
  function study(img, w, h) {
    if (studied.has(img)) return studied.get(img);
    const mw = Math.ceil(w / CELL), mh = Math.ceil(h / CELL), n = mw * mh, color = new Float32Array(n * 3), rough = new Float32Array(n), many = new Uint8Array(n);
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      const q = ((y / CELL) | 0) * mw + ((x / CELL) | 0), c = q * 3, r = img[o], g = img[o + 1], b = img[o + 2];
      many[q]++; color[c] += r; color[c + 1] += g; color[c + 2] += b; rough[q] += r * r + g * g + b * b;
    }
    for (let q = 0, c = 0; q < n; q++, c += 3) {
      const k = 1 / many[q], r = color[c] *= k, g = color[c + 1] *= k, b = color[c + 2] *= k;
      rough[q] = Math.sqrt(Math.max(0, rough[q] * k - r * r - g * g - b * b));
    }
    const s = { mw, mh, n, color, rough };
    studied.set(img, s);
    return s;
  }

  /* `f` traz [r, g, b, 1] nos quadradinhos que contam e zeros nos outros (ou outro peso, com a
     cor já multiplicada por ele). Vira, em todos, a cor média dos que contam até uns 2 R dali.
     Onde não há nenhum, vale a de `none`, que é uma cor só ou outra lista como esta. */
  function around(f, mw, mh, R, none) {
    const was = new Float32Array(f.length), sum = new Float64Array(mw * 4), k = 1 / (2 * R + 1), next = none.length > 4 ? 4 : 0;
    // n grupos de `size` números, um atrás do outro a partir de `at`: cada grupo vira a média dele com os R de cada lado
    const slide = (at, n, size) => {
      const add = (i, by) => { if (i >= 0 && i < n) for (let c = 0, o = at + i * size; c < size; c++, o++) sum[c] += was[o] * by; };
      sum.fill(0);
      for (let i = 0; i < R; i++) add(i, k);
      for (let i = 0; i < n; i++) { add(i + R, k); add(i - R - 1, -k); for (let c = 0, o = at + i * size; c < size; c++, o++) f[o] = sum[c]; }
    };
    for (let i = 0; i < 2; i++) { was.set(f); for (let y = 0; y < mh; y++) slide(y * mw * 4, mw, 4); was.set(f); slide(0, mh, mw * 4); }
    for (let o = 0, z = 0; o < f.length; o += 4, z += next) {
      const d = f[o + 3];
      if (d > 1e-4) { f[o] /= d; f[o + 1] /= d; f[o + 2] /= d; } else { f[o] = none[z]; f[o + 1] = none[z + 1]; f[o + 2] = none[z + 2]; }
    }
    return f;
  }
  // os acesos e os vizinhos deles
  function wider(on, mw, mh) {
    const n = on.length, row = new Uint8Array(n), out = new Uint8Array(n);
    for (let y = 0, q = 0; y < mh; y++) for (let x = 0; x < mw; x++, q++) row[q] = on[q] | (x ? on[q - 1] : 0) | (x < mw - 1 ? on[q + 1] : 0);
    for (let q = 0; q < n; q++) out[q] = row[q] | (q >= mw ? row[q - mw] : 0) | (q < n - mw ? row[q + mw] : 0);
    return out;
  }
  // os acesos que estão emendados em `start`, numa lista. Eles vão se apagando
  function joined(on, mw, start) {
    const list = [start], go = q => { if (on[q]) { on[q] = 0; list.push(q); } };
    on[start] = 0;
    for (let i = 0; i < list.length; i++) { const q = list[i], x = q % mw; if (x) go(q - 1); if (x < mw - 1) go(q + 1); if (q >= mw) go(q - mw); if (q < on.length - mw) go(q + mw); }
    return list;
  }

  /* tol: 1 a 100. near: só o que está emendado no ponto clicado; sem ele, também o que se
     parece com isso no resto da foto. Devolve um byte por ponto: 255 = faz parte. */
  function pick(img, w, h, x, y, { tol = 20, near = true } = {}) {
    const { mw, mh, n, color, rough } = study(img, w, h);
    const cx = Math.max(0, Math.min(mw - 1, (x / CELL) | 0)), cy = Math.max(0, Math.min(mh - 1, (y / CELL) | 0)), start = cy * mw + cx;
    const nearby = r => { const list = []; for (let j = Math.max(0, cy - r); j <= Math.min(mh - 1, cy + r); j++) for (let i = Math.max(0, cx - r); i <= Math.min(mw - 1, cx + r); i++) list.push(j * mw + i); return list; };
    // a cor do clique, e a textura que há em volta dele: quem tem bem mais que ela é outra coisa, mesmo da mesma cor
    const at = nearby(1), ref = Float32Array.of(0, 1, 2).map(c => at.reduce((sum, q) => sum + color[q * 3 + c], 0) / at.length);
    const calm = nearby(3).map(q => rough[q]).sort((a, b) => a - b), usual = 1 + 1.6 * calm[calm.length >> 1];

    const back = new Float32Array(n * 4), least = 2 + 0.45 * tol;      // back: a cor do pedaço em volta de cada quadradinho
    for (let o = 0; o < n * 4; o += 4) back.set(ref, o);
    let mine, limit = least;
    for (let round = 0, was = 0; round < 24; round++) {
      const on = new Uint8Array(n), far = new Float32Array(n);
      for (let q = 0, o = 0, c = 0; q < n; q++, o += 4, c += 3) {
        const r = color[c] - back[o], g = color[c + 1] - back[o + 1], b = color[c + 2] - back[o + 2], t = 1.2 * Math.max(0, rough[q] - usual);
        far[q] = r * r + g * g + b * b + t * t; on[q] = far[q] < limit * limit ? 1 : 0;
      }
      on[start] = 1; mine = on;
      // um fio ou um galho fino, de até dois quadradinhos, não separa o pedaço
      if (near) { mine = new Uint8Array(n); for (const q of joined(wider(on, mw, mh), mw, start)) mine[q] = on[q]; }
      let count = 0, vary = 0; back.fill(0);
      for (let q = 0; q < n; q++) if (mine[q]) { const o = q * 4, c = q * 3; count++; vary += far[q]; back[o] = color[c]; back[o + 1] = color[c + 1]; back[o + 2] = color[c + 2]; back[o + 3] = 1; }
      around(back, mw, mh, REACH, ref);
      if (round > 1 && Math.abs(count - was) <= n * 0.0004) break;
      was = count; limit = least + Math.min(least, 1.5 * Math.sqrt(vary / count));      // um céu com nuvens varia mais que um limpo
    }
    // um buraco miúdo não fica de fora por inteiro: quem decide nele é cada ponto
    const out = mine.map(v => 1 - v);
    for (let q = 0; q < n; q++) if (out[q]) { const hole = joined(out, mw, q); if (hole.length <= 12) for (const p of hole) mine[p] = 1; }
    // a cor do que ficou de fora, em volta de cada quadradinho: quanto mais diferente do pedaço, mais ela conta
    const fore = new Float32Array(n * 4);
    for (let q = 0, o = 0, c = 0; q < n; q++, o += 4, c += 3) if (!mine[q]) {
      const k = Math.min(16, ((color[c] - back[o]) ** 2 + (color[c + 1] - back[o + 1]) ** 2 + (color[c + 2] - back[o + 2]) ** 2) / (least * least));
      fore[o] = k * color[c]; fore[o + 1] = k * color[c + 1]; fore[o + 2] = k * color[c + 2]; fore[o + 3] = k;
    }
    return points(img, w, h, wider(mine, mw, mh), mw, mh, back, around(fore, mw, mh, 3, back), limit);
  }

  /* Decide ponto a ponto nos quadradinhos de `area`. Entra quem tem a cor do pedaço. Quem está
     entre ela e a do que ficou de fora, como a beira de uma folha contra o céu, entra em parte. */
  function points(img, w, h, area, mw, mh, back, fore, limit) {
    const out = new Uint8ClampedArray(w * h), some = wider(area, mw, mh);
    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, Math.min(mh - 1, (y + 0.5) / CELL - 0.5)), j = fy | 0, v = fy - j, dy = j < mh - 1 ? mw : 0, up = y ? w * 4 : 0, down = y < h - 1 ? w * 4 : 0;
      for (let x = 0; x < w; x++) {
        if (!some[((y / CELL) | 0) * mw + ((x / CELL) | 0)]) continue;
        const fx = Math.max(0, Math.min(mw - 1, (x + 0.5) / CELL - 0.5)), i = fx | 0, u = fx - i, a = j * mw + i, b = a + (i < mw - 1 ? 1 : 0), c = a + dy, d = b + dy;
        const A = (1 - u) * (1 - v), B = u * (1 - v), C = (1 - u) * v, E = u * v, inside = Math.min(1, 1.5 * (area[a] * A + area[b] * B + area[c] * C + area[d] * E));
        if (!inside) continue;
        // o ponto na média com os vizinhos, para o ruído não mandar
        const o = (y * w + x) * 4, l = x ? 4 : 0, r = x < w - 1 ? 4 : 0;
        let dd = 0, ff = 0, df = 0;            // d: do pedaço até o ponto; f: do pedaço até o que ficou de fora
        for (let k = 0; k < 3; k++) {
          const own = back[a * 4 + k] * A + back[b * 4 + k] * B + back[c * 4 + k] * C + back[d * 4 + k] * E, other = fore[a * 4 + k] * A + fore[b * 4 + k] * B + fore[c * 4 + k] * C + fore[d * 4 + k] * E;
          const to = (4 * img[o + k] + img[o - l + k] + img[o + r + k] + img[o - up + k] + img[o + down + k]) / 8 - own;
          dd += to * to; ff += (other - own) ** 2; df += to * (other - own);
        }
        let one = 1 - step(limit, 1.5 * limit, Math.sqrt(dd));
        if (one < 1 && ff > 4 * limit * limit) one = Math.max(one, (1 - step(0.25, 1, df / ff)) * (1 - step(limit, 2 * limit, Math.sqrt(Math.max(0, dd - df * df / ff)))));
        out[y * w + x] = 255 * one * inside;
      }
    }
    return out;
  }

  return { pick };
})();

if (typeof module !== "undefined") module.exports = Wand;
