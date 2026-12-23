"use strict";
/* glitchyPixel: motor de efeitos.
   Funções puras sobre Uint8ClampedArray RGBA, sem tocar na tela.

   `s` é a escala em relação à pré-visualização (1 na tela, maior na exportação).
   Todo valor em px é multiplicado por ela, e todo sorteio usa coordenadas da
   pré-visualização, para o arquivo final sair igual ao que aparece na tela.

   Ordem das etapas: cor > pixel sorting > erro de bits > datamosh > blocos >
   sincronia > arrasto > eco > separação RGB > onda > dithering > VHS > entrelaçado >
   CRT. Isso é uma camada; layers.js empilha várias.
   Para criar um efeito novo: escreva a função, chame-a em run(), ponha os
   valores padrão em BASE e os controles em controls.js. */
const Engine = (() => {
  const LUTN = 1024;
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

  /* ---------- sorteios reprodutíveis ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y, s) {
    let n = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
    n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* ---------- estado padrão ---------- */
  const BASE = {
    exposure: 0, contrast: 0, noise: 0, grain: 1, levels: 33, mix: 100, noiseColor: false,
    src: "luma", interp: "linear",             // um traçado para as três curvas, ou um para cada: { r, g, b }
    curves: { r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
    sortOn: false, sortDir: "down", sortLo: 25, sortHi: 80, sortMax: 300, sortSkip: "",      // sortSkip: ver HUES
    bitsOn: false, bitsWay: "mix", bitsForce: 8, bitsSkip: "", bitsRows: 50, bitsBand: 40, bitsEach: true, bitsLag: 40,
    moshOn: false, moshAmt: 60, moshBlock: 16, moshTurb: 6,
    blocksOn: false, blocksDensity: 8, blocksSize: 24, blocksShift: 120,
    syncOn: false, lineProb: 10, lineShift: 60, lineBand: 4, chan: 0,
    smearOn: false, smearDir: "down", smearDensity: 50, smearStart: 55, smearJitter: 30, smearLen: 100, smearBand: 2,
    smearFrom: "flat", smearLine: null, smearLoose: 0,      // "edge" começa no contorno; ver smearStage
    echoOn: false, echoOf: "all", echoPart: 40, echoCount: 8, echoDist: 0, echoAngle: 90, echoSize: 92, echoSpin: 0, echoTint: 80, echoForce: 90,
    splitOn: false, splitWay: "line", splitDist: 16, splitAngle: 0, splitX: 50, splitY: 50, splitVary: 0,
    vhsOn: false, vhsBleed: 8, vhsTrackPos: 82, vhsTrackH: 8, vhsTrackShift: 40, vhsDrop: 12,
    interOn: false, interLine: 1, interShift: 6, interDark: 35,
    waveOn: false, waveWay: "sine", waveAxis: "rows", waveForce: 24, waveSize: 160, waveAt: 0, waveVary: 50, waveApart: 15,
    ditherOn: false, ditherInk: "photo", ditherTones: 4, ditherWay: "grid", ditherSize: 4, ditherForce: 100,
    crtOn: false, crtWay: "slots", crtSize: 9, crtDots: 70, crtLines: 30, crtGlow: 50, crtCurve: 30,      // crtArea: ver crtStage
    seed: 1977,                                // vale para o ruído e para cada efeito sem um número só dele
    bitsSeed: null, moshSeed: null, blocksSeed: null, syncSeed: null, smearSeed: null, echoSeed: null, splitSeed: null, waveSeed: null, vhsSeed: null
  };
  const seedOf = (P, k) => (P[k] ?? P.seed) | 0;

  /* ---------- curvas ----------
     Uma curva é uma lista de pontos [entrada, saída]. No traçado suave, a inclinação
     em cada ponto vem dos vizinhos, a não ser que ele traga a sua, num terceiro
     número: é o que deixa mexer num trecho sem entortar o resto (span.js). */
  const slopes = p => p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    return q[2] ?? (b[1] - a[1]) / ((b[0] - a[0]) || 1e-6);
  });
  function buildLut(pts, interp) {
    const p = pts.slice().sort((a, b) => a[0] - b[0]), n = p.length, out = new Float32Array(LUTN);
    const m = interp === "smooth" && n > 1 ? slopes(p) : null;
    let k = 0;
    for (let i = 0; i < LUTN; i++) {
      const x = i / (LUTN - 1);
      while (k < n - 1 && x >= p[k + 1][0]) k++;
      let y;
      if (x <= p[0][0]) y = p[0][1];
      else if (k >= n - 1) y = p[n - 1][1];
      else {
        const a = p[k], b = p[k + 1], dx = (b[0] - a[0]) || 1e-6, t = (x - a[0]) / dx;
        if (interp === "step") y = a[1];
        else if (m) {
          const t2 = t * t, t3 = t2 * t;
          y = (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * dx * m[k] + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * dx * m[k + 1];
        } else y = a[1] + (b[1] - a[1]) * t;
      }
      out[i] = clamp01(y);
    }
    return out;
  }
  const wayOf = (P, c) => P.interp[c] || P.interp;       // o traçado da curva de um canal
  function lutsFor(P) {
    const f = {}, u = {};
    for (const c of "rgb") {
      f[c] = buildLut(P.curves[c], wayOf(P, c)); u[c] = new Uint8Array(LUTN);
      for (let i = 0; i < LUTN; i++) u[c][i] = Math.round(f[c][i] * 255);
    }
    return { f, u };
  }

  /* ---------- 1. cor: exposição, contraste, ruído, curvas ---------- */
  // exposição e contraste: onde cada valor de 0 a 255 cai no eixo da curva, de 0 a 1
  function preTable(P) {
    const pre = new Float32Array(256), gain = Math.pow(2, P.exposure), con = Math.pow(2, P.contrast / 50);
    for (let v = 0; v < 256; v++) pre[v] = clamp01(((v / 255) * gain - 0.5) * con + 0.5);
    return pre;
  }
  // com faixas de brilho, a curva só é lida em alguns pontos do eixo
  const snap = (P, v) => (P.levels >= 33 ? v : Math.round(v * (P.levels - 1)) / (P.levels - 1));
  function colorStage(src, dst, w, h, s, P, L, hist) {
    const pre = preTable(P), amt = (P.noise / 100) * 0.7, cell = Math.max(1, P.grain * s), N = LUTN - 1;
    const lv = P.levels >= 33 ? 0 : P.levels - 1, mix = P.mix / 100, luma = P.src === "luma";
    const colorNoise = P.noiseColor, seed = P.seed | 0, lr = L.r, lg = L.g, lb = L.b;
    for (let y = 0; y < h; y++) {
      const cy = (y / cell) | 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = pre[src[i]], g = pre[src[i + 1]], b = pre[src[i + 2]];
        const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (hist) { hist[((luma ? Y : r) * 255) | 0]++; hist[256 + (((luma ? Y : g) * 255) | 0)]++; hist[512 + (((luma ? Y : b) * 255) | 0)]++; }
        let n1 = 0, n2 = 0, n3 = 0;
        if (amt > 0) {
          const cx = (x / cell) | 0;
          n1 = (hash2(cx, cy, seed) - 0.5) * amt;
          if (colorNoise) { n2 = (hash2(cx, cy, seed + 101) - 0.5) * amt; n3 = (hash2(cx, cy, seed + 202) - 0.5) * amt; }
          else n2 = n3 = n1;
        }
        let a, bb, cc;
        if (luma) { a = Y + n1; bb = Y + n2; cc = Y + n3; } else { a = r + n1; bb = g + n2; cc = b + n3; }
        a = clamp01(a); bb = clamp01(bb); cc = clamp01(cc);
        if (lv) { a = Math.round(a * lv) / lv; bb = Math.round(bb * lv) / lv; cc = Math.round(cc * lv) / lv; }
        let ro = lr[(a * N + 0.5) | 0], go = lg[(bb * N + 0.5) | 0], bo = lb[(cc * N + 0.5) | 0];
        if (mix < 1) { ro = src[i] + (ro - src[i]) * mix; go = src[i + 1] + (go - src[i + 1]) * mix; bo = src[i + 2] + (bo - src[i + 2]) * mix; }
        dst[i] = ro; dst[i + 1] = go; dst[i + 2] = bo; dst[i + 3] = 255;
      }
    }
  }
  // o que cada cor da lista (RGBA, uma atrás da outra) vira, sem o ruído
  function colorsOf(src, P, L) {
    const out = new Uint8ClampedArray(src.length);
    colorStage(src, out, src.length / 4, 1, 1, { ...P, noise: 0 }, L, null);
    return out;
  }

  /* ---------- famílias de cor ----------
     Uma letra para cada: vermelho, amarelo, verde, ciano, azul, magenta e, sem cor,
     branco, cinza e preto. hueOf() devolve a posição dela em HUES. */
  const HUES = "rygcbmn";
  function hueOf(r, g, b) {
    const most = Math.max(r, g, b), c = most - Math.min(r, g, b);
    if (c < 28 || c < 0.18 * most) return 6;
    return Math.round(most === r ? (g - b) / c + 6 : most === g ? (b - r) / c + 2 : (r - g) / c + 4) % 6;
  }
  // põe uma cor da lista entre as poupadas, ou tira. Uma sempre sobra, senão o efeito não teria em que mexer
  function spare(skip, hue, list = HUES) {
    const now = [...list].filter(c => skip.includes(c) !== (c === hue)).join("");
    return now === list ? skip : now;
  }
  /* Onde a foto tem as cores poupadas. O mapa é do tamanho da pré-visualização, para a
     exportação decidir igual à tela. Um ponto é poupado se ao menos um quarto do quadrado
     de 7 × 7 em volta dele for dessas cores: o ruído solto não conta, e a beira de um
     objeto, onde a cor dele já se mistura com a do fundo, fica com ele. */
  function sparedMap(D, w, h, s, skip) {
    const k = Math.max(1, s), mw = Math.max(1, Math.round(w / k)), mh = Math.max(1, Math.round(h / k)), R = Math.round(3 * Math.min(1, s));
    const col = Int32Array.from({ length: w }, (_, x) => (x * mw / w) | 0), row = Int32Array.from({ length: h }, (_, y) => ((y * mh / h) | 0) * mw);
    let small = D;
    if (mw !== w || mh !== h) {
      const sum = new Uint32Array(mw * mh * 4);
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const q = (row[y] + col[x]) * 4; sum[q] += D[o]; sum[q + 1] += D[o + 1]; sum[q + 2] += D[o + 2]; sum[q + 3]++; }
      small = new Uint8ClampedArray(sum.length);
      for (let q = 0; q < sum.length; q += 4) for (let c = 0; c < 3; c++) small[q + c] = sum[q + c] / sum[q + 3];
    }
    // quantos pontos dessas cores há acima e à esquerda de cada canto
    const off = [...HUES].map(c => skip.includes(c)), W = mw + 1, seen = new Uint32Array(W * (mh + 1)), map = new Uint8Array(mw * mh), need = (2 * R + 1) ** 2 / 4;
    for (let y = 0, o = 0; y < mh; y++) for (let x = 0, n = 0; x < mw; x++, o += 4) { if (off[hueOf(small[o], small[o + 1], small[o + 2])]) n++; seen[(y + 1) * W + x + 1] = seen[y * W + x + 1] + n; }
    for (let y = 0; y < mh; y++) {
      const a = Math.max(0, y - R) * W, b = Math.min(mh, y + R + 1) * W;
      for (let x = 0; x < mw; x++) { const c = Math.max(0, x - R), d = Math.min(mw, x + R + 1); map[y * mw + x] = seen[b + d] - seen[b + c] - seen[a + d] + seen[a + c] >= need ? 1 : 0; }
    }
    return vertical => (i, j) => map[vertical ? row[j] + col[i] : row[i] + col[j]];
  }

  /* ---------- 2. pixel sorting: ordena por brilho os trechos dentro da faixa ----------
     Um trecho acaba onde o brilho sai da faixa, ou onde começa uma cor poupada ou a área
     protegida de uma das máscaras `stops`: nada passa por cima delas, e elas não saem do lugar. */
  const HELD = 230;                          // da máscara: daqui para baixo, o ponto conta como protegido
  function sortStage(D, w, h, s, P, stops) {
    const vertical = P.sortDir === "down" || P.sortDir === "up", desc = P.sortDir === "up" || P.sortDir === "left";
    const nLines = vertical ? w : h, len = vertical ? h : w, stride = vertical ? w * 4 : 4;
    const lo = (Math.min(P.sortLo, P.sortHi) / 100) * 255, hi = (Math.max(P.sortLo, P.sortHi) / 100) * 255;
    const maxLen = Math.min(60000, Math.max(2, Math.round(P.sortMax * s)));
    const spared = P.sortSkip ? sparedMap(D, w, h, s, P.sortSkip)(vertical) : null;
    const keys = new Uint32Array(len), tmp = new Uint8ClampedArray(len * 4), bright = new Float64Array(len), [stop, stop2] = stops;      // bright: -1 onde não se mexe
    for (let i = 0; i < nLines; i++) {
      const base = vertical ? i * 4 : i * w * 4;
      for (let j = 0, o = base; j < len; j++, o += stride) {
        const Y = 0.2126 * D[o] + 0.7152 * D[o + 1] + 0.0722 * D[o + 2];
        bright[j] = Y < lo || Y > hi || (spared && spared(i, j)) || (stop && stop[o >> 2] < HELD) || (stop2 && stop2[o >> 2] < HELD) ? -1 : Y;
      }
      let j = 0;
      while (j < len) {
        if (bright[j] < 0) { j++; continue; }
        const start = j; let n = 0;
        for (; j < len && n < maxLen && bright[j] >= 0; j++, n++) {
          const o = base + j * stride;
          keys[n] = ((bright[j] * 4) | 0) * 65536 + n;
          tmp[n * 4] = D[o]; tmp[n * 4 + 1] = D[o + 1]; tmp[n * 4 + 2] = D[o + 2];
        }
        if (n > 1) {
          const sub = keys.subarray(0, n); sub.sort();
          for (let k = 0; k < n; k++) {
            const q = (sub[desc ? n - 1 - k : k] & 0xffff) * 4, oo = base + (start + k) * stride;
            D[oo] = tmp[q]; D[oo + 1] = tmp[q + 1]; D[oo + 2] = tmp[q + 2];
          }
        }
      }
    }
  }

  /* ---------- 3. erro de bits: os fios que levam as cores, ligados errado ----------
     Cada cor de um ponto é um número de 0 a 255, que na câmera chega por 8 fios. Os
     defeitos são os de uma câmera mexida por dentro: fios trocados de lugar (swap), todos
     algumas posições adiante (turn), um que diz o contrário (flip), um preso em 0 ou em 1
     (stuck) e um atrasado, que traz o valor de um ponto ao lado (late). bitsForce é
     quantos dos 8 entram nele, do que menos pesa na cor para o que mais pesa. */
  const FAULTS = ["swap", "turn", "flip", "stuck", "late"];
  // o que acontece com cada cor: { map } diz o que cada valor vira, { mask, lag } que bits se atrasam e quanto. null: nada
  function wires(P, seed) {
    const pick = (c, q, n) => Math.floor(hash2(c, q, seed) * n), top = P.bitsForce - 1, bit = n => 1 << Math.max(0, top - n);
    const swap = (v, a, b) => (!(v & a) === !(v & b) ? v : v ^ a ^ b), place = [0, 1, 2];      // place: cada cor num caso diferente do mesmo defeito
    for (let i = 2; i > 0; i--) { const j = pick(9, i, i + 1); [place[i], place[j]] = [place[j], place[i]]; }
    return [0, 1, 2].map(c => {
      if (P.bitsSkip.includes("rgb"[c])) return null;
      const fault = P.bitsWay === "mix" ? FAULTS[pick(c, 1, 5)] : P.bitsWay, k = place[c], odd = pick(c, 2, 2) === 1, table = f => ({ map: Uint8Array.from({ length: 256 }, (_, v) => f(v)) });
      if (fault === "swap") { const far = bit(2 + pick(c, 3, 2)); return table(v => (odd ? swap(swap(v, bit(0), bit(k + 1)), bit(1), far) : swap(v, bit(0), bit(k + 1)))); }
      if (fault === "turn") { const n = P.bitsWay === "mix" ? 1 + pick(c, 3, 2) : k, all = (1 << P.bitsForce) - 1; return table(v => (v & ~all) | (((v & all) << n) | ((v & all) >> (P.bitsForce - n))) & all); }
      if (fault === "flip") { const m = [bit(0), bit(1), odd ? bit(0) | bit(1) : 0][k]; return table(v => v ^ m); }
      if (fault === "stuck") { const m = bit(k ? 1 : 0); return table(v => (odd ? v | m : v & ~m)); }
      return { mask: [bit(0), bit(0) | bit(1), bit(1)][k], lag: [1, -1, 2][(k + pick(c, 3, 3)) % 3] };
    });
  }
  // com bitsEach, cada faixa quebrada tem um entre quatro defeitos; sem, todas têm o mesmo
  const faults = P => Array.from({ length: P.bitsEach ? 4 : 1 }, (_, i) => wires(P, seedOf(P, "bitsSeed") + 2718 + i * 1009));
  const lagged = P => faults(P).some(list => list.some(one => one && one.mask));      // se algum deles é um atraso, bitsLag vale
  function bitsStage(D, w, h, s, P) {
    const seed = seedOf(P, "bitsSeed") + 2718, kinds = faults(P), hp = Math.ceil(h / s) + 1, line = new Uint8Array(hp), bands = [], row = new Uint8ClampedArray(w * 4);
    for (let y = 0, k = 0; y < hp; k++) {
      const end = y + 1 + Math.floor(hash2(k, 1, seed) ** 2 * P.bitsBand * 3);
      bands.push([hash2(k, 2, seed), 1 + Math.floor(hash2(k, 3, seed) * kinds.length), y, end]); y = end;
    }
    // a faixa mais fácil de quebrar sempre quebra: com poucas, o efeito poderia não aparecer. A da última linha não conta, porque a exportação pode não ter essa linha
    const part = Math.max(P.bitsRows / 100, Math.min(bands[0][0], ...bands.filter(b => b[2] < hp - 4).map(b => b[0])) + 1e-9);
    for (const [luck, kind, y, end] of bands) if (luck < part) line.fill(kind, y, end);
    for (let y = 0; y < h; y++) {
      const kind = line[Math.min(hp - 1, (y / s) | 0)], base = y * w * 4;
      if (kind) kinds[kind - 1].forEach((one, c) => {
        if (!one) return;
        if (one.map) { for (let o = base + c, end = base + w * 4; o < end; o += 4) D[o] = one.map[D[o]]; return; }
        const lag = Math.round(one.lag * P.bitsLag * s), keep = 255 - one.mask;
        row.set(D.subarray(base, base + w * 4));
        for (let x = 0; x < w; x++) D[base + x * 4 + c] = (row[x * 4 + c] & keep) | (row[((((x + lag) % w) + w) % w) * 4 + c] & one.mask);
      });
    }
  }

  /* ---------- 4. datamosh: blocos arrastados por um campo de vetores ---------- */
  function moshStage(S, D, w, h, s, P) {
    const bs = Math.max(2, Math.round(P.moshBlock * s)), turb = Math.max(1, P.moshTurb), amt = P.moshAmt * s, seed = seedOf(P, "moshSeed") + 555;
    for (let by = 0; by * bs < h; by++) {
      for (let bx = 0; bx * bs < w; bx++) {
        const n1 = vnoise(bx / turb, by / turb, seed), n2 = vnoise(bx / turb + 31.7, by / turb + 11.3, seed + 9);
        const m = Math.max(0, n2 - 0.3) / 0.7, ang = n1 * Math.PI * 4;
        const vx = Math.round(Math.cos(ang) * m * amt), vy = Math.round(Math.sin(ang) * m * amt);
        const x1 = Math.min(w, (bx + 1) * bs), y1 = Math.min(h, (by + 1) * bs);
        for (let y = by * bs; y < y1; y++) {
          const sy = Math.min(h - 1, Math.max(0, y + vy));
          for (let x = bx * bs; x < x1; x++) {
            const sx = Math.min(w - 1, Math.max(0, x + vx)), o = (y * w + x) * 4, q = (sy * w + sx) * 4;
            D[o] = S[q]; D[o + 1] = S[q + 1]; D[o + 2] = S[q + 2]; D[o + 3] = 255;
          }
        }
      }
    }
  }

  /* ---------- 5. blocos corrompidos, como um JPEG quebrado ---------- */
  function blocksStage(S, D, w, h, s, P) {
    D.set(S);
    const bs = Math.max(2, Math.round(P.blocksSize * s)), dens = P.blocksDensity / 100, shift = P.blocksShift * s, seed = seedOf(P, "blocksSeed") + 777;
    for (let cy = 0; cy * bs < h; cy++) {
      for (let cx = 0; cx * bs < w; cx++) {
        if (hash2(cx, cy, seed) >= dens) continue;
        const run = 1 + Math.floor(hash2(cx, cy, seed + 1) * 4), mode = hash2(cx, cy, seed + 2);
        const x0 = cx * bs, y0 = cy * bs, x1 = Math.min(w, x0 + bs * run), y1 = Math.min(h, y0 + bs);
        if (mode < 0.5) {                       // cópia de outro lugar da imagem
          const dx = Math.round((hash2(cx, cy, seed + 3) - 0.5) * 2 * shift), dy = Math.round((hash2(cx, cy, seed + 4) - 0.5) * bs);
          for (let y = y0; y < y1; y++) {
            const sy = Math.min(h - 1, Math.max(0, y + dy));
            for (let x = x0; x < x1; x++) {
              let sx = (x + dx) % w; if (sx < 0) sx += w;
              const o = (y * w + x) * 4, q = (sy * w + sx) * 4;
              D[o] = S[q]; D[o + 1] = S[q + 1]; D[o + 2] = S[q + 2];
            }
          }
        } else if (mode < 0.72) {               // primeira coluna esticada
          for (let y = y0; y < y1; y++) {
            const q = (y * w + x0) * 4, r = S[q], g = S[q + 1], b = S[q + 2];
            for (let x = x0; x < x1; x++) { const o = (y * w + x) * 4; D[o] = r; D[o + 1] = g; D[o + 2] = b; }
          }
        } else if (mode < 0.88) {               // canais trocados
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const o = (y * w + x) * 4; D[o] = S[o + 1]; D[o + 1] = S[o + 2]; D[o + 2] = S[o];
          }
        } else {                                // bloco chapado
          const q = (y0 * w + x0) * 4, r = S[q], g = S[q + 1], b = S[q + 2];
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const o = (y * w + x) * 4; D[o] = r; D[o + 1] = g; D[o + 2] = b;
          }
        }
      }
    }
  }

  /* ---------- 6. sincronia: faixas de linhas deslocadas, R e B desalinhados ---------- */
  function syncStage(S, D, w, h, s, P) {
    const rng = mulberry32(seedOf(P, "syncSeed") + 7919), hp = Math.ceil(h / s) + 1, shifts = new Int32Array(hp);
    const prob = P.lineShift > 0 ? P.lineProb / 100 : 0;
    for (let y = 0; y < hp;) {
      const bh = 1 + Math.floor(rng() * P.lineBand), hit = rng() < prob, amount = rng() * 2 - 1;
      const sh = hit ? Math.round(amount * P.lineShift * s) : 0;
      for (let k = 0; k < bh && y < hp; k++, y++) shifts[y] = sh;
    }
    const d = Math.round(P.chan * s);
    for (let y = 0; y < h; y++) {
      const sh = shifts[Math.min(hp - 1, (y / s) | 0)], row = y * w;
      for (let x = 0; x < w; x++) {
        let xs = (x - sh) % w; if (xs < 0) xs += w;
        const xr = xs - d < 0 ? 0 : xs - d, xb = xs + d >= w ? w - 1 : xs + d, o = (row + x) * 4;
        D[o] = S[(row + xr) * 4]; D[o + 1] = S[(row + xs) * 4 + 1]; D[o + 2] = S[(row + xb) * 4 + 2]; D[o + 3] = 255;
      }
    }
  }

  /* ---------- 7. arrasto: cada coluna repete um pixel até o fim ----------
     smearDir é a direção dos riscos ou, quando são várias, { direção: número }. O número
     muda o sorteio daquela direção: sem ele, os riscos de cima repetiriam os de baixo. */
  const upright = dir => dir === "up" || dir === "down";
  const dirsOf = P => (typeof P.smearDir === "string" ? [[P.smearDir, 0]] : Object.entries(P.smearDir));
  // liga ou desliga uma direção sem mexer nos riscos das outras. Uma sempre fica ligada
  function turn(P, dir) {
    const now = Object.fromEntries(dirsOf(P)), used = Object.values(now);
    if (!(dir in now)) now[dir] = [0, 1, 2, 3].find(n => !used.includes(n));
    else if (used.length > 1) delete now[dir];
    const list = Object.entries(now);
    return list.length === 1 && list[0][1] === 0 ? list[0][0] : now;
  }

  /* Com `smearFrom: "edge"`, o risco nasce no contorno do que está na foto: smearLine
     traz o de cada direção, { direção: posições de 0 a 1 } (ver contour.js). O sorteio
     em volta do início (smearJitter) passa a escolher só de onde vem a cor, e
     smearLoose diz quanto cada risco erra o contorno. Em 0, nada é pintado antes dele;
     mais que isso, os riscos nascem um pouco antes ou depois, quase sempre perto e mais
     para fora do que para dentro, desfiados na ponta e com comprimentos diferentes. */
  function smearStage(D, w, h, s, P) {
    // as cores de todas as direções são lidas antes do primeiro risco, para um lado não puxar os riscos do outro
    for (const paint of dirsOf(P).map(([dir, salt]) => streaks(D, w, h, s, P, dir, salt))) paint();
  }
  function streaks(D, w, h, s, P, dir, salt) {
    const vertical = upright(dir), rev = dir === "up" || dir === "left";
    const nLines = vertical ? w : h, len = vertical ? h : w, dens = P.smearDensity / 100, seed = seedOf(P, "smearSeed") + 31337 + salt * 7919;
    const idx = vertical ? (i, j) => ((rev ? len - 1 - j : j) * w + i) * 4 : (i, j) => (i * w + (rev ? len - 1 - j : j)) * 4;
    const line = (P.smearFrom === "edge" && P.smearLine && P.smearLine[dir]) || null;
    // o ponto do contorno mais adiante dentro de um risco, porque um risco largo não pode invadir pela ponta
    const per = line ? (line.length * s) / nLines : 0, loose = line ? P.smearLoose / 100 : 0;
    function edge(band) {
      let far = 0;
      const z = Math.min(line.length, Math.ceil((band + 1) * P.smearBand * per));
      for (let k = Math.min(z - 1, Math.floor(band * P.smearBand * per)); k < z; k++) far = Math.max(far, rev ? 1 - line[k] : line[k]);
      return Math.min(len - 1, Math.floor(far * len));
    }
    const todo = [];
    for (let i = 0; i < nLines; i++) {
      const band = Math.floor(i / s / P.smearBand);
      if (hash2(band, 1, seed) >= dens) continue;
      const off = ((hash2(band, 2, seed) - 0.5) * P.smearJitter) / 100;
      let start, from, long = P.smearLen / 100, frayed = 0;
      if (line) {
        const rim = edge(band), miss = loose * hash2(band, 3, seed) ** (3 - loose) * (hash2(band, 4, seed) < 0.35 ? -0.045 : 0.2);
        from = Math.max(0, Math.min(len - 1, Math.round(rim + miss * len)));
        start = Math.max(0, Math.min(len - 1, Math.round(Math.min(rim, from) + off * (len - 1) - 3 * s)));   // 3 px para dentro, onde a cor já é a do prédio
        from = Math.max(from, start);
        if (long < 1) long *= 1 - 0.5 * loose * hash2(band, 5, seed);
        frayed = 0.06 * loose * hash2(band, 6, seed) * len;
      } else start = from = Math.floor(clamp01(P.smearStart / 100 + off) * (len - 1));
      const a = idx(i, start);
      todo.push([i, from, Math.min(len, from + 1 + Math.floor(long * len)), frayed, D[a], D[a + 1], D[a + 2]]);
    }
    const cell = j => Math.floor((rev ? len - 1 - j : j) / s);
    return () => {
      for (const [i, from, end, frayed, r, g, b] of todo) {
        const first = cell(from);
        for (let j = from + 1; j < end; j++) {
          if (j - from < frayed) { const c = cell(j); if (hash2(Math.floor(i / s), c, seed + 9) * frayed > Math.abs(c - first) * s) continue; }
          const o = idx(i, j); D[o] = r; D[o + 1] = g; D[o + 2] = b;
        }
      }
    };
  }

  /* ---------- 8. eco: a foto dentro dela mesma, como uma câmera filmando a própria TV ----------
     Cada cópia é a anterior reduzida, girada e deslocada outra vez, com outra cor. Com
     "all", elas se empilham por cima da foto e formam um túnel. Com "light" ou "dark", só
     a parte mais clara ou mais escura da foto se repete, por trás dela mesma: um rastro. */
  const hueColor = (hue, v) => [5, 3, 1].map(n => { const k = (n + (((hue % 1) + 1) % 1) * 6) % 6; return v - v * Math.max(0, Math.min(k, 4 - k, 1)); });
  /* que brilhos se repetem, dos 256: os da parte pedida da foto, a mais clara ou a mais
     escura. Nunca todos nem nenhum, se há escolha: sem fundo não há onde o rastro apareça. */
  function chosen(luma, dark, part) {
    const count = new Uint32Array(256), n = luma.length, at = i => (dark ? i : 255 - i);
    for (let p = 0; p < n; p++) count[luma[p]]++;
    let last = 0, least = Infinity, seen = 0;
    for (let i = 0; i < 256; i++) {
      seen += count[at(i)];
      if (seen && seen < n && Math.abs(seen / n - part) < least) { least = Math.abs(seen / n - part); last = i; }
    }
    return { last, ok: Uint8Array.from({ length: 256 }, (_, v) => (at(v) <= last ? 1 : 0)) };
  }
  /* As cópias, da mais próxima à mais funda: onde fica o centro de cada uma, contado do
     centro da foto em px da pré-visualização, e quanto ela gira e encolhe ao todo. */
  function copiesOf(P) {
    const a = P.echoAngle * Math.PI / 180, dx = Math.cos(a) * P.echoDist, dy = -Math.sin(a) * P.echoDist, size = P.echoSize / 100, spin = P.echoSpin * Math.PI / 180, list = [];
    for (let k = 1, x = 0, y = 0; k <= P.echoCount; k++) {
      [x, y] = [(x * Math.cos(spin) - y * Math.sin(spin)) * size + dx, (x * Math.sin(spin) + y * Math.cos(spin)) * size + dy];
      list.push({ k, x, y, size: size ** k, spin: spin * k });
    }
    return list;
  }
  function echoStage(S, D, w, h, s, P) {
    const seed = seedOf(P, "echoSeed") + 9241, all = P.echoOf === "all", dark = P.echoOf === "dark", tint = P.echoTint / 100, luma = new Uint8Array(w * h);
    for (let p = 0, o = 0; o < S.length; p++, o += 4) luma[p] = 0.2126 * S[o] + 0.7152 * S[o + 1] + 0.0722 * S[o + 2];
    const { last, ok } = all ? {} : chosen(luma, dark, P.echoPart / 100);
    const first = hash2(1, 1, seed), step = (hash2(2, 1, seed) < 0.5 ? -1 : 1) * (0.07 + 0.11 * hash2(3, 1, seed));      // a cor muda aos poucos de uma cópia para a outra
    const cx = (w - 1) / 2, cy = (h - 1) / 2, copies = copiesOf(P);
    /* No túnel, a cópia mais funda fica por cima, o preto e o branco ficam, e a cor pinta o
       meio. No rastro, a mais próxima fica por cima, e cada uma é da sua cor, com um resto
       da textura. */
    const paint = (color, Y) => (all ? (Y < 128 ? color * Y * 2 : 255 * color + (1 - color) * (Y * 2 - 255)) : 255 * color * (0.55 + 0.45 * (dark ? Y : Y + last - 255) / (last || 1)));
    // de que x até que x, numa linha, a conta from + x * step cai entre 0 e n: fora disso, a cópia já acabou
    const within = (from, step, n) => (step ? [-from / step, (n - 1e-6 - from) / step].sort((p, q) => p - q) : from >= 0 && from < n ? [0, w] : [1, 0]);
    D.set(S);
    for (const { k, x: ox, y: oy, size, spin } of all ? copies : copies.reverse()) {
      const force = (P.echoForce / 100) ** k, keep = 1 - force, own = force * (1 - tint), mx = cx + ox * s, my = cy + oy * s, co = Math.cos(spin) / size, si = Math.sin(spin) / size;
      const [r, g, b] = hueColor(first + k * step, 1).map(color => Float32Array.from({ length: 256 }, (_, Y) => paint(color, Y) * force * tint));
      for (let y = 0; y < h; y++) {
        const u = cx + 0.5 - mx * co + (y - my) * si, v = cy + 0.5 + mx * si + (y - my) * co, [a1, b1] = within(u, co, w), [a2, b2] = within(v, -si, h);
        for (let x = Math.ceil(Math.max(0, a1, a2)), end = Math.min(w - 1, b1, b2); x <= end; x++) {
          const p = y * w + x, z = ((v - x * si) | 0) * w + ((u + x * co) | 0), Y = luma[z];
          if (ok && (!ok[Y] || ok[luma[p]])) continue;
          const o = p * 4, q = z * 4;
          D[o] = D[o] * keep + S[q] * own + r[Y]; D[o + 1] = D[o + 1] * keep + S[q + 1] * own + g[Y]; D[o + 2] = D[o + 2] * keep + S[q + 2] * own + b[Y];
        }
      }
    }
  }

  /* ---------- 9. separação RGB: cada cor vai para um lado ----------
     "line": o vermelho para um lado e o azul para o outro. "fan": as três se abrem em
     triângulo. "out": elas se afastam de um ponto da foto, como numa lente ruim, e em volta
     dele tudo fica inteiro. Com splitVary, a distância muda ao longo da altura da foto. */
  const inside = (v, n) => { if (v < 0) v = -v - 1; else if (v >= n) v = 2 * n - 1 - v; return v < 0 ? 0 : v >= n ? n - 1 : v; };      // fora da foto, ela se repete no espelho
  function splitStage(S, D, w, h, s, P) {
    const seed = seedOf(P, "splitSeed") + 6151, vary = P.splitVary / 100, a = P.splitAngle * Math.PI / 180, cx = w * P.splitX / 100 - 0.5, cy = h * P.splitY / 100 - 0.5, half = Math.max(w, h) / 2;
    const to = P.splitWay === "fan" ? [0, 1, 2].map(c => a + c * 2 * Math.PI / 3).map(t => [Math.cos(t), -Math.sin(t)]) : [[Math.cos(a), -Math.sin(a)], [0, 0], [-Math.cos(a), Math.sin(a)]];
    for (let y = 0; y < h; y++) {
      const yp = Math.floor(y / s), wave = Math.max(0, (vnoise(yp / 90, 0.5, seed) * 0.7 + vnoise(yp / 17, 0.5, seed + 1) * 0.3 - 0.35) * 4.2), dist = P.splitDist * s * (1 + (wave - 1) * vary);
      for (let c = 0; c < 3; c++) {
        if (P.splitWay === "out") {
          const k = 1 / Math.max(0.2, 1 + (1 - c) * dist / half), row = inside(Math.round(cy + (y - cy) * k), h) * w;
          for (let x = 0; x < w; x++) D[(y * w + x) * 4 + c] = S[(row + inside(Math.round(cx + (x - cx) * k), w)) * 4 + c];
          continue;
        }
        const dx = Math.round(to[c][0] * dist), row = inside(y - Math.round(to[c][1] * dist), h) * w;
        for (let x = 0; x < w; x++) D[(y * w + x) * 4 + c] = S[(row + inside(x - dx, w)) * 4 + c];
      }
      for (let o = y * w * 4 + 3, end = o + w * 4; o < end; o += 4) D[o] = 255;
    }
  }

  /* ---------- 10. onda: as linhas entortam, como num sinal com interferência ----------
     "rows": cada linha anda para um lado; "cols": cada coluna sobe ou desce. Com waveVary, a
     onda cresce, some e muda de passo ao longo da foto, e com waveApart uma cor vem atrás
     da outra. */
  const WAVES = { sine: t => Math.sin(2 * Math.PI * t), saw: t => 2 * (t - Math.floor(t)) - 1, square: t => (t - Math.floor(t) < 0.5 ? 1 : -1) };
  // quantos px a linha que está a p px do alto, ou a coluna que está a p px da esquerda, anda em cada cor
  function swing(P, p, c, cols) {
    const vary = P.waveVary / 100, q = p / P.waveSize, seed = seedOf(P, "waveSeed") + (cols ? 8821 : 8317), force = 1 + vary * (3.1 * vnoise(q / 1.3, 0.5, seed) ** 1.5 - 1);
    return P.waveForce * force * WAVES[P.waveWay](q + P.waveAt / 100 + (c - 1) * P.waveApart / 300 + vary * 1.6 * (vnoise(q / 1.9, 0.5, seed + 1) - 0.5));
  }
  function waveStage(S, D, w, h, s, P, cols) {
    const n = cols ? w : h, m = cols ? h : w, from = new Int32Array(n), part = new Float32Array(n);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) { const d = -swing(P, (i + 0.5) / s, c, cols) * s; from[i] = Math.floor(d); part[i] = d - from[i]; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = cols ? x : y, j = (cols ? y : x) + from[i], a = inside(j, m), b = inside(j + 1, m), v = S[(cols ? a * w + x : y * w + a) * 4 + c];
        D[(y * w + x) * 4 + c] = v + (S[(cols ? b * w + x : y * w + b) * 4 + c] - v) * part[i];
      }
    }
    for (let o = 3; o < D.length; o += 4) D[o] = 255;
  }

  // a foto em quadradinhos de `cell` pontos: a média de cada um, em gw × gh trios de cores, e em qual deles cada coluna e cada linha cai
  function tiled(D, w, h, cell) {
    const col = Int32Array.from({ length: w }, (_, x) => Math.floor(x / cell)), gw = col[w - 1] + 1, row = Int32Array.from({ length: h }, (_, y) => Math.floor(y / cell) * gw), gh = row[h - 1] / gw + 1;
    const a = new Float32Array(gw * gh * 3), many = new Uint32Array(gw * gh);
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      const g = row[y] + col[x], q = g * 3; many[g]++;
      a[q] += D[o]; a[q + 1] += D[o + 1]; a[q + 2] += D[o + 2];
    }
    for (let g = 0; g < many.length; g++) for (let c = 0; c < 3; c++) a[g * 3 + c] /= many[g];
    return { a, gw, gh, cell, col, row };
  }

  /* ---------- 11. dithering: poucas cores, misturadas em pontinhos ----------
     A foto vira quadradinhos de uma cor só. Cada um troca a sua por uma das poucas que há, a
     de cima ou a de baixo conforme o lugar dele no desenho, e de longe os vizinhos se somam:
     um cinza são pontos pretos e brancos. */
  const inks = list => list.split(" ").map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
  // telas de um tom só: vão do escuro ao claro, e da foto só conta o brilho
  const TONES = { bw: inks("#000000 #ffffff"), gb: inks("#0f380f #306230 #8bac0f #9bbc0f"), amber: inks("#140a00 #5a2f00 #b46400 #ffb000") };
  // e as de várias cores, que tentam imitar as da foto
  const INKS = {
    cga: inks("#000000 #55ffff #ff55ff #ffffff"),
    c64: inks("#000000 #626262 #898989 #adadad #ffffff #9f4e44 #cb7e75 #6d5412 #a1683c #c9d487 #9ae29b #5cab5e #6abfc6 #887ecb #50459b #a057a3")
  };
  /* Os desenhos: N × N números de 0 a 1, repetidos pela foto, que dizem a partir de quanto cada
     quadradinho passa para a cor de cima. "grid" é a grade dos computadores antigos; em
     "loose" os pontos se espalham sem formar desenho; em "dots" eles crescem a partir de um
     centro, como a retícula de um jornal. */
  const ranked = order => { const N = Math.sqrt(order.length), at = new Float32Array(N * N); order.forEach((p, i) => { at[p] = (i + 0.5) / (N * N); }); return { N, at }; };
  const PATTERNS = {
    grid: () => ({ N: 4, at: Float32Array.from([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], v => (v + 0.5) / 16) }),
    dots() {
      const dark = p => Math.cos(((p >> 3) + (p & 7) + 1) * Math.PI / 4) + Math.cos(((p >> 3) - (p & 7)) * Math.PI / 4) + (p * 5 % 8) * 1e-3;
      return ranked(Array.from({ length: 64 }, (_, p) => p).sort((a, b) => dark(a) - dark(b)));
    },
    // cada ponto entra no maior vazio que os anteriores deixaram, ou sai de onde há mais deles (void and cluster)
    loose() {
      const N = 48, all = N * N, few = all >> 3, rnd = mulberry32(7), on = new Uint8Array(all), crowd = new Float32Array(all), order = [];
      const near = Float32Array.from({ length: all }, (_, p) => { const x = p % N, y = (p / N) | 0; return Math.exp(-(Math.min(x, N - x) ** 2 + Math.min(y, N - y) ** 2) / 4.5); });
      const put = (p, k) => { on[p] ^= 1; for (let y = 0, q = 0, py = (p / N) | 0, px = p % N; y < N; y++) { const row = ((y - py + N) % N) * N; for (let x = 0; x < N; x++, q++) crowd[q] += k * near[row + (x - px + N) % N]; } };
      const find = (was, k) => { let best = -1; for (let p = 0; p < all; p++) if (on[p] === was && (best < 0 || (crowd[p] - crowd[best]) * k > 0)) best = p; return best; };
      for (let i = 0; i < few;) { const p = Math.floor(rnd() * all); if (!on[p]) { put(p, 1); i++; } }
      for (let from, to; from !== to;) { from = find(1, 1); put(from, -1); to = find(0, -1); put(to, 1); }
      const first = on.slice(), room = crowd.slice();
      for (let i = few; i > 0; i--) { const p = find(1, 1); put(p, -1); order.unshift(p); }
      on.set(first); crowd.set(room);
      for (let i = few; i < all; i++) { const p = find(0, -1); put(p, 1); order.push(p); }
      return ranked(order);
    }
  };
  const drawn = {};
  /* As 16 cores da lista que, somadas, chegam mais perto de uma cor da foto, da mais escura à
     mais clara: cada uma tenta corrigir o erro das anteriores (o método de Thomas Knoll). */
  function mixer(list, force) {
    const Y = list.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b), order = list.map((_, i) => i).sort((a, b) => Y[a] - Y[b]), inks = order.map(i => list[i]), found = new Uint8Array(16 << 15), done = new Uint8Array(1 << 15), count = new Uint8Array(inks.length);
    return (r, g, b) => {
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3), at = key << 4;
      if (!done[key]) {
        done[key] = 1; count.fill(0);
        const R = (r >> 3) * 8.226, G = (g >> 3) * 8.226, B = (b >> 3) * 8.226;
        for (let i = 0, er = 0, eg = 0, eb = 0; i < 16; i++) {
          let best = 0, least = Infinity;
          for (let k = 0; k < inks.length; k++) { const c = inks[k], dr = c[0] - R - er * force, dg = c[1] - G - eg * force, db = c[2] - B - eb * force, far = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db; if (far < least) { least = far; best = k; } }
          count[best]++; er += R - inks[best][0]; eg += G - inks[best][1]; eb += B - inks[best][2];
        }
        for (let k = 0, i = at; k < inks.length; k++) for (let n = count[k]; n > 0; n--) found[i++] = k;
      }
      return t => inks[found[at + ((t * 16) | 0)]];
    };
  }
  let mixed = {};                            // as misturas do último desenho: as cores de uma foto se repetem muito
  function ditherStage(D, w, h, s, P) {
    const { N, at } = drawn[P.ditherWay] ||= PATTERNS[P.ditherWay](), force = P.ditherForce / 100, tones = TONES[P.ditherInk], list = INKS[P.ditherInk], key = P.ditherInk + force;
    if (list && mixed.key !== key) mixed = { key, mix: mixer(list, force) };
    // na retícula, um ponto são vários quadradinhos, e eles têm a metade do tamanho, sem quebrar um ponto da tela
    const { a, gw, gh, col, row } = tiled(D, w, h, Math.max(1, s * (P.ditherWay === "dots" ? Math.ceil(P.ditherSize / 2) : P.ditherSize))), out = new Uint8ClampedArray(a.length);
    const step = (v, n, t) => Math.max(0, Math.min(n, Math.floor(v / 255 * n + 0.5 + (t - 0.5) * force))), n = tones ? tones.length - 1 : P.ditherTones - 1;
    for (let y = 0, q = 0; y < gh; y++) for (let x = 0; x < gw; x++, q += 3) {
      const t = at[(y % N) * N + x % N], r = a[q], g = a[q + 1], b = a[q + 2];
      if (tones || list) out.set(tones ? tones[step(0.2126 * r + 0.7152 * g + 0.0722 * b, n, t)] : mixed.mix(r, g, b)(t), q);
      else { out[q] = step(r, n, t) * 255 / n; out[q + 1] = step(g, n, t) * 255 / n; out[q + 2] = step(b, n, t) * 255 / n; }
    }
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const q = (row[y] + col[x]) * 3; D[o] = out[q]; D[o + 1] = out[q + 1]; D[o + 2] = out[q + 2]; }
  }

  /* ---------- 12. VHS: cor escorrendo, faixa de tracking, falhas na fita ---------- */
  function vhsStage(D, w, h, s, P) {
    const seed = seedOf(P, "vhsSeed") + 4242;
    const rad = P.vhsBleed * s;
    if (rad > 0) {
      const k = 1 / (1 + rad);
      for (let y = 0; y < h; y++) {
        let cb = 0, cr = 0;
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4, R = D[o], G = D[o + 1], B = D[o + 2];
          const Y = 0.299 * R + 0.587 * G + 0.114 * B;
          if (x === 0) { cb = B - Y; cr = R - Y; } else { cb += (B - Y - cb) * k; cr += (R - Y - cr) * k; }
          const r2 = Y + cr, b2 = Y + cb;
          D[o] = r2; D[o + 2] = b2; D[o + 1] = (Y - 0.299 * r2 - 0.114 * b2) / 0.587;
        }
      }
    }
    if (P.vhsTrackH > 0) {
      const y0 = Math.floor((P.vhsTrackPos / 100) * h), bh = Math.max(1, Math.floor((P.vhsTrackH / 100) * h)), row = new Uint8ClampedArray(w * 4);
      for (let y = y0; y < Math.min(h, y0 + bh); y++) {
        const yp = Math.floor(y / s), env = Math.sin(((y - y0) / bh) * Math.PI);
        const sh = Math.round((Math.sin(yp * 0.35) + (hash2(yp, 7, seed) - 0.5) * 2.5) * P.vhsTrackShift * s * env);
        row.set(D.subarray(y * w * 4, (y + 1) * w * 4));
        for (let x = 0; x < w; x++) {
          let xs = (x - sh) % w; if (xs < 0) xs += w;
          const o = (y * w + x) * 4, q = xs * 4, c = (x / s / 3) | 0;
          const n = hash2(c, yp, seed + 1) > 1 - 0.35 * env ? 90 + 165 * hash2(c, yp, seed + 2) : 0;
          D[o] = row[q] + n; D[o + 1] = row[q + 1] + n; D[o + 2] = row[q + 2] + n;
        }
      }
    }
    const drops = P.vhsDrop | 0;
    if (drops > 0) {
      const rng = mulberry32(seed + 3), th = Math.max(1, Math.round(s));
      for (let k = 0; k < drops; k++) {
        const y = Math.floor(rng() * h), x = Math.floor(rng() * w), L = Math.max(2, Math.round((15 + rng() * 110) * s));
        for (let t = 0; t < th && y + t < h; t++) {
          for (let i = 0; i < L && x + i < w; i++) {
            const a = (1 - i / L) * (1 - i / L), o = ((y + t) * w + x + i) * 4;
            D[o] += (255 - D[o]) * a; D[o + 1] += (255 - D[o + 1]) * a; D[o + 2] += (255 - D[o + 2]) * a;
          }
        }
      }
    }
  }

  /* ---------- 13. entrelaçado: um campo deslocado e escurecido ---------- */
  function interlaceStage(D, w, h, s, P) {
    const t = Math.max(1, Math.round(P.interLine * s)), sh = Math.round(P.interShift * s), dark = 1 - P.interDark / 100;
    const row = new Uint8ClampedArray(w * 4);
    for (let y = 0; y < h; y++) {
      if ((Math.floor(y / t) & 1) === 0) continue;
      const base = y * w * 4;
      if (sh) {
        row.set(D.subarray(base, base + w * 4));
        for (let x = 0; x < w; x++) {
          const xs = Math.min(w - 1, Math.max(0, x - sh)), o = base + x * 4, q = xs * 4;
          D[o] = row[q]; D[o + 1] = row[q + 1]; D[o + 2] = row[q + 2];
        }
      }
      if (dark < 1) for (let x = 0; x < w; x++) { const o = base + x * 4; D[o] *= dark; D[o + 1] *= dark; D[o + 2] *= dark; }
    }
  }

  /* ---------- 14. CRT: a foto numa tela de tubo ----------
     A tela só tem pontinhos vermelhos, verdes e azuis, e cada um acende conforme a cor da
     foto ali. "dots": bolinhas; "slots": fendas, como na maioria das TVs; "stripes": listras
     de cima a baixo. O claro vaza em volta (crtGlow), e o vidro pode ser curvo (crtCurve).
     crtArea diz que parte da foto o corte deixa, [x0, y0, x1, y1] de 0 a 1: é ela que o
     vidro emoldura. Sem isso, a foto inteira. */
  const TUBE = 96;                           // em quantas partes cada pontinho é dividido, na tabela dele
  const TALL = { dots: Math.sqrt(3) / 3, slots: 1, stripes: 1 };      // de quanto em quanto o desenho se repete na altura; na largura, um trio de cores é 1
  /* Quanto uma cor acende em cada lugar do desenho: TUBE linhas por dois trios de largura, a
     partir do centro de um pontinho dela. A média é 1. `dot` é o tamanho de um trio na
     imagem: o desenho é suavizado do tamanho de um ponto dela, para não formar ondas. */
  function phosphors(P, dot) {
    const W = TUBE * 2, tall = TALL[P.crtWay], depth = P.crtDots / 100, bell = d => (d < 1 ? (1 - d * d) ** 1.2 : 0), even = a => { const mean = a.reduce((x, y) => x + y) / a.length; return a.map(v => v / mean); };
    let t = even(Float32Array.from({ length: W * TUBE }, (_, i) => {
      const x = (i % W + 0.5) / TUBE, v = (Math.floor(i / W) + 0.5) / TUBE, turn = Math.round(x);
      if (P.crtWay === "dots") return [0, 0.5, 1].reduce((sum, row) => sum + bell(Math.hypot(x - row - Math.round(x - row), (v - row) * tall) / 0.19), 0);
      return bell(Math.abs(x - turn) / 0.3) * (P.crtWay === "slots" ? Math.min(1, 9 * (0.5 - Math.abs((v + (turn & 1) / 2) % 1 - 0.5))) : 1);
    }));
    // por cima deles, as linhas que o feixe deixa escuras
    t = t.map((v, i) => (1 - depth + depth * v) * (1 - P.crtLines / 100 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (Math.floor(i / W) + 0.5) / TUBE))));
    for (const [n, step, size] of [[W, 1, TUBE / dot], [TUBE, W, TUBE / dot / tall]]) {
      const r = Math.min(n >> 1, Math.round(size / 2)), was = t;
      if (r) t = was.map((_, i) => { const at = Math.floor(i / step) % n, base = i - at * step; let sum = 0; for (let k = -r; k <= r; k++) sum += was[base + ((at + k + n) % n) * step]; return sum / (2 * r + 1); });
    }
    return even(t);
  }
  /* Com que força cada valor de 0 a 255 acende, para a média do desenho continuar perto
     dele: um pontinho não passa de 255, e no claro a luz enche o vão entre eles. Quanto
     mais fundo o desenho, mais o claro escurece, para o branco não apagar os pontinhos. */
  function powers(table) {
    const some = table.filter((_, i) => i % 11 === 0), keep = 0.8 + 0.2 * some.reduce((a, b) => Math.min(a, b)), mean = force => some.reduce((sum, m) => sum + Math.min(255, force * m), 0) / some.length;
    let force = 0, now = 0, was = 0;
    return Float32Array.from({ length: 256 }, (_, v) => {
      const goal = keep * v;
      while (now < goal && force < 1000) { force += 4; was = now; now = mean(force); }
      return now > goal ? force - 4 * (now - goal) / (now - was) : force;
    });
  }
  // borra uma imagem de gw × gh trios de cores, com três médias seguidas de 2 r + 1 deles
  function blur(a, gw, gh, r) {
    const t = new Float32Array(a.length);
    const pass = (from, to, n, step, many, next) => {
      for (let l = 0; l < many; l++) for (let c = 0; c < 3; c++) {
        const at = i => l * next + (i < 0 ? 0 : i >= n ? n - 1 : i) * step + c;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += from[at(i)];
        for (let i = 0; i < n; i++) { to[at(i)] = sum / (2 * r + 1); sum += from[at(i + r + 1)] - from[at(i - r)]; }
      }
    };
    for (let k = 0; k < 3; k++) { pass(a, t, gw, 3, gh, gw * 3); pass(t, a, gh, gw * 3, gw, 3); }
  }
  let tube = {};                             // as tabelas do último desenho, que só mudam com os controles dele
  function crtStage(D, w, h, s, P) {
    const dot = P.crtSize * s, key = [P.crtWay, P.crtDots, P.crtLines, dot].join();
    if (tube.key !== key) { const table = phosphors(P, dot); tube = { key, table, power: powers(table) }; }
    const { table, power } = tube, tall = TALL[P.crtWay], W = TUBE * 2, glow = P.crtGlow / 100, bend = P.crtCurve / 100;
    // o feixe não desenha nada menor que um pontinho. Em cada quadradinho, a cor da foto e, depois, a luz que vaza até ali: quase só o que é claro conta
    const { a, gw, gh, cell } = tiled(D, w, h, Math.max(1, dot / 3)), light = a.map(v => glow * v * v / 255), both = new Float32Array(gw * gh * 6);
    if (glow) blur(light, gw, gh, Math.max(1, Math.round(24 * s / cell)));
    for (let q = 0, i = 0; i < a.length; q += 6) for (let c = 0; c < 3; c++, i++) { both[q + c] = a[i]; both[q + c + 3] = light[i]; }
    const [x0, y0, x1, y1] = P.crtArea || [0, 0, 1, 1], left = x0 * w, top = y0 * h, rx = (x1 - x0) * w / 2, ry = (y1 - y0) * h / 2, bow = 0.16 * bend, round = (0.06 + 0.24 * bend) * Math.min(rx, ry);
    for (let y = 0, o = 0; y < h; y++) {
      const ny = (y + 0.5 - top) / ry - 1;
      for (let x = 0; x < w; x++, o += 4) {
        // o lugar no vidro, de -1 a 1: quanto mais longe do meio, mais a imagem se fecha
        const nx = (x + 0.5 - left) / rx - 1, u = nx * (1 + bow * ny * ny), v = ny * (1 + bow * nx * nx);
        let glass = 1;
        if (bend) {
          const a = Math.abs(u) * rx - rx + round, b = Math.abs(v) * ry - ry + round, out = (a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b)) - round;
          glass = Math.min(1, 0.5 - out / (1.5 * s)) * (1 - bend * (0.45 * u * u * v * v + 0.06 * (u * u + v * v)));
          if (glass <= 0) { D[o] = D[o + 1] = D[o + 2] = 0; continue; }
        }
        const px = left + (u + 1) * rx, py = top + (v + 1) * ry, across = px / dot / 2 - 1 / 12, down = py / dot / tall, line = (((down - Math.floor(down)) * TUBE) | 0) * W, first = ((across - Math.floor(across)) * W) | 0;
        const gx = Math.max(0, Math.min(gw - 1.001, px / cell - 0.5)), gy = Math.max(0, Math.min(gh - 1.001, py / cell - 0.5)), i = gx | 0, j = gy | 0, f = gx - i, g = gy - j;
        const q = (j * gw + i) * 6, r = q + 6, d = q + gw * 6, e = d + 6, A = (1 - f) * (1 - g), B = f * (1 - g), C = (1 - f) * g, E = f * g;
        for (let c = 0; c < 3; c++) {
          const at = first - c * TUBE / 3, one = Math.min(255, power[(both[q + c] * A + both[r + c] * B + both[d + c] * C + both[e + c] * E) | 0] * table[line + (at < 0 ? at + W : at)]);
          D[o + c] = (one + (both[q + c + 3] * A + both[r + c + 3] * B + both[d + c + 3] * C + both[e + c + 3] * E) * (1 - one * 0.0027)) * glass;
        }
      }
    }
  }

  // fora da área `limit` de um efeito, volta o que havia antes dele
  function confine(D, was, limit) {
    for (let p = 0, o = 0; p < limit.length; p++, o += 4) {
      const a = limit[p], k = 255 - a;
      if (k) { D[o] = (was[o] * k + D[o] * a) / 255; D[o + 1] = (was[o + 1] * k + D[o + 1] * a) / 255; D[o + 2] = (was[o + 2] * k + D[o + 2] * a) / 255; }
    }
  }

  /* ---------- pipeline completo ----------
     opt.hist: Uint32Array(3 * 256), o que a curva de cada canal lê, para o editor de curvas.
     opt.inPlace: usa o próprio `src` como rascunho (poupa memória na exportação).
     opt.bufA / opt.bufB: rascunhos reaproveitados entre quadros da pré-visualização.
     opt.color: recebe uma cópia da etapa de cor, antes da destruição (para a máscara).
     opt.stop: a máscara que o pixel sorting respeita, ou null.
     opt.limits: a área de cada efeito que não vale na foto toda, { interruptor dele: máscara }.
       Os outros não mudam por causa dela. O pixel sorting não leva nada para fora da sua.
     Devolve o array com o resultado, que pode ser `src`, bufA ou bufB. */
  function run(src, w, h, s, P, L, opt = {}) {
    const n = w * h * 4, fit = b => (b && b.length === n ? b : null), limits = opt.limits || {};
    let cur = opt.inPlace ? src : fit(opt.bufA) || new Uint8ClampedArray(n);
    let alt = opt.inPlace ? fit(opt.bufA) : fit(opt.bufB);
    colorStage(src, cur, w, h, s, P, L, opt.hist || null);
    if (opt.color) opt.color.set(cur);
    // uma etapa que lê de um array e escreve em outro, e uma que mexe no próprio
    const through = (on, stage) => {
      if (!alt) alt = new Uint8ClampedArray(n);
      stage(cur, alt, w, h, s, P);
      const t = cur; cur = alt; alt = t;
      if (limits[on]) confine(cur, alt, limits[on]);
    };
    const within = (on, stage) => {
      if (limits[on]) { if (!alt) alt = new Uint8ClampedArray(n); alt.set(cur); }
      stage(cur, w, h, s, P);
      if (limits[on]) confine(cur, alt, limits[on]);
    };
    if (P.sortOn) sortStage(cur, w, h, s, P, [opt.stop, limits.sortOn].filter(Boolean));
    if (P.bitsOn && P.bitsRows > 0) within("bitsOn", bitsStage);
    if (P.moshOn && P.moshAmt > 0) through("moshOn", moshStage);
    if (P.blocksOn && P.blocksDensity > 0) through("blocksOn", blocksStage);
    if (P.syncOn && ((P.lineProb > 0 && P.lineShift > 0) || P.chan > 0)) through("syncOn", syncStage);
    if (P.smearOn && P.smearDensity > 0) within("smearOn", smearStage);
    if (P.echoOn && P.echoCount > 0 && P.echoForce > 0) through("echoOn", echoStage);
    if (P.splitOn && P.splitDist > 0) through("splitOn", splitStage);
    if (P.waveOn && P.waveForce > 0) for (const axis of ["rows", "cols"]) if (P.waveAxis === axis || P.waveAxis === "both") through("waveOn", (...a) => waveStage(...a, axis === "cols"));
    if (P.ditherOn) within("ditherOn", ditherStage);
    if (P.vhsOn) within("vhsOn", vhsStage);
    if (P.interOn) within("interOn", interlaceStage);
    if (P.crtOn) within("crtOn", crtStage);
    return cur;
  }

  return { LUTN, BASE, seedOf, clamp01, mulberry32, hash2, vnoise, slopes, buildLut, wayOf, lutsFor, preTable, snap, colorsOf, HUES, hueOf, spare, lagged, copiesOf, swing, upright, dirsOf, turn, run };
})();

if (typeof module !== "undefined") module.exports = Engine;
