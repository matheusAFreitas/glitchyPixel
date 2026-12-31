"use strict";
/* glitchyPixel: motor de efeitos.
   Funções puras sobre Uint8ClampedArray RGBA, sem tocar na tela.

   `s` é a escala em relação à pré-visualização (1 na tela, maior na exportação).
   Todo valor em px é multiplicado por ela, e todo sorteio usa coordenadas da
   pré-visualização, para o arquivo final sair igual ao que aparece na tela.

   Ordem das etapas: cor > céu > água > cor falsa > pixel sorting > erro de bits > circuit bending >
   datamosh > blocos > sincronia > arrasto > eco > separação RGB > onda > lente > degradê > brilho >
   enfeites > baixa resolução > dithering > VHS > entrelaçado > CRT. Isso é uma camada; layers.js empilha várias.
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
    exposure: 0, contrast: 0, noise: 0, grain: 1, levels: 33, mix: 100, sat: 0, noiseColor: false,
    src: "luma", interp: "linear",             // um traçado para as três curvas, ou um para cada: { r, g, b }
    curves: { r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
    skyOn: false, skyTop: "#0b52d6", skyEnd: "#a9e2ff", skyClouds: 60, skySun: "sun", skyX: 80, skyY: 10, skyForce: 100,
    waterOn: false, waterAt: 72, waterInk: "#12b4ec", waterForce: 85, waterLight: 50, waterWave: 50,
    falseOn: false, falseWide: 40, falseShift: 0, falseRest: "gray", falseHue: 0, falseNoise: 12, falseSize: 2, falseForce: 100,
    sortOn: false, sortDir: "down", sortLo: 25, sortHi: 80, sortMax: 300, sortSkip: "",      // sortSkip: ver HUES
    bitsOn: false, bitsWay: "mix", bitsForce: 8, bitsSkip: "", bitsRows: 50, bitsBand: 40, bitsEach: true, bitsLag: 40,
    bendOn: false, bendWire: "both", bendRings: 0, bendDark: 0, bendGain: 3, bendMix: 50, bendHue: 0, bendNoise: 35, bendSize: 4, bendLines: 15, bendForce: 100,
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
    lensOn: false, lensBend: 40, lensDark: 40, lensInk: "black",      // crtArea também vale para a lente
    washOn: false, washWay: "tint", washTop: "#ff7ad9", washEnd: "#5ad7ff", washAngle: 270, washForce: 60,
    hazeOn: false, hazeForce: 60, hazeFrom: 40, hazeSize: 24, hazeTint: 0, hazeInk: "#ff9fdc",
    decoOn: false, decoKind: "glint", decoMany: 12, decoSize: 120, decoVary: 70, decoInk: "#ffffff", decoHues: 0, decoForce: 90, decoGlow: 40,
    lowOn: false, lowSize: 4, lowWay: "hard", lowCrush: 40,
    ditherOn: false, ditherInk: "photo", ditherTones: 4, ditherWay: "grid", ditherSize: 4, ditherForce: 100,
    crtOn: false, crtWay: "slots", crtSize: 9, crtDots: 70, crtLines: 30, crtGlow: 50, crtCurve: 30,      // crtArea: ver crtStage
    seed: 1977,                                // vale para o ruído e para cada efeito sem um número só dele
    skySeed: null, waterSeed: null, falseSeed: null, bitsSeed: null, bendSeed: null, moshSeed: null, blocksSeed: null, syncSeed: null, smearSeed: null, echoSeed: null, splitSeed: null, waveSeed: null, decoSeed: null, vhsSeed: null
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

  /* ---------- 1. cor: exposição, contraste, ruído, curvas, saturação ---------- */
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
    const lv = P.levels >= 33 ? 0 : P.levels - 1, mix = P.mix / 100, luma = P.src === "luma", sat = 1 + P.sat / 100;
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
        if (sat !== 1) { const Z = 0.2126 * ro + 0.7152 * go + 0.0722 * bo; ro = Z + (ro - Z) * sat; go = Z + (go - Z) * sat; bo = Z + (bo - Z) * sat; }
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

  /* ---------- 2. céu: troca o céu da foto por outro ----------
     O céu é achado sozinho: a parte lisa que começa no alto da foto. Do que está na frente
     dele, cada ponto fica tanto quanto a sua cor se afasta da do céu em volta: um fio ou um
     galho continua inteiro, e uma árvore na neblina deixa passar um pouco da cor nova. */
  const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  function cloudy(x, y, seed, many) { let sum = 0, part = 0.5; for (let i = 0; i < many; i++) { sum += part * vnoise(x, y, seed + i * 17); const t = x; x = 1.62 * x + 1.18 * y + 5.3; y = 1.62 * y - 1.18 * t + 1.7; part *= 0.5; } return sum / (1 - 2 * part); }
  // borra um número só por quadradinho
  function soften(one, gw, gh, r) { const a = new Float32Array(gw * gh * 3); for (let g = 0; g < one.length; g++) a[g * 3] = one[g]; blur(a, gw, gh, r); return Float32Array.from(one, (_, g) => a[g * 3]); }
  // quanto uma cor se afasta da reta que vai da cor do céu, em m[o], ao branco
  function whiter(r, g, b, m, o) {
    const x = 255 - m[o], y = 255 - m[o + 1], z = 255 - m[o + 2], u = r - m[o], v = g - m[o + 1], w = b - m[o + 2], t = clamp01((u * x + v * y + w * z) / (x * x + y * y + z * z + 1));
    return Math.max(Math.abs(u - t * x), Math.abs(v - t * y), Math.abs(w - t * z));
  }
  // o plano, um por cor, que passa mais perto das cores do céu conhecido, sem as nuvens: [no meio, de lado a lado, de cima a baixo]
  function planeOf(known, cloud, a, gw, gh) {
    const M = Array.from({ length: 3 }, () => [0, 0, 0, 0, 0, 0]);
    for (let g = 0; g < known.length; g++) {
      if (!known[g] || cloud[g]) continue;
      const f = [1, (g % gw) / gw - 0.5, ((g / gw) | 0) / gh - 0.5];
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += f[i] * f[j]; for (let c = 0; c < 3; c++) M[i][3 + c] += f[i] * a[g * 3 + c]; }
    }
    M[1][1] += 0.004 * M[0][0] + 1e-6; M[2][2] += 0.004 * M[0][0] + 1e-6; M[0][0] += 1e-6;   // um céu estreito não diz para onde a cor vai
    for (let i = 0; i < 3; i++) { const v = M[i][i]; for (let j = 0; j < 6; j++) M[i][j] /= v; for (let l = 0; l < 3; l++) if (l !== i) { const t = M[l][i]; for (let j = 0; j < 6; j++) M[l][j] -= t * M[i][j]; } }
    return [0, 1, 2].map(c => M.map(row => row[3 + c]));
  }
  function skyOf(D, w, h, s) {
    const { a, gw, gh, cell } = tiled(D, w, h, Math.max(1, 4 * s)), n = gw * gh, sky = new Float32Array(n), mean = new Float32Array(n * 3), queue = new Int32Array(n);
    const far = (p, b, q) => Math.max(Math.abs(a[p * 3] - b[q * 3]), Math.abs(a[p * 3 + 1] - b[q * 3 + 1]), Math.abs(a[p * 3 + 2] - b[q * 3 + 2]));
    // as distâncias entre cores acompanham o contraste da foto: numa neblina, tudo é parecido
    const light = Float32Array.from({ length: n }, (_, g) => 0.2126 * a[g * 3] + 0.7152 * a[g * 3 + 1] + 0.0722 * a[g * 3 + 2]).sort(), k = Math.max(0.42, Math.min(1, (light[Math.floor(n * 0.98)] - light[Math.floor(n * 0.02)]) / 210));
    let end = 0;
    const take = (p, q) => { sky[p] = 1; for (let c = 0; c < 3; c++) mean[p * 3 + c] = q < 0 ? a[p * 3 + c] : mean[q * 3 + c] * 0.94 + a[p * 3 + c] * 0.06; queue[end++] = p; };
    for (let y = 0; y < Math.max(1, gh * 0.03); y++) for (let x = 0; x < gw; x++) { const p = y * gw + x; if (x + 1 < gw && y + 1 < gh && far(p, a, p + 1) < 9 * k && far(p, a, p + gw) < 9 * k) take(p, -1); }
    // um passo para o lado e, por cima de um fio, um pulo
    const steps = [[1, 0, 10, 26], [-1, 0, 10, 26], [0, 1, 10, 26], [0, -1, 10, 26], [0, 4, 8, 14], [4, 0, 8, 14], [-4, 0, 8, 14]];
    for (let i = 0; i < end; i++) {
      const p = queue[i], x = p % gw, y = (p / gw) | 0;
      for (const [dx, dy, near, whole] of steps) { const u = x + dx, v = y + dy, q = v * gw + u; if (u >= 0 && u < gw && v >= 0 && v < gh && !sky[q] && far(q, a, p) < near * k && far(q, mean, p) < whole * k) take(q, p); }
    }
    // o pedaço que ficou preso entre dois postes ou nos vãos de uma árvore, longe da beira de tudo, tem a cor do céu em volta
    if (end) {
      const near = Math.max(1, Math.round(gw * 0.06)), sum = soften(sky, gw, gh, near), hue = a.map((v, i) => v * sky[(i / 3) | 0]); blur(hue, gw, gh, near);
      for (let c = 0; c < hue.length; c++) hue[c] /= Math.max(1e-4, sum[(c / 3) | 0]);
      for (let g = 0; g < n; g++) if (!sky[g] && sum[g] > 0.12 && far(g, hue, g) < 13 * k) { sky[g] = 1; for (let c = 0; c < 3; c++) mean[g * 3 + c] = hue[g * 3 + c]; queue[end++] = g; }
    }
    /* num céu azul, as nuvens também são céu: o que vai, aos poucos, da cor dele ao branco */
    const cloud = new Float32Array(n);
    const clouds = from => {
      for (let i = from; i < end; i++) {
        const p = queue[i], x = p % gw, y = (p / gw) | 0, m = p * 3; if (mean[m + 2] - mean[m] < 28) continue;
        for (const [dx, dy] of steps.slice(0, 4)) {
          const u = x + dx, v = y + dy, q = v * gw + u; if (u < 0 || u >= gw || v < 0 || v >= gh || sky[q] || far(q, a, p) > 26) continue;
          if (whiter(a[q * 3], a[q * 3 + 1], a[q * 3 + 2], mean, m) < 17) { sky[q] = cloud[q] = 1; for (let c = 0; c < 3; c++) mean[q * 3 + c] = mean[m + c]; queue[end++] = q; }
        }
      }
    };
    clouds(0);
    // o que está debaixo de uma coisa larga, como um viaduto, não é céu
    const long = gh * 0.05, shade = () => {
      const under = new Float32Array(n);
      for (let x = 0; x < gw; x++) for (let y = 0, run = 0, shut = 0; y < gh; y++) { const p = y * gw + x; run = sky[p] ? 0 : run + 1; if (run > long) shut = 1; under[p] = shut; }
      return under;
    };
    /* o céu cercado, como o de dentro de uma roda-gigante ou o de trás de uma treliça, não encosta no de fora: é achado pela cor.
       A do céu aberto muda aos poucos pela foto, e dá para prever a que ele teria em cada ponto. Um pedaço dessa cor é céu se
       for grande e estiver perto do que já se sabe que é: a rua embaixo do viaduto pode ser da cor da neblina, mas está longe. */
    const sure = new Uint8Array(n), under0 = shade();
    let first = 0; for (let g = 0; g < n; g++) first += sky[g] && !under0[g] ? 1 : 0;
    if (first > n * 0.04) {
      const known = Uint8Array.from(sky, (v, g) => (v && !under0[g] ? 1 : 0)), hops = [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 3], [0, -3], [3, 0], [-3, 0]], guess = new Float32Array(n * 3), list = new Int32Array(n), tops = new Int32Array(gw), lefts = new Int32Array(gh), rights = new Int32Array(gh), was = end;
      for (let turn = 0, more = 1; more && turn < 5; turn++) {
        more = 0;
        const plane = planeOf(known, cloud, a, gw, gh), like = new Uint8Array(n), pale = new Float32Array(n);
        for (let g = 0; g < n; g++) {
          if (known[g]) continue;
          const o = g * 3, x = (g % gw) / gw - 0.5, y = ((g / gw) | 0) / gh - 0.5; let toward = 0, all = 0, most = 0, least = 255;
          for (let c = 0; c < 3; c++) { const v = guess[o + c] = Math.max(0, Math.min(250, plane[c][0] + plane[c][1] * x + plane[c][2] * y)), t = 255 - v; toward += (a[o + c] - v) * t; all += t * t; most = Math.max(most, v); least = Math.min(least, v); }
          // perto do horizonte, ele clareia. Um céu cinza tem a cor de muita coisa, e aí a conta é mais apertada
          const vivid = most - least > 28, t = Math.max(vivid ? -0.3 : -0.08, Math.min(vivid ? 0.4 : 0.08, toward / all)); let off = 0;
          for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(a[o + c] - guess[o + c] - t * (255 - guess[o + c])));
          if (off < (vivid ? 17 : 6 * k)) { like[g] = 1; pale[g] = vivid ? t : 0; }
        }
        // quantos quadradinhos há de cada ponto ao céu conhecido, para cima, para a esquerda e para a direita
        const up = new Float32Array(n), left = new Float32Array(n), right = new Float32Array(n);
        for (let y = 0; y < gh; y++) {
          for (let x = 0, g = y * gw; x < gw; x++, g++) { up[g] = known[g] ? 0 : y ? up[g - gw] + 1 : 1e6; left[g] = known[g] ? 0 : x ? left[g - 1] + 1 : 1e6; }
          for (let x = gw - 1, g = y * gw + x; x >= 0; x--, g--) right[g] = known[g] ? 0 : x < gw - 1 ? right[g + 1] + 1 : 1e6;
        }
        const seen = new Uint8Array(n);
        for (let g = 0; g < n; g++) {
          if (!like[g] || seen[g]) continue;
          let many = 0; seen[g] = 1; list[many++] = g; tops.fill(-1); lefts.fill(-1); rights.fill(-1);
          for (let i = 0; i < many; i++) {
            const p = list[i], x = p % gw, y = (p / gw) | 0;
            if (tops[x] < 0 || p < tops[x]) tops[x] = p; if (lefts[y] < 0 || p < lefts[y]) lefts[y] = p; if (p > rights[y]) rights[y] = p;
            for (const [dx, dy] of hops) { const u = x + dx, v = y + dy, q = v * gw + u; if (u >= 0 && u < gw && v >= 0 && v < gh && like[q] && !seen[q]) { seen[q] = 1; list[many++] = q; } }
          }
          // perto: em metade da largura dele, ou da altura, o que o separa do céu é estreito
          const near = (ends, gap) => { let all = 0, few = 0; for (const p of ends) if (p >= 0) { all++; if (gap[p] < gh * 0.15) few++; } return few >= all * 0.5; };
          if (many < n * 0.004 || !(near(tops, up) || near(lefts, left) || near(rights, right))) continue;
          more = 1;
          for (let i = 0; i < many; i++) {
            const q = list[i]; known[q] = sure[q] = 1; if (sky[q]) continue;
            sky[q] = 1; queue[end++] = q; cloud[q] = pale[q] > 0.2 ? 1 : 0; for (let c = 0; c < 3; c++) mean[q * 3 + c] = cloud[q] ? guess[q * 3 + c] : a[q * 3 + c];
          }
        }
      }
      clouds(was);
    }
    const under = shade(), roof = soften(under, gw, gh, Math.max(1, Math.round(gw * 0.05)));
    const hid = Uint8Array.from(sky, (v, g) => (v && !sure[g] && under[g] && roof[g] > 0.62 ? 1 : 0));
    /* mas o que está embaixo de uma copa que não vai de lado a lado é: chega-se lá, pelo lado, vindo do céu aberto, por
       uma passagem larga e sem mudar de cor. Dali se alcançam os vãos entre as folhas. */
    const room = soften(sky, gw, gh, Math.max(1, Math.round(gw * 0.012))), back = []; end = 0;
    for (let g = 0; g < n; g++) if (sky[g] && !hid[g] && room[g] > 0.93) queue[end++] = g;
    for (const [ways, open] of [[steps.slice(0, 4), 0.93], [[...steps, [0, -4, 8, 14]], 0]]) {
      if (!open) { end = 0; for (const g of back) queue[end++] = g; for (let g = 0; g < n; g++) if (sure[g]) queue[end++] = g; }
      for (let i = 0; i < end; i++) {
        const p = queue[i], x = p % gw, y = (p / gw) | 0;
        for (const [dx, dy, near, whole] of ways) { const u = x + dx, v = y + dy, q = v * gw + u; if (u >= 0 && u < gw && v >= 0 && v < gh && hid[q] && room[q] >= open && far(q, a, p) < near * k && far(q, mean, p) < whole * k) { hid[q] = 0; back.push(q); queue[end++] = q; } }
      }
    }
    end = 0; for (let g = 0; g < n; g++) { if (hid[g]) sky[g] = cloud[g] = 0; end += sky[g]; }
    if (end < n * 0.04) return null;
    // até onde ele desce, e a cor dele em volta de cada ponto
    let seen = 0, low = gh; for (let y = 0; y < gh && seen < end * 0.97; y++) { for (let x = 0; x < gw; x++) seen += sky[y * gw + x]; low = y + 1; }
    const tone = mean.map((v, i) => (cloud[(i / 3) | 0] ? v : a[i]) * sky[(i / 3) | 0]), r = Math.max(1, Math.round(gw * 0.05)), many = soften(sky, gw, gh, r); blur(tone, gw, gh, r);
    for (let g = 0; g < n; g++) for (let c = 0; c < 3; c++) tone[g * 3 + c] = many[g] > 1e-4 ? tone[g * 3 + c] / many[g] : -999;
    const near = Math.max(1, Math.round(gw * 0.012)), wide = soften(sky, gw, gh, near), white = soften(cloud, gw, gh, near);
    return { tone: { a: tone, gw, gh, cell }, wide: { a: Float32Array.from({ length: n * 3 }, (_, i) => Math.min(1, (i % 3 === 1 ? white : wide)[(i / 3) | 0] * 2.6)), gw, gh, cell }, low: low / gh, k };
  }
  function skyStage(D, w, h, s, P) {
    const seed = seedOf(P, "skySeed") + 3301, found = skyOf(D, w, h, s), top = rgbOf(P.skyTop), end = rgbOf(P.skyEnd), force = P.skyForce / 100;
    const sx = P.skyX / 100 * w, sy = P.skyY / 100 * h, R = Math.max(w, h);
    if (found) {
      const cell = Math.max(1, 2 * s), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), a = new Float32Array(gw * gh * 3), low = Math.max(0.15, found.low) * h, much = P.skyClouds / 100, k = 1 / Math.min(w, h), disc = 0.27 * Math.min(w, h);
      const dusk = top.map((v, c) => (v * 0.35 + end[c] * 0.65) * 0.86);
      for (let y = 0, o = 0; y < gh; y++) for (let x = 0; x < gw; x++, o += 3) {
        const px = (x + 0.5) * cell, py = (y + 0.5) * cell, v = Math.min(1, py / low), t = v ** 1.15;
        let color = [0, 1, 2].map(c => top[c] + (end[c] - top[c]) * t);
        if (P.skySun === "lines") {
          const d = Math.hypot(px - sx, py - sy) / disc, q = (py - sy) / disc, soft = 1.5 * cell / disc, gap = q < 0.05 ? 1 : smooth(-soft * 7.5, soft * 7.5, Math.abs((q * 7.5) % 1 - 0.5) < 0.5 ? (q * 7.5) % 1 - 0.12 - 0.5 * q : 0), on = smooth(1 + soft, 1 - soft, d) * gap;
          const g = 0.5 * Math.exp(-Math.max(0, d - 1) * 3.2), sun = [255, 236 - 150 * (q * 0.5 + 0.5), 92 + 90 * (q * 0.5 + 0.5)];
          color = color.map((c, i) => { const v = c + ([255, 90, 190][i] - c) * g; return v + (sun[i] - v) * on; });
        }
        if (much) {
          // em cima, fiapos; embaixo, nuvens fofas, que se juntam no horizonte
          const u = px * k * 2.6, z = py * k * 2.6, bend = cloudy(u * 0.7, z * 0.9, seed + 90, 3) - 0.5;
          const wisp = smooth(0.52, 0.86, cloudy(u * 0.55 + bend * 1.5 + z * 0.35, z * 3.4 + bend * 2.6, seed + 40, 5)) * (1 - 0.6 * v) * Math.min(1, much * 1.3);
          const puff = (X, Y) => { const n = cloudy(X + bend * 0.5, Y * 1.45, seed, 6), b = Math.abs(2 * vnoise(X * 4.2, Y * 5.2, seed + 7) - 1), b2 = Math.abs(2 * vnoise(X * 9.1, Y * 10.4, seed + 8) - 1); return n - 0.075 * b - 0.04 * b2; };
          const here = puff(u, z), edge = 0.66 - 0.2 * much - 0.13 * much * smooth(0.25, 0.95, v), full = smooth(edge, edge + 0.055, here);
          const lit = full ? clamp01(0.62 + (here - puff(u + 0.1 * Math.max(-1, Math.min(1, (sx - px) / w * 2.5)), z - 0.12)) * 4.2 - Math.max(0, here - edge - 0.12) * 1.1) : 0;
          for (let c = 0; c < 3; c++) { color[c] += (255 - color[c]) * wisp * 0.75; color[c] += (dusk[c] + (255 - dusk[c]) * lit - color[c]) * full; }
        }
        a[o] = color[0]; a[o + 1] = color[1]; a[o + 2] = color[2];
      }
      // três imagens pequenas lidas juntas, uma linha de cada vez
      const lines = [found.tone, found.wide].map(g => sampler(g, w, h)), paintRow = sampler({ a, gw, gh, cell }, w, h);
      for (let y = 0; y < h; y++) {
        const tone = lines[0](y), wide = lines[1](y), now = paintRow(y);
        for (let x = 0, o = y * w * 4, q = 0; x < w; x++, o += 4, q += 3) {
          const W = wide[q]; if (W < 0.004) continue;
          const d = Math.max(Math.abs(D[o] - tone[q]), Math.abs(D[o + 1] - tone[q + 1]), Math.abs(D[o + 2] - tone[q + 2])), e = wide[q + 1] > 0.02 ? d + (Math.min(d, whiter(D[o], D[o + 1], D[o + 2], tone, q)) - d) * wide[q + 1] : d, m = W * (1 - smooth(13 * found.k, 78 * found.k, e)) ** 1.3 * force;
          // na beira de uma coisa, o que sai do ponto é a parte do céu antigo que se misturou nele
          if (m > 0) for (let c = 0; c < 3; c++) D[o + c] += (now[q + c] - D[o + c] * m - tone[q + c] * (1 - m)) * m;
        }
      }
    }
    if (P.skySun === "sun") {
      // a luz direta na lente: o clarão, os raios e, do outro lado da foto, os reflexos dela
      const power = 0.35 + 0.65 * force, rays = Float32Array.from({ length: 720 }, (_, i) => vnoise(i / 9, 0.5, seed + 5) ** 3 * 0.7 + 0.5 * Math.abs(Math.cos(i * Math.PI / 240)) ** 60);
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
        const dx = x + 0.5 - sx, dy = y + 0.5 - sy, d = Math.hypot(dx, dy) / R; if (d > 0.8) continue;
        const at = (Math.atan2(dy, dx) / Math.PI + 1) * 359.99, i = at | 0, ray = rays[i] + (rays[(i + 1) % 720] - rays[i]) * (at - i);
        const l = Math.min(1, (1.5 * Math.exp(-((d * 21) ** 2)) + 0.5 * Math.exp(-d * 9) + ray * 0.75 * Math.exp(-d * 8.5)) * power) * (1 - d / 0.8);
        D[o] += (255 - D[o]) * l; D[o + 1] += (255 - D[o + 1]) * l * 0.985; D[o + 2] += (255 - D[o + 2]) * l * 0.93;
      }
      for (const [far, size, r, g, b, much, hollow] of [[0.45, 0.018, 150, 255, 190, 0.35, 0], [0.72, 0.045, 120, 220, 255, 0.17, 1], [1.05, 0.012, 255, 240, 170, 0.4, 0], [1.3, 0.03, 140, 255, 150, 0.2, 1], [1.62, 0.085, 120, 190, 255, 0.15, 1], [1.85, 0.022, 255, 170, 220, 0.24, 0]]) {
        const gx = sx + (w / 2 - sx) * far, gy = sy + (h / 2 - sy) * far, r0 = size * R;
        for (let y = Math.max(0, Math.floor(gy - r0)); y < Math.min(h, gy + r0); y++) for (let x = Math.max(0, Math.floor(gx - r0)); x < Math.min(w, gx + r0); x++) {
          const d = Math.hypot(x + 0.5 - gx, y + 0.5 - gy) / r0; if (d >= 1) continue;
          const l = much * power * (hollow ? 0.35 + 0.65 * d ** 5 : 1 - d * d * 0.6) * Math.min(1, (1 - d) * 9), o = (y * w + x) * 4;
          D[o] += (255 - D[o]) * l * r / 255; D[o + 1] += (255 - D[o + 1]) * l * g / 255; D[o + 2] += (255 - D[o + 2]) * l * b / 255;
        }
      }
    }
  }

  /* ---------- 3. água: a foto alagada, com o que está acima da linha refletido nela ----------
     Perto da linha, ela é espelho; para baixo, fica clara como a de uma piscina, com a luz
     desenhando no fundo. */
  function waterStage(S, D, w, h, s, P) {
    D.set(S);
    const seed = seedOf(P, "waterSeed") + 6007, wave = P.waterWave / 100, ink = rgbOf(P.waterInk), force = P.waterForce / 100, light = P.waterLight / 100, base = P.waterAt / 100 * h, turn = hash2(1, 2, seed) * 6.28, W = Math.min(w, h);
    const line = Float32Array.from({ length: w }, (_, x) => { const u = x / W; return base + W * wave * (0.017 * Math.sin(u * 5.1 + turn) + 0.009 * Math.sin(u * 12.7 + turn * 2.3) + 0.004 * Math.sin(u * 31 + turn * 3.1)); });
    const y0 = Math.max(0, Math.floor(base - W * 0.032)), room = Math.max(1, h - base);
    if (y0 >= h) return;
    // a luz no fundo, num desenho menor
    const cell = Math.max(1, 2 * s), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), a = new Float32Array(gw * gh * 3);
    if (light) for (let y = Math.floor(y0 / cell); y < gh; y++) for (let x = 0; x < gw; x++) {
      const t = Math.max(0, ((y + 0.5) * cell - base) / room), z = 1 / (0.22 + 0.78 * t), u = ((x + 0.5) * cell - w / 2) / W * z * 7 + turn, v = z * 5.5 + turn * 3;
      // a teia de luz de uma piscina: as divisas entre células, entortadas
      const bu = u + 0.55 * Math.sin(v * 1.3 + turn) + 0.25 * Math.sin(v * 3.1 + u), bv = v + 0.5 * Math.sin(u * 1.4 + turn * 2) + 0.25 * Math.sin(u * 2.9 - v), cu = Math.floor(bu), cv = Math.floor(bv);
      let f1 = 9, f2 = 9; for (let q = -1; q < 2; q++) for (let k = -1; k < 2; k++) { const d = Math.hypot(cu + k + hash2(cu + k, cv + q, seed) - bu, cv + q + hash2(cu + k, cv + q, seed + 1) - bv); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
      a[(y * gw + x) * 3] = (Math.exp(-(f2 - f1) * 17) + 0.3 * Math.exp(-(f2 - f1) * 3.2)) * (0.35 + 0.9 * vnoise(u * 0.6, v * 0.6, seed + 2)) * smooth(0.02, 0.45, t);
    }
    const lit = sampler({ a, gw, gh, cell }, w, h);
    for (let y = y0; y < h; y++) {
      const shine = light ? lit(y) : null;
      for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
        const deep = y + 0.5 - line[x]; if (deep < 0) continue;
        const t = Math.min(1, deep / room), z = 1 / (0.05 + t), u = x / W;
        const r = wave * (Math.sin(z * 9 + u * 9 * z ** 0.4 + turn) * 0.55 + Math.sin(z * 23 - u * 17 * z ** 0.4 + turn * 2) * 0.3 + Math.sin(z * 41 + u * 31 * z ** 0.35) * 0.15), grow = W * (0.006 + 0.05 * t);
        const px = Math.max(0, Math.min(w - 1, Math.round(x + r * grow * 0.8))), py = Math.max(0, Math.min(Math.ceil(base), Math.round(line[x] - deep * 0.95 + r * grow))), q = (py * w + px) * 4;
        const clear = (0.3 + 0.42 * smooth(0, 0.8, t)) * force, c0 = shine ? shine[x * 3] * light : 0, glint = Math.max(0, r) ** 2 * 0.35 * (1 - t), rim = Math.exp(-((deep / (W * 0.0035)) ** 2)) * 0.75, shade = 1 - 0.38 * Math.exp(-(((deep - W * 0.012) / (W * 0.009)) ** 2));
        for (let c = 0; c < 3; c++) { let v = S[q + c]; v += (ink[c] - v) * clear; v *= shade; v += (255 - v) * Math.min(1, c0 * 0.8 + glint + rim); D[o + c] = S[o + c] + (v - S[o + c]) * Math.min(1, force * 1.6) * Math.min(1, deep / s); }
      }
    }
  }

  /* ---------- 4. cor falsa: o medidor de exposição das câmeras ----------
     Cada faixa de brilho ganha uma cor chapada: roxo e azul no escuro, verde no meio, rosa
     um pouco acima, amarelo e vermelho no que estoura. Entre elas fica um cinza liso, ou a
     foto. As cores são as do Expert RAW, da Samsung. Cada faixa vai do seu tamanho mais
     estreito (falseWide em 0) até encostar nas vizinhas (em 100), quando some o que há entre elas. */
  const FALSE = [      // cor, onde a faixa começa e acaba na mais estreita e na mais larga, em % do brilho
    [[200, 46, 250], 0, 3, 0, 10], [[28, 8, 112], 3, 6, 10, 25], [[21, 255, 33], 38, 42, 25, 48],
    [[230, 155, 205], 55, 58, 48, 70], [[255, 255, 30], 94, 97, 70, 88], [[255, 32, 24], 97, 101, 88, 101]
  ];
  // o que cada brilho de 0 a 255 vira; null é o que fica entre as faixas
  function falseTable(P) {
    const wide = P.falseWide / 100, bands = FALSE.map(([ink, a, b, A, B]) => [shifted(ink, P.falseHue / 360), a + (A - a) * wide, b + (B - b) * wide]);
    return Array.from({ length: 256 }, (_, v) => {
      const at = v / 2.55, hit = bands.find(([, from, to]) => at >= from && at < to);
      return hit ? hit[0] : P.falseRest === "photo" ? null : Array(3).fill(at < bands[2][1] ? 57 : at < bands[3][1] ? 128 : 195);
    });
  }
  function falseStage(D, w, h, s, P) {
    const { a, gw, gh, col, row } = tiled(D, w, h, Math.max(1, P.falseSize * s)), table = falseTable(P), seed = seedOf(P, "falseSeed") + 4483, loud = P.falseNoise * 0.6, shift = P.falseShift * 2.55, force = P.falseForce / 100;
    for (let y = 0, q = 0; y < gh; y++) for (let x = 0; x < gw; x++, q += 3) {
      // a soma de dois sorteios quase sempre cai perto do zero: só a beirada das faixas se esfarela
      const Y = 0.2126 * a[q] + 0.7152 * a[q + 1] + 0.0722 * a[q + 2] + shift + (hash2(x, y, seed) + hash2(x, y, seed + 1) - 1) * loud, ink = table[Math.max(0, Math.min(255, Math.round(Y)))];
      if (ink) { a[q] = ink[0]; a[q + 1] = ink[1]; a[q + 2] = ink[2]; }
    }
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const q = (row[y] + col[x]) * 3; for (let c = 0; c < 3; c++) D[o + c] += (a[q + c] - D[o + c]) * force; }
  }

  /* ---------- 5. pixel sorting: ordena por brilho os trechos dentro da faixa ----------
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

  /* ---------- 6. erro de bits: os fios que levam as cores, ligados errado ----------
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

  /* ---------- 7. circuit bending: a câmera com um fio solto na cor ----------
     Uma câmera barata manda o brilho por um lado e a cor por outro, em dois números: quanto
     há de azul (U) e quanto há de vermelho (V), com o zero no meio. Quando o fio que diz o
     lado do zero falha, o cinza vira a cor mais forte que existe, e o ruído, que quase não
     se via, pula entre verde, azul, vermelho e magenta. O brilho chega certo, e por isso a
     foto continua ali. bendGain é quanto a cor cresce antes de dar a volta.
     O resto foi medido em vídeos de uma câmera assim. Com os fios da cor
     cortados ("cut"), U e V param perto do zero deles, e tudo fica verde. E bendRings é em
     quantas faixas o brilho se parte: a primeira metade de cada uma chega certa, e na outra
     o bit que mais pesa vira e desvira, o que desenha curvas de nível onde a luz muda aos poucos. Nela, a
     cor é igualmente forte no escuro, e o preto vira verde-escuro: é bendDark em 100. */
  const lap = v => v - 256 * Math.floor((v + 128) / 256);
  function rings(Y, many) {
    const v = Math.min(255.9, Y * 1.06) / 256 * many, t = Math.floor(v), f = v - t, flip = f >= 0.5 && Math.floor(f * 8) % 2;
    return Math.max(0, ((flip ? (t + (many >> 1)) % many : t) + Math.min(0, f - 0.5) * 0.7) * 255 / (many - 1));
  }
  function bendStage(D, w, h, s, P) {
    const { a, gw, gh, col, row } = tiled(D, w, h, Math.max(1, P.bendSize * s)), n = gw * gh, seed = seedOf(P, "bendSeed") + 6151;
    const tones = new Uint32Array(256), blues = new Uint32Array(512), reds = new Uint32Array(512);
    for (let q = 0; q < a.length; q += 3) {
      const r = a[q], g = a[q + 1], b = a[q + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b;
      a[q] = Y; a[q + 1] = (b - Y) * 0.564; a[q + 2] = (r - Y) * 0.713;
      tones[Y | 0]++; blues[Math.floor(a[q + 1] * 2) + 256]++; reds[Math.floor(a[q + 2] * 2) + 256]++;
    }
    const rank = (list, part) => { let k = 0; for (let seen = list[0]; seen <= part * n && k < list.length - 1;) seen += list[++k]; return k; };
    // como a câmera faz sozinha: a cor mais comum conta como cinza, e o brilho se estica um pouco
    const midU = (rank(blues, 0.5) - 256) / 2 + 0.25, midV = (rank(reds, 0.5) - 256) / 2 + 0.25, dark = rank(tones, 0.02) * 0.7, wide = Math.max(70, 255 - (255 - rank(tones, 0.98)) * 0.7 - dark);
    const flipU = P.bendWire !== "red" ? 128 : 0, flipV = P.bendWire !== "blue" ? 128 : 0, cut = P.bendWire === "cut", many = P.bendRings && Math.max(2, P.bendRings), loud = P.bendNoise * 0.4, lean = (100 - P.bendMix) * 0.14, turn = P.bendHue * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn), force = P.bendForce / 100;
    for (let y = 0, q = 0; y < gh; y++) for (let x = 0; x < gw; x++, q += 3) {
      // o ruído vem em pontos soltos e em grumos, e as manchas dizem que cor ganha em cada canto
      const grit = k => (hash2(x, y, seed + k) + hash2(x >> 1, y >> 1, seed + k + 50) - 1) * loud, stain = k => lean + (vnoise(x / 26, y / 26, seed + k) - 0.5) * 12;
      const seen = Math.max(0, Math.min(255, (a[q] - dark) * 255 / wide + grit(3) * (many ? 0.25 : 0.6))), Y = many ? rings(seen, many) : seen, dim = 1.25 * Math.min(1, 0.1 + Y / 130), full = dim + (1 - dim) * P.bendDark / 100;
      const blown = many && seen * 1.06 >= 255;      // no vídeo, o branco estourado não tem cor nem ruído: fica liso
      const u = cut ? -126 : blown ? -flipU * full : lap((a[q + 1] - midU) * P.bendGain + grit(1) + stain(7) + flipU) * full, v = cut ? -95 : blown ? -flipV * full : lap((a[q + 2] - midV) * P.bendGain + grit(2) + stain(8) + flipV) * full, U = u * cos - v * sin, V = u * sin + v * cos;
      a[q] = Y + 1.402 * V; a[q + 1] = Y - 0.344 * U - 0.714 * V; a[q + 2] = Y + 1.772 * U;
    }
    const shade = 1 - P.bendLines / 100;
    for (let y = 0, o = 0; y < h; y++) {
      const lit = ((y / s) | 0) % 4 > 1 ? shade : 1;      // as linhas finas da tela dela
      for (let x = 0; x < w; x++, o += 4) { const q = (row[y] + col[x]) * 3; for (let c = 0; c < 3; c++) D[o + c] += (Math.max(0, Math.min(255, a[q + c])) * lit - D[o + c]) * force; }
    }
  }

  /* ---------- 8. datamosh: blocos arrastados por um campo de vetores ---------- */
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

  /* ---------- 9. blocos corrompidos, como um JPEG quebrado ---------- */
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

  /* ---------- 10. sincronia: faixas de linhas deslocadas, R e B desalinhados ---------- */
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

  /* ---------- 11. arrasto: cada coluna repete um pixel até o fim ----------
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

  /* ---------- 12. eco: a foto dentro dela mesma, como uma câmera filmando a própria TV ----------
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

  /* ---------- 13. separação RGB: cada cor vai para um lado ----------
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

  /* ---------- 14. onda: as linhas entortam, como num sinal com interferência ----------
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

  /* ---------- 15. lente: a foto estufa no meio, e os cantos somem ----------
     A curva é a de um olho de peixe que enche o quadro: os cantos ficam no lugar, e nada
     de fora da foto aparece. */
  const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  function lensStage(S, D, w, h, s, P) {
    const [x0, y0, x1, y1] = P.crtArea || [0, 0, 1, 1], cx = (x0 + x1) * w / 2, cy = (y0 + y1) * h / 2, rx = Math.max(1, (x1 - x0) * w / 2), ry = Math.max(1, (y1 - y0) * h / 2);
    const bend = P.lensBend / 100 * 1.25, far = Math.tan(bend) || 1, dark = P.lensDark / 100, ink = P.lensInk === "white" ? 255 : 0, R = Math.hypot(rx, ry);
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, r = Math.hypot(dx, dy) / R, k = bend && r > 1e-6 && r < 1 ? Math.tan(r * bend) / far / r : bend && r < 1 ? bend / far : 1;
      const u = Math.max(0, Math.min(w - 1.001, cx + dx * k - 0.5)), v = Math.max(0, Math.min(h - 1.001, cy + dy * k - 0.5)), i = Math.max(0, u | 0), j = Math.max(0, v | 0), f = Math.max(0, u - i), g = Math.max(0, v - j);
      const a = (j * w + i) * 4, b = i + 1 < w ? a + 4 : a, down = j + 1 < h ? w * 4 : 0, e = (dx * dx / rx / rx + dy * dy / ry / ry) / 2, gone = dark * Math.min(1, e * e * 0.55 + e * 0.6);
      for (let c = 0; c < 3; c++) {
        const top = S[a + c] + (S[b + c] - S[a + c]) * f, low = S[a + down + c] + (S[b + down + c] - S[a + down + c]) * f, now = top + (low - top) * g;
        D[o + c] = now + (ink - now) * gone;
      }
      D[o + 3] = 255;
    }
  }

  /* ---------- 16. degradê: duas cores, de um lado ao outro da foto ----------
     "tint" troca a cor e guarda o brilho; "light" clareia; "over" escurece o escuro e
     clareia o claro. */
  function washStage(D, w, h, s, P) {
    const a = P.washAngle * Math.PI / 180, dx = Math.cos(a), dy = -Math.sin(a), long = Math.abs(dx) * w + Math.abs(dy) * h, A = rgbOf(P.washTop), B = rgbOf(P.washEnd), force = P.washForce / 100, N = 1023, way = P.washWay;
    const line = new Float32Array((N + 1) * 3);
    for (let i = 0; i <= N; i++) { const t = i / N, k = t * t * (3 - 2 * t); for (let c = 0; c < 3; c++) line[i * 3 + c] = A[c] + (B[c] - A[c]) * k; }
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      const q = Math.round(clamp01(((x + 0.5 - w / 2) * dx + (y + 0.5 - h / 2) * dy) / long + 0.5) * N) * 3, Y = 0.2126 * D[o] + 0.7152 * D[o + 1] + 0.0722 * D[o + 2];
      const L = 0.2126 * line[q] + 0.7152 * line[q + 1] + 0.0722 * line[q + 2];
      for (let c = 0; c < 3; c++) {
        const v = D[o + c], ink = line[q + c];
        // tingir: do preto até a cor e, dali para cima, até o branco
        const now = way === "tint" ? (Y < L ? ink * Y / L : L > 254 ? Y : ink + (255 - ink) * (Y - L) / (255 - L)) : way === "light" ? v + ink - v * ink / 255 : v < 128 ? 2 * v * ink / 255 : 255 - 2 * (255 - v) * (255 - ink) / 255;
        D[o + c] = v + (now - v) * force;
      }
    }
  }

  // lê uma imagem de gw × gh trios de cores, aos poucos entre um e outro: devolve uma função que dá a linha y inteira, em trios
  function sampler({ a, gw, gh, cell }, w, h) {
    const at = (i, many) => { const v = Math.max(0, Math.min(many - 1, (i + 0.5) / cell - 0.5)), k = Math.floor(v); return [k, Math.min(many - 1, k + 1), v - k]; };
    const X = Array.from({ length: w }, (_, i) => at(i, gw)), i0 = Int32Array.from(X, v => v[0] * 3), i1 = Int32Array.from(X, v => v[1] * 3), fx = Float32Array.from(X, v => v[2]), row = new Float32Array(gw * 3), out = new Float64Array(w * 3);      // float64: as contas saem iguais às de antes, até o último ponto
    return y => {
      const [j0, j1, g] = at(y, gh);
      for (let i = 0; i < row.length; i++) row[i] = a[j0 * gw * 3 + i] * (1 - g) + a[j1 * gw * 3 + i] * g;
      for (let x = 0, o = 0; x < w; x++, o += 3) { const p = i0[x], q = i1[x], f = fx[x]; out[o] = row[p] + (row[q] - row[p]) * f; out[o + 1] = row[p + 1] + (row[q + 1] - row[p + 1]) * f; out[o + 2] = row[p + 2] + (row[q + 2] - row[p + 2]) * f; }
      return out;
    };
  }
  // a mesma leitura na foto inteira: use(ponto, r, g, b)
  function spread(small, w, h, use) {
    const line = sampler(small, w, h);
    for (let y = 0; y < h; y++) { const row = line(y); for (let x = 0, o = y * w * 4, q = 0; x < w; x++, o += 4, q += 3) use(o, row[q], row[q + 1], row[q + 2]); }
  }

  /* ---------- 17. brilho difuso: a luz das partes claras vaza em volta ---------- */
  function hazeStage(D, w, h, s, P) {
    const size = P.hazeSize * s, small = tiled(D, w, h, Math.max(1, size / 5)), { a, gw, gh, cell } = small, from = P.hazeFrom / 100 * 255, tint = P.hazeTint / 100, ink = rgbOf(P.hazeInk), force = P.hazeForce / 100;
    for (let q = 0; q < a.length; q += 3) {
      const Y = 0.2126 * a[q] + 0.7152 * a[q + 1] + 0.0722 * a[q + 2], k = Math.max(0, Math.min(1, (Y - from) / (255 - from) * 1.6)) ** (from ? 1 : 0.6);
      for (let c = 0; c < 3; c++) { const v = a[q + c]; a[q + c] = (v + (ink[c] * Y / 255 - v) * tint) * k * force; }
    }
    blur(a, gw, gh, Math.max(1, Math.round(size / cell / 1.6)));
    spread(small, w, h, (o, r, g, b) => { D[o] += r * (1 - D[o] / 255); D[o + 1] += g * (1 - D[o + 1] / 255); D[o + 2] += b * (1 - D[o + 2] / 255); });
  }

  /* ---------- 18. enfeites: desenhos soltos por cima da foto ----------
     SHAPES: quanto um ponto está para dentro do desenho, de raio 1; fora dele, negativo. É
     em partes do raio, para a borda sair lisa em qualquer tamanho. */
  const SHAPES = {
    spark: (u, v) => { const d = Math.hypot(u, v), a = Math.sqrt(Math.abs(u)) + Math.sqrt(Math.abs(v)); return d < 1e-4 ? 0.1 : (d / a ** 2 - d) * 0.45; },
    star(u, v) {
      const turn = 2 * Math.PI / 5, a = Math.abs(((Math.atan2(u, -v) % turn) + 1.5 * turn) % turn - turn / 2), d = Math.hypot(u, v), x = d * Math.cos(a), y = d * Math.sin(a);
      // a aresta vai de uma ponta, em (1, 0), ao canto de dentro
      const ix = 0.45 * Math.cos(turn / 2), iy = 0.45 * Math.sin(turn / 2), n = Math.hypot(iy, 1 - ix);
      return (iy * (1 - x) - (1 - ix) * y) / n;
    },
    heart(u, v) {
      const x = Math.abs(u) * 0.62, y = 0.62 - v * 0.62;
      if (x + y > 1) return (0.3536 - Math.hypot(x - 0.25, y - 0.75)) * 1.6;
      const m = 0.5 * Math.max(x + y, 0), d = Math.sqrt(Math.min(x * x + (y - 1) ** 2, (x - m) ** 2 + (y - m) ** 2));
      return -d * Math.sign(x - y) * 1.6;
    },
    flower: (u, v) => Math.min((0.66 + 0.34 * Math.cos(5 * Math.atan2(v, u)) - Math.hypot(u, v)) * 0.6, Math.hypot(u, v) - 0.2),
    ring: (u, v) => { const d = Math.hypot(u, v); return Math.max(0.09 - Math.abs(d - 0.9), 0.05 - Math.abs(d - 0.66), 0.42 - d); },
    // pontas afiadas e um aro no meio
    cross: (u, v) => { const t = v + 0.32; return Math.max(0.15 * (1 - Math.abs(t) / (t < 0 ? 0.68 : 1.32)) - Math.abs(u), 0.15 * (1 - Math.abs(u) / 0.62) - Math.abs(t), 0.035 - Math.abs(Math.hypot(u, t) - 0.27)); },
    eye: (u, v) => 1.25 - Math.max(Math.hypot(u, v - 0.75), Math.hypot(u, v + 0.75)),
    disc: (u, v) => 1 - Math.hypot(u, v)
  };
  const PUFFS = [[-0.55, 0.12, 0.34], [-0.2, -0.12, 0.42], [0.22, -0.05, 0.4], [0.6, 0.14, 0.3], [0, 0.2, 0.36]];
  // o lugar, o tamanho e a cor de cada um: x e y de 0 a 1, r em px da pré-visualização
  function decos(P, ratio) {
    const seed = seedOf(P, "decoSeed") + 9173, list = [], ink = rgbOf(P.decoInk), most = Math.max(...ink), least = Math.min(...ink), vary = P.decoVary / 100;
    for (let i = 0; i < P.decoMany; i++) {
      let best = null;
      // de alguns lugares sorteados, o mais longe dos outros
      for (let k = 0; k < 6; k++) { const x = hash2(i * 8 + k, 1, seed), y = hash2(i * 8 + k, 2, seed), far = Math.min(9, ...list.map(p => Math.hypot(p.x - x, (p.y - y) * ratio))); if (!best || far > best.far) best = { x, y, far }; }
      const luck = hash2(i, 3, seed), r = P.decoSize / 2 * (1 - 0.85 * vary * luck) * (1 + 0.6 * vary * (hash2(i, 4, seed) > 0.8 ? 1 : 0)), turn = (hash2(i, 5, seed) - 0.5) * 0.9;
      let color = ink;
      if (P.decoHues && most > least) {
        const [R, G, B] = ink, c = most - least, hue = (most === R ? (G - B) / c + 6 : most === G ? (B - R) / c + 2 : (R - G) / c + 4) / 6 + (hash2(i, 6, seed) - 0.5) * P.decoHues / 100;
        color = hueColor(hue, 1).map(v => least + v * c);
      }
      list.push({ x: best.x, y: best.y, r, turn, color });
    }
    return list;
  }
  function decoStage(D, w, h, s, P) {
    if (LOOKS[P.decoKind]) { LOOKS[P.decoKind](D, w, h, s, P, seedOf(P, "decoSeed") + 9173); return; }
    const kind = P.decoKind, shape = SHAPES[kind] || SHAPES.disc, force = P.decoForce / 100, glow = P.decoGlow / 100, still = ["spark", "bubble", "light", "ring", "cloud", "eye"].includes(kind), wide = glow ? 2.4 : 1.1;
    for (const { x: px, y: py, r: size, turn, color } of decos(P, h / w)) {
      const r = Math.max(0.5, size * s), cx = px * w, cy = py * h, co = still ? 1 : Math.cos(turn), si = still ? 0 : Math.sin(turn), dark = color.map(v => v * 0.25);
      for (let y = Math.max(0, Math.floor(cy - r * wide)); y < Math.min(h, cy + r * wide); y++) for (let x = Math.max(0, Math.floor(cx - r * wide)); x < Math.min(w, cx + r * wide); x++) {
        const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r, u = dx * co + dy * si, v = dy * co - dx * si, d = Math.hypot(u, v), o = (y * w + x) * 4;
        // a: quanto o desenho cobre; lit: quanto branco há nele; halo: a luz em volta, que só clareia
        let a = 0, lit = 0, ink = color;
        const halo = glow && d < 2.4 ? glow * 0.55 * Math.exp(-d * d * 1.3) * (1 - d / 2.4) : 0;
        if (kind === "cloud") { let sum = 0; for (const [a0, b0, c0] of PUFFS) sum += Math.exp(-((u - a0) ** 2 + (v - b0) ** 2) / (c0 * c0 * 0.55)); a = Math.max(0, Math.min(1, sum * 1.15 - 0.25)) * 0.92; }
        else {
          const g = shape(u, v), edge = clamp01(0.5 + g * r);
          if (kind === "light") { a = edge * (0.4 + 0.4 * d ** 8); lit = 0.35; }
          else if (kind === "bubble") {
            // casca fina, um reflexo em cima, à esquerda, e outro menor do lado oposto
            const top = Math.exp(-((u + 0.38) ** 2 * 7 + (v + 0.5) ** 2 * 22)), low = clamp01(1 - Math.abs(d - 0.8) * 9) * clamp01((u + v) * 1.1 - 0.75);
            a = edge * Math.min(1, 0.1 + 0.62 * d ** 7 + 0.9 * top + 0.5 * low); lit = Math.min(1, 1.3 * top + 0.8 * low + 0.3 * d ** 14);
          } else if (kind === "eye") { a = edge; if (d < 0.46) { ink = dark; lit = d < 0.44 && Math.hypot(u + 0.14, v + 0.14) < 0.1 ? 1 : 0; if (d < 0.24 && !lit) ink = [0, 0, 0]; } else if (g < 0.07) ink = [0, 0, 0]; }
          else { a = edge; if (kind === "spark") lit = clamp01(1 - d * 2.2); }
        }
        a *= force;
        if (a > 0 || halo > 0.002) for (let c = 0; c < 3; c++) { let v1 = D[o + c]; v1 += (255 - v1) * color[c] / 255 * halo * force; D[o + c] = v1 + (ink[c] + (255 - ink[c]) * lit - v1) * a; }
      }
    }
  }

  /* Os desenhos de cima são os da 1.13, e ficam aqui para as edições daquela época abrirem
     iguais. Os de agora partem da própria foto: "glint" acende onde ela brilha, "glass" e
     "drop" entortam o que está atrás, "bokeh" pega as cores dela e "ribbon" são fitas de luz. */
  const LOOKS = {
    glint(D, w, h, s, P, seed) {
      const { a, gw, gh, cell } = tiled(D, w, h, Math.max(1, 6 * s)), Y = Float32Array.from({ length: gw * gh }, (_, g) => 0.2126 * a[g * 3] + 0.7152 * a[g * 3 + 1] + 0.0722 * a[g * 3 + 2]), around = soften(Y, gw, gh, Math.max(1, Math.round(gw * 0.02)));
      const score = Y.map((v, g) => (Math.max(0, v - around[g]) * 2.2 + v * 0.3) * (0.55 + 0.45 * hash2(g % gw, (g / gw) | 0, seed))), order = Array.from(score.keys()).filter(g => Y[g] > 60).sort((p, q) => score[q] - score[p]).slice(0, 4000), list = [], gap = Math.max(P.decoSize * s * 0.55 / cell, gw * 0.05), ink = rgbOf(P.decoInk);
      for (const g of order) { const x = g % gw, y = (g / gw) | 0; if (list.length >= P.decoMany) break; if (list.every(p => Math.hypot(p[0] - x, p[1] - y) > gap)) list.push([x, y]); }
      list.forEach(([gx, gy], i) => {
        const r = P.decoSize / 2 * s * (1 - P.decoVary / 100 * 0.8 * hash2(i, 3, seed) ** 0.7), cx = (gx + 0.5) * cell, cy = (gy + 0.5) * cell, tilt = 0.12, co = Math.cos(tilt), si = Math.sin(tilt), force = P.decoForce / 100, halo = P.decoGlow / 100, thin = Math.max(0.017, 0.8 / r);
        for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x++) {
          const dx = (x + 0.5 - cx) / r, dy = (y + 0.5 - cy) / r, u = Math.abs(dx * co + dy * si), v = Math.abs(dy * co - dx * si), d = Math.hypot(u, v); if (d >= 1) continue;
          const p = Math.abs(u - v) * 0.7071, q = (u + v) * 0.7071, ray = (l, n) => Math.max(0, 1 - l) ** 2.2 * Math.exp(-((n / (thin * (1.5 - l))) ** 2));
          const l = Math.min(1, (ray(u, v) + ray(v * 1.15, u) + 0.4 * ray(q * 2.1, p) + 1.6 * Math.exp(-((d * 13) ** 2)) + halo * 0.55 * Math.exp(-d * 5.5) * (1 - d)) * force), white = Math.exp(-d * 6), o = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) D[o + c] += (255 - D[o + c]) * l * (ink[c] + (255 - ink[c]) * white) / 255;
        }
      });
    },
    glass(D, w, h, s, P, seed) { balls(D, w, h, s, P, seed, false); },
    drop(D, w, h, s, P, seed) { balls(D, w, h, s, P, seed, true); },
    bokeh(D, w, h, s, P, seed) { lights(D, w, h, s, P, seed, null); },
    hearts(D, w, h, s, P, seed) { lights(D, w, h, s, P, seed, SHAPES.heart); },
    stars(D, w, h, s, P, seed) { lights(D, w, h, s, P, seed, SHAPES.star); },
    gaze(D, w, h, s, P, seed) {
      const ink = rgbOf(P.decoInk), force = P.decoForce / 100, list = [];
      for (let i = 0; i < P.decoMany; i++) {
        const r = P.decoSize / 2 * s * (1 - P.decoVary / 100 * 0.75 * (i ? hash2(i, 3, seed) : 0)), in01 = (v, edge) => edge + v * (1 - 2 * edge);
        let best = null;
        for (let k = 0; k < 12; k++) { const x = in01(hash2(i * 13 + k, 1, seed), Math.min(0.5, r / w)) * w, y = in01(hash2(i * 13 + k, 2, seed), Math.min(0.5, r * 0.7 / h)) * h, free = Math.min(w, ...list.map(p => Math.hypot(p.x - x, p.y - y) - p.r - r)); if (!best || free > best.free) best = { x, y, r, free }; }
        list.push(best);
      }
      const upper = u => -0.5 * Math.max(0, 1 - Math.abs(u) ** 2.1) ** 0.85 + 0.05 * u, lower = u => 0.31 * Math.max(0, 1 - Math.abs(u) ** 2.3) + 0.05 * u;
      list.forEach(({ x: cx, y: cy, r }, i) => {
        const side = hash2(i, 5, seed) < 0.5 ? -1 : 1, tilt = (hash2(i, 6, seed) - 0.5) * 0.3, co = Math.cos(tilt), si = Math.sin(tilt), ix = (hash2(i, 7, seed) - 0.5) * 0.3, iy = -0.07 + (hash2(i, 8, seed) - 0.5) * 0.08, aa = 1 / r;
        for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r * 1.25)); x < Math.min(w, cx + r * 1.25); x++) {
          const a = (x + 0.5 - cx) / r, b = (y + 0.5 - cy) / r, u = (a * co + b * si) * side, v = b * co - a * si, U = Math.max(-1, Math.min(1, u)), top = upper(U), low = lower(U), o = (y * w + x) * 4;
          const inside = Math.abs(u) < 1 ? smooth(-aa, aa, Math.min(v - top, low - v)) : 0;
          let c0 = 0, c1 = 0, c2 = 0, cover = 0;
          if (inside > 0) {
            // o branco nunca é branco: escurece nos cantos e na sombra da pálpebra, com um pouco de vermelho
            const shade = (1 - 0.5 * Math.abs(u) ** 3) * (0.42 + 0.58 * smooth(0, 0.24, v - top)) * (0.8 + 0.2 * smooth(0, 0.1, low - v)), vein = Math.max(0, 1 - Math.abs(vnoise(u * 9 + v * 4, v * 22, seed + i) - 0.5) * 16) * smooth(0.4, 0.95, Math.abs(u)) * 0.22;
            c0 = 236 * shade; c1 = 230 * shade * (1 - vein); c2 = 226 * shade * (1 - vein);
            const dx = u - ix * side, dy = v - iy, d = Math.hypot(dx, dy) / 0.36;
            if (d < 1.08) {
              const ang = Math.atan2(dy, dx), m = 1 - smooth(0.94, 1.06, d), turn = ang + 7, fiber = 0.55 * vnoise(turn * 13, d * 2.2, seed + 3) + 0.45 * vnoise(turn * 31, d * 3.5, seed + 4), bowl = 0.55 + 0.75 * smooth(-0.6, 0.9, dy / 0.36);
              const l = (0.3 + 0.95 * fiber) * bowl * (1 - 0.72 * smooth(0.72, 1, d)) * (0.55 + 0.45 * smooth(0, 0.2, v - top)), warm = 0.4 * (1 - smooth(0.36, 0.62, d)), dark = smooth(0.4, 0.44, d + 0.02 * fiber);
              const iris = [ink[0] * (1 - warm) + 190 * warm, ink[1] * (1 - warm) + 140 * warm, ink[2] * (1 - warm) + 80 * warm].map(n => n * l * dark + 5 * (1 - dark));
              c0 += (iris[0] - c0) * m; c1 += (iris[1] - c1) * m; c2 += (iris[2] - c2) * m;
              const wx = dx * side + 0.12, wy = dy + 0.13, shine = smooth(0.065, 0.045, Math.max(Math.abs(wx + wy * 0.2), Math.abs(wy) * 0.8)) * 0.95 + 0.4 * smooth(0.05, 0.02, Math.hypot(dx * side - 0.13, dy - 0.15));
              c0 += (255 - c0) * Math.min(1, shine); c1 += (255 - c1) * Math.min(1, shine); c2 += (255 - c2) * Math.min(1, shine);
            }
            cover = inside;
          }
          // o contorno das pálpebras e os cílios, que se abrem em leque
          const e = Math.abs(u) < 1.02 ? Math.max(smooth(0.055 + aa, 0.012, Math.abs(v - top + 0.018) / (0.5 + 0.6 * smooth(-1, 0.6, u))), 0.55 * smooth(0.022 + aa, 0, Math.abs(v - low))) : 0;
          let lash = 0;
          for (const [edge, dir, long, many] of [[top, -1, 0.26, 33], [low, 1, 0.11, 23]]) {
            const out = (v - edge) * dir; if (out < -0.01 || out > long * 1.2) continue;
            const root = u / (1 + out * 1.1) - out * out * 1.6 * Math.sign(u + 0.15), n = Math.floor((root + 1) * many / 2), jit = hash2(n, 21 + dir, seed + i), len = long * (0.55 + 0.45 * jit) * smooth(-1.02, -0.3, root) * (0.75 + 0.35 * smooth(0, 0.8, root)), at = Math.abs((root + 1) * many / 2 - n - 0.5 - (jit - 0.5) * 0.4) * 2 / many;
            if (Math.abs(root) < 1 && len > 0) { const edgeOf = Math.abs(root) < 1 ? out / len : 2; if (edgeOf < 1) lash = Math.max(lash, smooth(0.013 * (1 - edgeOf) + 0.002 + aa, 0.004 * (1 - edgeOf), at)); }
          }
          const crease = Math.abs(u) < 0.96 ? 0.5 * smooth(0.035 + aa, 0, Math.abs(v - top + 0.07 + 0.07 * (1 - u * u))) * (1 - Math.abs(u) ** 4) : 0, line = Math.max(e, lash * 0.92, crease * (1 - inside));
          c0 = c0 * (1 - line) + 14 * line; c1 = c1 * (1 - line) + 10 * line; c2 = c2 * (1 - line) + 10 * line;
          cover = Math.max(cover, line) * force;
          // a sombra da órbita assenta o olho na foto
          const socket = (1 - inside) * 0.5 * force * smooth(1.12, 0.45, Math.hypot(u * 0.88, (v + 0.08) * 1.55)) * (v < 0 ? 1 : 0.7);
          if (socket > 0) for (let c = 0; c < 3; c++) D[o + c] *= 1 - socket;
          if (cover > 0) { D[o] += (c0 - D[o]) * cover; D[o + 1] += (c1 - D[o + 1]) * cover; D[o + 2] += (c2 - D[o + 2]) * cover; }
        }
      });
    },
    sigil(D, w, h, s, P, seed) {
      // a metade direita, em curvas de quatro pontos, com a grossura no fim; a esquerda é o espelho
      const STROKES = [[0, -1.12, 0, -0.4, 0, 0.4, 0, 1.12, 0.03], [0, 0.12, 0.26, -0.34, 0.56, -0.12, 0.92, -0.76, 0.044], [0, -0.26, 0.3, 0.02, 0.6, -0.34, 1.05, -0.12, 0.036], [0.03, -0.3, 0.5, -0.48, 0.34, -0.96, 0.09, -0.99, 0.034], [0, 0, 0.52, 0.08, 0.26, 0.6, 0.62, 0.9, 0.04],
        [0, 0.6, 0.36, 0.52, 0.28, 0.16, 0.55, 0.02, 0.028], [0.36, -0.26, 0.5, -0.4, 0.52, -0.6, 0.42, -0.84, 0.026], [0.58, -0.2, 0.7, -0.06, 0.74, 0.1, 0.66, 0.34, 0.026], [0.34, 0.36, 0.46, 0.34, 0.62, 0.28, 0.84, 0.44, 0.024], [0, 0.72, 0.14, 0.74, 0.16, 0.86, 0.1, 0.98, 0.022], [0, -0.62, 0.12, -0.66, 0.2, -0.76, 0.16, -0.9, 0.02]];
      const ink = rgbOf(P.decoInk), force = P.decoForce / 100, STEPS = 16, FAR = 0.26;
      for (let i = 0; i < P.decoMany; i++) {
        const r = P.decoSize / 2 * s * (1 - P.decoVary / 100 * 0.7 * (i ? hash2(i, 3, seed) : 0)), cx = i ? hash2(i, 1, seed) * w : w / 2, cy = i ? hash2(i, 2, seed) * h : h * 0.45, wob = (k, q) => (k ? (hash2(k, q + i * 9, seed) - 0.5) * 0.2 : 0);
        const cell = Math.max(1, 1.5 * s), n = Math.ceil(r * 1.36 * 2 / cell), a = new Float32Array(n * n * 3).fill(-9), at = v => (v * cell) / r - 1.36, of = v => (v + 1.36) * r / cell;
        STROKES.forEach((S, k) => {
          let x0, y0, w0;
          for (let m = 0; m <= STEPS; m++) {
            const t = m / STEPS, q = 1 - t, b = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t], along = c => b.reduce((sum, v, e) => sum + v * (S[e * 2 + c] + (e ? wob(k, e * 2 + c) : 0)), 0);
            const x1 = along(0), y1 = along(1), w1 = S[8] * Math.sin(Math.PI * t ** 0.7) ** 0.9 - 0.002;      // nasce e acaba em ponta
            if (m) {
              const dx = x1 - x0, dy = y1 - y0, long = dx * dx + dy * dy || 1e-6;
              for (let y = Math.max(0, Math.floor(of(Math.min(y0, y1) - FAR))), Y = Math.min(n, Math.ceil(of(Math.max(y0, y1) + FAR))); y < Y; y++) for (let x = Math.max(n >> 1, Math.floor(of(Math.min(x0, x1) - FAR))), X = Math.min(n, Math.ceil(of(Math.max(x0, x1) + FAR))); x < X; x++) {
                const u = at(x + 0.5), v = at(y + 0.5), e = clamp01(((u - x0) * dx + (v - y0) * dy) / long), g = w0 + (w1 - w0) * e - Math.hypot(u - x0 - dx * e, v - y0 - dy * e), o = (y * n + x) * 3;
                if (g > a[o]) a[o] = g;
              }
            }
            x0 = x1; y0 = y1; w0 = w1;
          }
        });
        for (let y = 0; y < n; y++) for (let x = 0; x < n >> 1; x++) a[(y * n + x) * 3] = a[(y * n + n - 1 - x) * 3];
        // o cromado: cada lado do traço reflete um pedaço de um céu e de um chão
        for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const o = (y * n + x) * 3, gx = a[o + 3] - a[o - 3], gy = a[o + n * 3] - a[o - n * 3], l = Math.hypot(gx, gy) || 1, up = gy / l * 0.75 + gx / l * 0.35, body = Math.min(1, Math.max(0, a[o]) * 40), k = 0.5 + 0.5 * up * (1 - body * 0.6) + 0.12 * Math.sin((y / n) * 21); a[o + 1] = clamp01(k < 0.5 ? 0.12 + 0.5 * (k / 0.5) ** 3 : 0.35 + 1.1 * ((k - 0.5) / 0.5) ** 0.8); }
        const size = Math.floor(r * 2.72), read = sampler({ a, gw: n, gh: n, cell }, size, size), left = Math.round(cx - r * 1.36), top = Math.round(cy - r * 1.36), glow = P.decoGlow / 100;
        for (let y = Math.max(0, -top); y < size && y + top < h; y++) {
          const row = read(y);
          for (let x = Math.max(0, -left); x < size && x + left < w; x++) {
            const g = row[x * 3], cover = clamp01(0.5 + g * r) * force, halo = glow * 0.6 * Math.max(0, Math.exp(Math.min(0, g) * 14) - 0.03) * (1 - cover) * force, rim = clamp01(0.5 + (g + 1.6 * s / r) * r) * force, o = ((y + top) * w + x + left) * 4, m = row[x * 3 + 1];
            if (halo > 0.01 || rim > 0) for (let c = 0; c < 3; c++) { let v = D[o + c]; v += (255 - v) * halo * ink[c] / 255; v *= 1 - rim * 0.8; D[o + c] = v + ((m < 0.75 ? ink[c] * m / 0.75 : ink[c] + (255 - ink[c]) * (m - 0.75) * 4) - v) * cover; }
          }
        }
      }
    },
    ribbon(D, w, h, s, P, seed) {
      const ink = rgbOf(P.decoInk), n = P.decoMany, W = Math.max(w, h * 0.7), amp = P.decoSize * s * 0.9, p = i => hash2(i, 9, seed) * 6.28, mid = h * (0.3 + 0.4 * hash2(1, 8, seed)), force = P.decoForce / 100, vary = P.decoVary / 100;
      for (let k = 0; k < n; k++) {
        const t = n > 1 ? k / (n - 1) : 0.5, hue = P.decoHues / 100 * (t - 0.5) * 0.55, color = shifted(ink, hue), bright = (0.25 + 0.75 * hash2(k, 5, seed) ** 1.5) * force;
        for (let x = 0; x < w; x++) {
          const u = x / W, open = 0.25 + 0.75 * Math.abs(Math.sin(u * 2.3 + p(3))), y0 = mid + amp * (Math.sin(u * 4.1 + p(1) + t * 0.7 * vary) + 0.45 * Math.sin(u * 7.7 + p(2) + t * 1.5 * vary)) + (t - 0.5) * amp * 1.7 * open * Math.sin(u * 3.1 + p(4)), thin = (0.8 + 1.5 * hash2(k, 6, seed)) * s, veil = amp * 0.24, ends = Math.min(1, 0.35 + 0.65 * Math.sin(u * 2.9 + p(5) + t) ** 2);
          for (let y = Math.max(0, Math.floor(y0 - thin * 3)); y < Math.min(h, y0 + veil); y++) {
            const d = y + 0.5 - y0, core = Math.exp(-((d / thin) ** 2)), l = Math.min(1, bright * ends * (core * 0.85 + (d > 0 ? 0.13 * (1 - d / veil) ** 2 : 0) + P.decoGlow / 100 * 0.25 * Math.exp(-Math.abs(d) / thin / 2))), o = (y * w + x) * 4;
            for (let c = 0; c < 3; c++) D[o + c] += (255 - D[o + c]) * l * (color[c] + (255 - color[c]) * core * 0.5) / 255;
          }
        }
      }
    }
  };
  // luzes fora de foco. Com `shape`, a abertura da lente tem esse desenho, como num recorte de papel na frente dela
  function lights(D, w, h, s, P, seed, shape) {
    const { a, gw, gh, cell } = tiled(D, w, h, Math.max(1, 24 * s)), ink = rgbOf(P.decoInk), was = a.slice();
    for (let i = 0; i < P.decoMany; i++) {
      // em grupos, com os maiores mais apagados e mais fora de foco
      const group = Math.floor(hash2(i, 1, seed) * 4), ang = hash2(i, 2, seed) * 6.28, away = Math.sqrt(-2 * Math.log(1 - 0.98 * hash2(i, 3, seed))) * 0.17, x0 = (hash2(group, 11, seed) + Math.cos(ang) * away) * w, y0 = (hash2(group, 12, seed) + Math.sin(ang) * away) * h;
      const luck = hash2(i, 4, seed), r = P.decoSize / 2 * s * (1 - P.decoVary / 100 * 0.88 * luck), g = (Math.max(0, Math.min(gh - 1, Math.floor(y0 / cell))) * gw + Math.max(0, Math.min(gw - 1, Math.floor(x0 / cell)))) * 3, top = Math.max(40, was[g], was[g + 1], was[g + 2]);
      const color = shifted(ink, (hash2(i, 7, seed) - 0.5) * P.decoHues / 100).map((v, c) => v * 0.65 + was[g + c] / top * 255 * 0.35), soft = 0.05 + 0.3 * hash2(i, 5, seed) * (1 - luck * 0.6), much = P.decoForce / 100 * (shape ? 1.45 : 1) * (0.16 + 0.5 * luck * hash2(i, 6, seed) + 0.1 * luck), rim = 0.45 * (1 - soft * 2.4), wide = 1 + soft + P.decoGlow / 100 * 0.6;
      for (let y = Math.max(0, Math.floor(y0 - r * wide)); y < Math.min(h, y0 + r * wide); y++) for (let x = Math.max(0, Math.floor(x0 - r * wide)); x < Math.min(w, x0 + r * wide); x++) {
        const u = (x + 0.5 - x0) / r, v = (y + 0.5 - y0) / r, d = shape ? 1 - Math.max(-0.6, shape(u, v)) * 1.6 : Math.hypot(u, v), l = much * ((1 - smooth(1 - soft, 1 + soft * 0.4 + 1 / r, d)) * (1 - rim + rim * Math.min(1, d) ** 7) + (d < wide ? P.decoGlow / 100 * 0.22 * (1 - d / wide) : 0)), o = (y * w + x) * 4;
        if (l > 0) for (let c = 0; c < 3; c++) { const v = D[o + c] * (1 - 0.75 * l * (1 - color[c] / 255)); D[o + c] = v + (255 - v) * l * color[c] / 255; }      // num fundo claro, a luz ainda tinge
      }
    }
  }
  function shifted(ink, by) {
    const most = Math.max(...ink), c = most - Math.min(...ink), [R, G, B] = ink; if (!c || !by) return ink;
    return hueColor((most === R ? (G - B) / c + 6 : most === G ? (B - R) / c + 2 : (R - G) / c + 4) / 6 + by, 1).map(v => most - c + v * c);
  }
  // bolhas de sabão ou, com `wet`, gotas de água na lente
  function balls(D, w, h, s, P, seed, wet) {
    const S = D.slice(), force = P.decoForce / 100, list = [];
    for (let i = 0; i < P.decoMany; i++) {
      const r = Math.max(1, P.decoSize / 2 * s * (1 - P.decoVary / 100 * 0.93 * (i ? hash2(i, 3, seed) ** 0.45 : 0)));
      let best = null;
      for (let k = 0; k < 8; k++) { const x = hash2(i * 9 + k, 1, seed) * w, y = hash2(i * 9 + k, 2, seed) * h, free = Math.min(r, ...list.map(p => Math.hypot(p.x - x, p.y - y) - p.r - r)); if (!best || free > best.free) best = { x, y, r, free }; }
      list.push(best);
    }
    const see = (x, y, c) => S[(Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0))) * 4 + c];
    list.forEach(({ x: cx, y: cy, r }, i) => {
      const spin = hash2(i, 4, seed), wide = wet ? 1.25 : 1;
      for (let y = Math.max(0, Math.floor(cy - r * wide)); y < Math.min(h, cy + r * wide); y++) for (let x = Math.max(0, Math.floor(cx - r * wide)); x < Math.min(w, cx + r * wide); x++) {
        const u = (x + 0.5 - cx) / r, v = (y + 0.5 - cy) / r, a = Math.atan2(v, u), out = wet ? 1 + 0.09 * Math.sin(a * 2 + spin * 6) + 0.05 * Math.sin(a * 3 + spin * 20) : 1, d = Math.hypot(u, v) / out, o = (y * w + x) * 4;
        if (d >= 1) { if (wet && d < 1.2 && v > 0) for (let c = 0; c < 3; c++) D[o + c] *= 1 - 0.3 * force * (1 - (d - 1) / 0.2) * v; continue; }
        const cover = Math.min(1, (1 - d) * r) * force;
        if (wet) {
          // uma gota é uma lente: mostra a foto de cabeça para baixo
          const k = -1.5 * (0.5 + 0.9 * d * d), shade = 1 - 0.5 * d ** 5 - 0.22 * Math.max(0, -v) * d, spot = Math.exp(-(((u + 0.36) / 0.16) ** 2) - ((v + 0.42) / 0.12) ** 2), low = 0.42 * smooth(0.45, 0.9, d) * Math.max(0, v) * (1 - d ** 8);
          for (let c = 0; c < 3; c++) { let n = see(cx + u * r * k, cy + v * r * k, c) * shade; n += (255 - n) * Math.min(1, spot + low); D[o + c] = S[o + c] + (n - S[o + c]) * cover; }
        } else {
          /* a película: quase invisível no meio e colorida na beira, com a janela refletida em
             cima e, de cabeça para baixo e menor, do outro lado */
          const k = 1 - 0.4 * d ** 6, film = hueColor(a / 6.283 * 0.8 + d * 1.5 + 0.18 * Math.sin(u * 5 + v * 3 + spin * 9) + spin, 1), rim = d ** 9 * 0.62, tint = 0.05 + 0.42 * d ** 4;
          const bow = (r0, thick, from, wideA) => { let e = Math.abs(((a - from + 9.4248) % 6.2832) - 3.1416) / wideA; return smooth(1, 0.72, e) * smooth(thick, thick * 0.55, Math.abs(d - r0)); };
          const win = bow(0.74, 0.115, -2.3, 0.5) * 0.85, back = bow(0.8, 0.06, 0.85, 0.42) * 0.45, bar = Math.abs(((a + 2.3 + 9.4248) % 6.2832) - 3.1416) < 0.025 ? 0.35 : 1, spot = Math.exp(-(((u + 0.3) / 0.05) ** 2) - ((v + 0.36) / 0.05) ** 2) * 0.8;
          for (let c = 0; c < 3; c++) { let n = see(cx + u * r * k, cy + v * r * k, c); n *= 1 - 0.1 * d ** 3; n += (255 - n) * tint * film[c]; n += (255 - n) * Math.min(1, rim * (0.55 + 0.45 * film[c]) + win * bar + back + spot); D[o + c] = S[o + c] + (n - S[o + c]) * cover; }
        }
      }
    });
  }

  /* ---------- 19. baixa resolução: a foto encolhe, é salva em JPEG ruim e volta ao tamanho ----------
     O estrago é o do JPEG de verdade: blocos de 8 × 8, em que os detalhes pequenos são
     arredondados, e a cor muito mais que o brilho. */
  const COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos((2 * (i & 7) + 1) * (i >> 3) * Math.PI / 16) * (i >> 3 ? 0.5 : Math.SQRT1_2 / 2));
  function crush(a, gw, gh, much) {
    const B = new Float32Array(64), T = new Float32Array(64), base = 2 + 120 * much ** 2;
    const turnTo = (from, to, back) => { for (let i = 0; i < 8; i++) for (let k = 0; k < 8; k++) { let sum = 0; for (let j = 0; j < 8; j++) sum += from[i * 8 + j] * COS[back ? j * 8 + k : k * 8 + j]; to[k * 8 + i] = sum; } };
    for (let q = 0; q < a.length; q += 3) { const r = a[q], g = a[q + 1], b = a[q + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b; a[q] = Y - 128; a[q + 1] = (b - Y) * 0.564; a[q + 2] = (r - Y) * 0.713; }
    for (let by = 0; by < gh; by += 8) for (let bx = 0; bx < gw; bx += 8) for (let c = 0; c < 3; c++) {
      const at = i => (Math.min(gh - 1, by + (i >> 3)) * gw + Math.min(gw - 1, bx + (i & 7))) * 3 + c;
      for (let i = 0; i < 64; i++) B[i] = a[at(i)];
      turnTo(B, T); turnTo(T, B);
      for (let i = 0; i < 64; i++) { const step = base * (c ? 1.7 : 1) * (0.35 + 0.22 * ((i >> 3) + (i & 7))); B[i] = Math.round(B[i] / step) * step; }
      turnTo(B, T, true); turnTo(T, B, true);
      for (let y = by; y < Math.min(gh, by + 8); y++) for (let x = bx; x < Math.min(gw, bx + 8); x++) a[(y * gw + x) * 3 + c] = B[(y - by) * 8 + x - bx];
    }
    for (let q = 0; q < a.length; q += 3) { const Y = a[q] + 128, b = Y + a[q + 1] / 0.564, r = Y + a[q + 2] / 0.713; a[q] = r; a[q + 1] = (Y - 0.299 * r - 0.114 * b) / 0.587; a[q + 2] = b; }
  }
  function lowStage(D, w, h, s, P) {
    const small = tiled(D, w, h, Math.max(1, P.lowSize * s)), { a, gw, gh, col, row } = small;
    if (P.lowCrush) crush(a, gw, gh, P.lowCrush / 100);
    if (P.lowWay === "soft") { spread(small, w, h, (o, r, g, b) => { D[o] = r; D[o + 1] = g; D[o + 2] = b; }); return; }
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const q = (row[y] + col[x]) * 3; D[o] = a[q]; D[o + 1] = a[q + 1]; D[o + 2] = a[q + 2]; }
  }

  /* ---------- 20. dithering: poucas cores, misturadas em pontinhos ----------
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

  /* ---------- 21. VHS: cor escorrendo, faixa de tracking, falhas na fita ---------- */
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

  /* ---------- 22. entrelaçado: um campo deslocado e escurecido ---------- */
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

  /* ---------- 23. CRT: a foto numa tela de tubo ----------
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
    if (P.skyOn && P.skyForce > 0) within("skyOn", skyStage);
    if (P.waterOn && P.waterForce > 0) through("waterOn", waterStage);
    if (P.falseOn && P.falseForce > 0) within("falseOn", falseStage);
    if (P.sortOn) sortStage(cur, w, h, s, P, [opt.stop, limits.sortOn].filter(Boolean));
    if (P.bitsOn && P.bitsRows > 0) within("bitsOn", bitsStage);
    if (P.bendOn && P.bendForce > 0) within("bendOn", bendStage);
    if (P.moshOn && P.moshAmt > 0) through("moshOn", moshStage);
    if (P.blocksOn && P.blocksDensity > 0) through("blocksOn", blocksStage);
    if (P.syncOn && ((P.lineProb > 0 && P.lineShift > 0) || P.chan > 0)) through("syncOn", syncStage);
    if (P.smearOn && P.smearDensity > 0) within("smearOn", smearStage);
    if (P.echoOn && P.echoCount > 0 && P.echoForce > 0) through("echoOn", echoStage);
    if (P.splitOn && P.splitDist > 0) through("splitOn", splitStage);
    if (P.waveOn && P.waveForce > 0) for (const axis of ["rows", "cols"]) if (P.waveAxis === axis || P.waveAxis === "both") through("waveOn", (...a) => waveStage(...a, axis === "cols"));
    if (P.lensOn && (P.lensBend > 0 || P.lensDark > 0)) through("lensOn", lensStage);
    if (P.washOn && P.washForce > 0) within("washOn", washStage);
    if (P.hazeOn && P.hazeForce > 0) within("hazeOn", hazeStage);
    if (P.decoOn && P.decoForce > 0) within("decoOn", decoStage);
    if (P.lowOn) within("lowOn", lowStage);
    if (P.ditherOn) within("ditherOn", ditherStage);
    if (P.vhsOn) within("vhsOn", vhsStage);
    if (P.interOn) within("interOn", interlaceStage);
    if (P.crtOn) within("crtOn", crtStage);
    return cur;
  }

  return { LUTN, BASE, seedOf, clamp01, mulberry32, hash2, vnoise, slopes, buildLut, wayOf, lutsFor, preTable, snap, colorsOf, HUES, hueOf, spare, lagged, copiesOf, swing, upright, dirsOf, turn, run };
})();

if (typeof module !== "undefined") module.exports = Engine;
