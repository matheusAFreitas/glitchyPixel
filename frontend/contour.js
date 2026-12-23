"use strict";
/* glitchyPixel: acha onde os riscos do arrasto devem começar para não passar por
   cima do prédio, do poste ou da montanha. Funções puras, sem tocar na tela.

   Os riscos vão até uma borda da foto. Partindo dessa borda e entrando na foto, o
   contorno é onde o fundo liso (céu, parede) encontra a primeira coisa de borda
   forte. Nuvem tem borda macia e quase não conta.

   Um contorno tem um número para cada coluna da pré-visualização (ou linha, se os
   riscos forem para os lados): a posição, de 0 a 1 a partir do alto (ou da
   esquerda), do primeiro ponto que não pode ser riscado. */
const Contour = (() => {
  const SMALL = 400;               // lado maior da foto reduzida em que a busca começa
  const JUMP = 40, WALL = 12;      // o máximo que custam um salto de uma coluna para a outra e um ponto de borda no caminho

  /* Quanto ruído a foto tem onde ela é mais lisa. Em cada bloco, é o quanto um ponto
     difere da média dos dois vizinhos, e vale o bloco que tem um quinto dos outros abaixo
     dele. Os estourados e os de preto puro não contam, porque neles o ruído some. */
  function grain(src, w, h) {
    const B = 10, found = [];
    for (let y = 0; y + B <= h; y += B) for (let x = 1; x + B < w; x += B) {
      let most = -1;
      for (let c = 0; c < 3; c++) {
        let dif = 0, sum = 0;
        for (let j = 0; j < B; j++) for (let i = 0, o = ((y + j) * w + x) * 4 + c; i < B; i++, o += 4) { dif += Math.abs(src[o - 4] - 2 * src[o] + src[o + 4]); sum += src[o]; }
        if (sum > 4 * B * B && sum < 250 * B * B) most = Math.max(most, dif / (B * B * 1.95));      // 1,95: numa cor lisa, o resultado é o desvio padrão
      }
      if (most >= 0) found.push(most);
    }
    return found.length ? found.sort((a, b) => a - b)[Math.floor(found.length / 5)] : 0;
  }

  /* A foto vista da borda em que os riscos acabam: a linha 0 é essa borda. row() e
     pos() convertem uma posição da foto (0 a 1) em linha daqui, e de volta. noise: o
     ruído da foto, ou 0 para não descontar. */
  function view(src, w, h, dir, long, noise) {
    const upright = dir === "up" || dir === "down", far = dir === "down" || dir === "right", k = Math.min(1, long / Math.max(w, h));
    const cols = Math.max(1, Math.round((upright ? w : h) * k)), rows = Math.max(1, Math.round((upright ? h : w) * k));
    const px = new Float32Array(cols * rows * 3), n = Math.max(1, Math.round(1 / k)), m = 1 / (n * n);
    for (let y = 0, o = 0; y < rows; y++) for (let x = 0; x < cols; x++, o += 3) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (x + (i + 0.5) / n) / cols, v = (y + (j + 0.5) / n) / rows, a = far ? 1 - v : v;
      const q = (Math.min(h - 1, ((upright ? a : u) * h) | 0) * w + Math.min(w - 1, ((upright ? u : a) * w) | 0)) * 4;
      px[o] += src[q] * m; px[o + 1] += src[q + 1] * m; px[o + 2] += src[q + 2] * m;
    }
    const pos = r => { const v = Math.min(1, (r + 0.5) / rows); return far ? 1 - v : v; }, row = p => Math.max(0, Math.min(rows, Math.floor((far ? 1 - p : p) * rows)));
    const left = noise / n;                  // a redução já tira uma parte
    return { cols, rows, pos, row, ...edges(px, cols, rows, left < (n > 1 ? 0.8 : 1.6) ? 0 : Math.max(1, Math.min(5, Math.round(left * 0.6)))) };
  }
  /* g: quanto a cor muda em cada ponto. strong: a mudança que conta como borda forte nesta
     foto. Com ruído, cada grão pareceria uma borda: a cor vira antes a média de um
     quadrado de raio R, e a borda, que sai larga dessa conta, volta a ser fina. */
  function edges(px, cols, rows, R) {
    if (R) px = mean(mean(px, cols, rows, R, 1), rows, cols, R, cols);
    const g = new Float32Array(cols * rows), across = new Uint8Array(cols * rows), k = R + 1;
    for (let y = 0, p = 0; y < rows; y++) for (let x = 0; x < cols; x++, p++) {
      const l = (p - Math.min(x, k)) * 3, r = (p + Math.min(cols - 1 - x, k)) * 3, u = (p - Math.min(y, k) * cols) * 3, d = (p + Math.min(rows - 1 - y, k) * cols) * 3;
      let a = 0, b = 0;
      for (let c = 0; c < 3; c++) { a = Math.max(a, Math.abs(px[r + c] - px[l + c])); b = Math.max(b, Math.abs(px[d + c] - px[u + c])); }
      g[p] = Math.hypot(a, b); across[p] = b >= a;
    }
    const some = Float32Array.from({ length: Math.ceil(g.length / 7) }, (_, i) => g[i * 7]).sort();
    return { g: R ? thin(g, across, cols, rows, 2 * R) : g, strong: Math.min(45, Math.max(7, some[Math.floor(some.length * 0.95)] / 2)) };
  }
  // a média de cada ponto com os R vizinhos de cada lado, ao longo de `many` fileiras de n pontos, de `step` em `step`
  function mean(px, n, many, R, step) {
    const out = new Float32Array(px.length), next = step === 1 ? n : 1;
    for (let m = 0; m < many; m++) for (let c = 0; c < 3; c++) {
      const at = i => (m * next + Math.max(0, Math.min(n - 1, i)) * step) * 3 + c;
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += px[at(i)];
      for (let i = 0; i < n; i++) { out[at(i)] = sum / (2 * R + 1); sum += px[at(i + R + 1)] - px[at(i - R)]; }
    }
    return out;
  }
  // de cada borda larga fica só o ponto mais forte e, numa que o risco atravessa, também o que vem antes dele
  function thin(g, across, cols, rows, reach) {
    const out = new Float32Array(g.length);
    for (let y = 0, p = 0; y < rows; y++) for (let x = 0; x < cols; x++, p++) {
      const [i, n, step] = across[p] ? [y, rows, cols] : [x, cols, 1];
      let top = true;
      for (let k = Math.max(-reach, -i), z = Math.min(reach, n - 1 - i); top && k <= z; k++) top = g[p + k * step] <= g[p];
      if (top) { out[p] = g[p]; if (across[p] && i) out[p - step] = Math.max(out[p - step], g[p - step]); }
    }
    return out;
  }

  /* O caminho mais barato da primeira à última coluna. range(x) diz entre que
     linhas ele pode passar, cost() quanto custa passar em cada uma, e `step` o preço
     de descer ou subir um ponto. Um salto custa no máximo JUMP: a parede de um
     prédio cabe, o vaivém não compensa. */
  function path(cols, rows, step, range, cost) {
    const H = rows + 1, from = new Int16Array(cols * H), T = new Float64Array(H), P = new Int16Array(H);
    let F = new Float64Array(H), G = new Float64Array(H);
    for (let x = 0; x < cols; x++) {
      let best = 0, v = Infinity, i = 0;
      for (let r = 0; r < H; r++) {
        if (F[r] < F[best]) best = r;
        v += step; if (F[r] <= v) { v = F[r]; i = r; }
        T[r] = v; P[r] = i;
      }
      const jump = F[best] + JUMP;
      v = Infinity;
      for (let r = rows; r >= 0; r--) {
        v += step; if (F[r] <= v) { v = F[r]; i = r; }
        if (v < T[r]) { T[r] = v; P[r] = i; }
        if (jump < T[r]) { T[r] = jump; P[r] = best; }
      }
      const [lo, hi] = range(x);
      G.fill(Infinity); cost(x, lo, hi, G);
      for (let r = lo; r <= hi; r++) { G[r] += T[r]; from[x * H + r] = P[r]; }
      [F, G] = [G, F];
    }
    const line = new Int32Array(cols);
    let r = F.indexOf(Math.min(...F));
    for (let x = cols - 1; x >= 0; x--) { line[x] = r; r = from[x * H + r]; }
    return line;
  }
  // as linhas a até `reach` pontos do que foi visitado, contando as paredes que há até `side` colunas dali
  function around(lo, hi, rows, reach, side = reach) {
    return x => {
      let a = rows, b = 0;
      for (let i = Math.max(0, x - side); i <= Math.min(lo.length - 1, x + side); i++) { a = Math.min(a, lo[i]); b = Math.max(b, hi[i]); }
      return [Math.max(0, a - reach), Math.min(rows, b + reach)];
    };
  }
  const wall = q => Math.min(WALL, q * q * q);
  // atravessar bordas custa caro; cada ponto de fundo liso rende `air`
  const crossing = ({ g, strong, cols }, air) => (x, lo, hi, out) => {
    for (let r = lo, c = 0; r <= hi; r++) { out[r] = c; c += wall(g[r * cols + x] / strong) - air; }
  };

  /* Acha o contorno sozinho: primeiro na foto reduzida, depois ponto a ponto em
     volta do que achou. Devolve null se não houver fundo liso daquele lado. Com `old`,
     é como até a 1.5.1, que se perdia no ruído: as edições daquele tempo ficam iguais. */
  function find(src, w, h, dir, old) {
    const noise = old ? 0 : grain(src, w, h), a = view(src, w, h, dir, SMALL, noise), rough = path(a.cols, a.rows, 1, () => [0, a.rows], crossing(a, 0.06));
    if (rough.reduce((s, r) => s + r, 0) < 0.04 * a.cols * a.rows) return null;
    const b = view(src, w, h, dir, Infinity, noise), k = b.rows / a.rows;
    const near = Int32Array.from({ length: b.cols }, (_, x) => rough[Math.min(a.cols - 1, (x * a.cols / b.cols) | 0)] * k);
    // só bem perto de uma parede a linha pode descer por ela: mais longe, vazaria para dentro de um prédio liso
    const range = around(near, near, b.rows, Math.ceil(k * 8), Math.ceil(k * (old ? 8 : 1.5)));
    return Float32Array.from(path(b.cols, b.rows, 0.2, range, crossing(b, 0.4)), b.pos);
  }

  /* Um traço à mão por cima do contorno `from`. to(x, y) leva o traço até ali, em
     pontos da pré-visualização; onde ele passa duas vezes, vale a última. snap()
     encosta o traço na borda forte que estiver a até `reach` pontos; sem borda por
     perto, ele fica como foi desenhado. */
  function stroke(from, w, h, dir) {
    const upright = dir === "up" || dir === "down", n = upright ? w : h, size = upright ? h : w;
    const line = Float32Array.from(from), lo = new Float32Array(n).fill(2), hi = new Float32Array(n).fill(-1);
    let last = null;
    function mark(c, v) { line[c] = v; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); }
    return {
      line,
      to(x, y) {
        const c = Math.max(0, Math.min(n - 1, Math.floor(upright ? x : y))), v = Math.max(0, Math.min(1, (upright ? y : x) / size));
        const [c0, v0] = last || [c, v], many = Math.abs(c - c0);
        if (!many) mark(c, v);
        for (let i = 1; i <= many; i++) mark(c0 + Math.sign(c - c0) * i, v0 + (v - v0) * i / many);
        last = [c, v];
      },
      snap(src, reach) {
        const first = lo.findIndex(v => v <= 1);
        if (first < 0 || reach < 1) return line;
        const b = view(src, w, h, dir, Infinity, grain(src, w, h)), cols = lo.filter(v => v <= 1).length, at = Array.from(line.subarray(first, first + cols), b.row);
        const ends = [lo, hi].map(a => Array.from(a.subarray(first, first + cols), b.row)), low = ends[0].map((r, i) => Math.min(r, ends[1][i])), high = ends[0].map((r, i) => Math.max(r, ends[1][i]));
        const R = Math.ceil(reach);
        const best = path(cols, b.rows, 0.2, around(low, high, b.rows, R), (x, a, z, out) => {
          for (let r = a, c = 0; r <= z; r++) {
            const q = b.g[Math.min(b.rows - 1, r) * b.cols + first + x] / b.strong;
            out[r] = Math.min(3, c) - 5 * Math.min(1, q * q) + 4 * Math.min(1, Math.abs(r - at[x]) / R);
            c += wall(q);
          }
        });
        best.forEach((r, i) => { if (r !== at[i]) line[first + i] = b.pos(r); });
        return line;
      }
    };
  }
  return { find, stroke };
})();

if (typeof module !== "undefined") module.exports = Contour;
