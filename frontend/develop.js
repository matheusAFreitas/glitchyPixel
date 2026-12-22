"use strict";
/* glitchyPixel: revelação do RAW, antes do glitch.
   Recebe os canais da câmera em 16 bits lineares, já com o balanço de branco
   dela, e devolve RGBA de 8 bits em sRGB. Funções puras: rodam na tela, para a
   pré-visualização, e em raw/worker.js, para a exportação.

   Ordem: altas luzes estouradas > balanço de branco > cor da câmera para sRGB >
   exposição > altas luzes e sombras > contraste e curva de saída > ruído.

   O que depende da vizinhança (altas luzes, sombras e ruído) vira um par de
   coeficientes por ponto, calculado sempre na pré-visualização e interpolado na
   exportação. Assim o arquivo final sai igual ao que aparece na tela. */
const Develop = (() => {
  const NEUTRAL = { ev: 0, temp: 0, tint: 0, devContrast: 0, highlights: 0, shadows: 0, nrLuma: 0, nrColor: 25 };
  const MID = 0.18, LOOK = 1.25;            // LOOK: contraste de partida, perto do JPEG da câmera
  const TN = 8192, TMAX = 64;               // tabelas indexadas pela raiz do valor linear, de 0 a TMAX
  const TK = (TN - 1) / Math.sqrt(TMAX);
  const step = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

  function table(fn) {
    const t = new Float32Array(TN + 1);
    for (let i = 0; i <= TN; i++) t[i] = fn((i / TK) * (i / TK));
    return t;
  }
  function read(t, v) {
    const f = Math.sqrt(v) * TK;
    if (!(f < TN - 1)) return t[TN - 1];
    const i = f | 0; return t[i] + (t[i + 1] - t[i]) * (f - i);
  }
  const LOG = table(v => Math.log2(Math.max(v, 1e-5) / MID));

  // valor linear -> 0 a 255 na tela: contraste em torno do cinza médio, topo suave e gama sRGB
  function toneTable(contrast) {
    const p = LOOK * Math.pow(2, (contrast / 100) * 0.8), knee = 0.5;
    return table(v => {
      let x = MID * Math.pow(v / MID, p);
      if (x > knee) x = knee + (1 - knee) * (1 - Math.exp(-(x - knee) / (1 - knee)));
      return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    });
  }

  /* cor de um pixel: lê src[i..i+2] e grava sRGB linear, já exposto, em o[0..2] */
  function colorFn(meta, D) {
    const low = Math.min(...meta.clip), k = 1 / (65535 * low), m = meta.matrix;
    const lr = meta.clip[0] / low, lg = meta.clip[1] / low, lb = meta.clip[2] / low;
    const gain = Math.pow(2, D.ev + meta.base), t = D.temp / 100, n = D.tint / 100;
    let wr = Math.pow(2, 0.8 * t + 0.25 * n), wg = Math.pow(2, -0.5 * n), wb = Math.pow(2, -0.8 * t + 0.25 * n);
    const y = 0.2126 * wr + 0.7152 * wg + 0.0722 * wb;   // mudar a cor não muda o brilho
    wr /= y; wg /= y; wb /= y;
    return (src, i, o) => {
      let r = src[i] * k, g = src[i + 1] * k, b = src[i + 2] * k;
      let cr = wr, cg = wg, cb = wb;
      const tg = step(0.88, 0.99, g / lg);
      if (tg > 0) {
        // o verde estoura primeiro: estima pelos outros dois; se mais um estourou, vira branco
        const est = (r + b) / 2; if (est > g) g += (est - g) * tg;
        const q = tg * Math.max(step(0.88, 0.99, r / lr), step(0.88, 0.99, b / lb));
        if (q > 0) {
          const top = Math.max(r, g, b);
          r += (top - r) * q; g += (top - g) * q; b += (top - b) * q;
          cr += (1 - cr) * q; cg += (1 - cg) * q; cb += (1 - cb) * q;
        }
      }
      r *= cr * gain; g *= cg * gain; b *= cb * gain;
      const R = m[0] * r + m[1] * g + m[2] * b, G = m[3] * r + m[4] * g + m[5] * b, B = m[6] * r + m[7] * g + m[8] * b;
      o[0] = R > 0 ? R : 0; o[1] = G > 0 ? G : 0; o[2] = B > 0 ? B : 0;
    };
  }

  /* ---------- filtro guiado: saída = a * entrada + b, preservando bordas ---------- */
  // média numa janela de 2r+1; roda a cada ajuste, por isso o miolo fica sem testes nem divisões
  const boxTmp = new Map();
  function box(src, w, h, r) {
    let tmp = boxTmp.get(w * h);
    if (!tmp) { boxTmp.clear(); boxTmp.set(w * h, tmp = new Float32Array(w * h)); }
    const out = new Float32Array(w * h), k = 1 / (2 * r + 1), a = Math.min(r + 1, w), b = Math.max(a, w - r);
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0, n = 0;
      for (let x = 0; x < Math.min(r, w); x++) { s += src[o + x]; n++; }
      for (let x = 0; x < a; x++) { if (x + r < w) { s += src[o + x + r]; n++; } tmp[o + x] = s / n; }
      for (let x = a; x < b; x++) { s += src[o + x + r] - src[o + x - r - 1]; tmp[o + x] = s * k; }
      for (let x = b; x < w; x++) { s -= src[o + x - r - 1]; tmp[o + x] = s / (w - x + r); }
    }
    const sum = new Float32Array(w); let n = 0;
    for (let y = -r; y < h; y++) {
      const p = (y + r) * w, q = (y - r - 1) * w, add = y + r < h, sub = y - r - 1 >= 0, o = y * w;
      if (add) n++; if (sub) n--;
      if (add && sub) for (let x = 0; x < w; x++) sum[x] += tmp[p + x] - tmp[q + x];
      else if (add) for (let x = 0; x < w; x++) sum[x] += tmp[p + x];
      else if (sub) for (let x = 0; x < w; x++) sum[x] -= tmp[q + x];
      if (y >= 0) { const i = 1 / n; for (let x = 0; x < w; x++) out[o + x] = sum[x] * i; }
    }
    return out;
  }
  function guided(I, w, h, r, eps) {
    const sq = new Float32Array(I.length);
    for (let i = 0; i < sq.length; i++) sq[i] = I[i] * I[i];
    const mean = box(I, w, h, r), a = box(sq, w, h, r);
    for (let i = 0; i < sq.length; i++) {
      const v = Math.max(0, a[i] - mean[i] * mean[i]);
      a[i] = v / (v + eps); mean[i] *= 1 - a[i];
    }
    return [box(a, w, h, r), box(mean, w, h, r)];
  }

  /* ---------- monta o revelador para uma foto w x h ----------
     meta: { lin, w, h, clip, matrix, base }, a versão reduzida que o worker devolveu.
     Devolve row(src, i, y, out, o): revela a linha y, lida de src a partir de i.
     Com `out`, preenche a própria versão reduzida, sem refazer as contas. */
  function renderer(meta, D, w, h, out) {
    const pw = meta.w, ph = meta.h, N = pw * ph, lin = meta.lin;
    const color = colorFn(meta, D), tone = toneTable(D.devContrast), px = new Float32Array(3);
    const hi = (D.highlights / 100) * 2, sh = (D.shadows / 100) * 2.2, local = hi !== 0 || sh !== 0;
    const maps = [];   // coeficientes, sempre em pares a, b
    let light = -1, luma = -1, chroma = -1;

    if (local) {
      const lg = new Float32Array(N);
      for (let i = 0; i < N; i++) { color(lin, i * 3, px); lg[i] = read(LOG, 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]); }
      light = maps.push(...guided(lg, pw, ph, Math.max(4, Math.round(Math.max(pw, ph) / 60)), 0.4)) - 2;
    }
    // quanto clarear ou escurecer, em EV, conforme o brilho da região
    const lift = l => Math.pow(2, hi * step(-0.5, 3, l) + sh * (1 - step(-5, 0, l)));
    const liftT = new Float32Array(1025); for (let i = 0; i <= 1024; i++) liftT[i] = lift(-10 + i / 64);

    /* linha pronta em Y, R-Y e B-Y, de 0 a 255, antes do ruído */
    const planes = width => [new Float32Array(width), new Float32Array(width), new Float32Array(width)];
    function rowTo(P, src, i, width, at) {
      for (let x = 0; x < width; x++, i += 3) {
        color(src, i, px);
        let r = px[0], g = px[1], b = px[2];
        if (local) {
          const l = read(LOG, 0.2126 * r + 0.7152 * g + 0.0722 * b), e = at(light, x) * l + at(light + 1, x);
          const j = (e + 10) * 64, k = liftT[j <= 0 ? 0 : j >= 1024 ? 1024 : j | 0];
          r *= k; g *= k; b *= k;
        }
        r = read(tone, r); g = read(tone, g); b = read(tone, b);
        const Y = 0.299 * r + 0.587 * g + 0.114 * b;
        P[0][x] = Y; P[1][x] = r - Y; P[2][x] = b - Y;
      }
    }

    /* aplica a redução de ruído e grava n pixels em RGBA; get(k, x) lê o coeficiente k */
    function write(P, n, get, out, o) {
      for (let x = 0; x < n; x++, o += 4) {
        let Y = P[0][x], cr = P[1][x], cb = P[2][x];
        if (luma >= 0) Y = get(luma, x) * Y + get(luma + 1, x);
        if (chroma >= 0) { cr = get(chroma, x) * cr + get(chroma + 1, x); cb = get(chroma + 2, x) * cb + get(chroma + 3, x); }
        const r = Y + cr, b = Y + cb;
        out[o] = r; out[o + 1] = (Y - 0.299 * r - 0.114 * b) / 0.587; out[o + 2] = b; out[o + 3] = 255;
      }
    }

    if (out || D.nrLuma > 0 || D.nrColor > 0) {
      const full = planes(N), P = planes(pw);
      for (let y = 0; y < ph; y++) {
        rowTo(P, lin, y * pw * 3, pw, (k, x) => maps[k][y * pw + x]);
        for (let c = 0; c < 3; c++) full[c].set(P[c], y * pw);
      }
      if (D.nrLuma > 0) luma = maps.push(...guided(full[0], pw, ph, 2, Math.pow(D.nrLuma * 0.35, 2))) - 2;
      if (D.nrColor > 0) {
        const eps = Math.pow(D.nrColor * 0.4, 2);
        chroma = maps.push(...guided(full[1], pw, ph, 4, eps), ...guided(full[2], pw, ph, 4, eps)) - 4;
      }
      if (out) { write(full, N, (k, x) => maps[k][x], out, 0); return null; }
    }

    /* coeficientes na linha y: interpola na vertical uma vez e na horizontal por pixel */
    const buf = maps.map(() => new Float32Array(pw + 1)), P = planes(w);
    const ix = new Uint32Array(w), fx = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const v = Math.min(pw - 1, Math.max(0, ((x + 0.5) * pw) / w - 0.5)); ix[x] = v; fx[x] = v - ix[x];
    }
    const at = (k, x) => { const b = buf[k], i = ix[x], a = b[i]; return a + (b[i + 1] - a) * fx[x]; };
    return (src, i, y, out, o) => {
      const v = Math.min(ph - 1, Math.max(0, ((y + 0.5) * ph) / h - 0.5)), y0 = Math.floor(v), f = v - y0;
      const p = y0 * pw, q = Math.min(ph - 1, y0 + 1) * pw;
      for (let k = 0; k < maps.length; k++) {
        const M = maps[k], b = buf[k];
        for (let x = 0; x < pw; x++) b[x] = M[p + x] + (M[q + x] - M[p + x]) * f;
        b[pw] = b[pw - 1];
      }
      rowTo(P, src, i, w, at);
      write(P, w, at, out, o);
    };
  }

  const preview = (meta, D, out) => { renderer(meta, D, meta.w, meta.h, out); };

  /* exposição de partida: a que deixa a foto com o brilho médio do JPEG da câmera */
  function baseExposure(meta, luma) {
    if (luma === null) return 0.7;
    const tone = toneTable(0), px = new Float32Array(3), N = meta.w * meta.h, skip = Math.max(1, Math.floor(N / 20000));
    const color = colorFn({ ...meta, base: 0 }, NEUTRAL), pts = [];
    for (let i = 0; i < N; i += skip) { color(meta.lin, i * 3, px); pts.push(px[0], px[1], px[2]); }
    let lo = -2, hi = 5;
    for (let n = 0; n < 14; n++) {
      const ev = (lo + hi) / 2, k = Math.pow(2, ev); let sum = 0;
      for (let i = 0; i < pts.length; i += 3) sum += 0.2126 * read(tone, pts[i] * k) + 0.7152 * read(tone, pts[i + 1] * k) + 0.0722 * read(tone, pts[i + 2] * k);
      if (sum / (pts.length / 3) < luma) lo = ev; else hi = ev;
    }
    return (lo + hi) / 2;
  }

  return { NEUTRAL, renderer, preview, baseExposure };
})();
if (typeof module !== "undefined") module.exports = Develop;
