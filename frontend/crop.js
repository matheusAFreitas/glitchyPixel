"use strict";
/* glitchyPixel: o corte. Um corte é { x, y, w, h, ratio }, em pontos da foto inteira.
   ratio é a chave de uma proporção: "free", "orig" ou "4:3". O glitch é sempre feito
   na foto toda e cortado no fim, então mexer no corte não muda o desenho dele.
   Funções puras, sem tocar na tela. */
const Crop = (() => {
  const RATIOS = ["free", "orig", "1:1", "4:5", "3:4", "2:3", "9:16", "5:4", "4:3", "3:2", "16:9"];
  // largura dividida pela altura, ou 0 se for livre
  function shape(ratio, W, H) {
    if (ratio === "free") return 0;
    const [a, b] = ratio === "orig" ? [W, H] : ratio.split(":");
    return a / b;
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const all = (W, H, ratio = "free") => ({ x: 0, y: 0, w: W, h: H, ratio });
  const cuts = (c, W, H) => !!c && (c.w < W || c.h < H);
  // um corte que veio do disco, ou null se ele não servir nesta foto
  const check = (c, W, H) => (c && [c.x, c.y, c.w, c.h].every(v => Number.isInteger(v) && v >= 0) && c.w && c.h && c.x + c.w <= W && c.y + c.h <= H && RATIOS.includes(c.ratio) ? c : null);

  // o tamanho em pontos inteiros, com a proporção exata
  function whole(w, h, s, W, H) { w = clamp(Math.round(w), 1, W); return [w, clamp(Math.round(s ? w / s : h), 1, H)]; }
  const inside = (c, W, H) => ({ ...c, x: clamp(Math.round(c.x), 0, W - c.w), y: clamp(Math.round(c.y), 0, H - c.h) });

  // que parte da foto o corte pega, de 0 a 1. O que já vai de um lado ao outro dela conta como o maior possível
  const area = (c, W, H) => (c.w === W || c.h === H ? 1 : (c.w * c.h) / (W * H));
  /* Troca a proporção sem sair do lugar. `area` é a que a pessoa deixou ao arrastar;
     o que não couber encolhe. */
  function reshape(c, ratio, W, H, area) {
    const s = shape(ratio, W, H);
    if (!s) return { ...c, ratio };
    const [w, h] = whole(Math.min(Math.sqrt(area * W * H * s), W, H * s), 0, s, W, H);
    return inside({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h, ratio }, W, H);
  }
  /* O que está debaixo do mouse: [hx, hy], com -1, 0 ou 1 para cada lado. [0, 0] é o
     meio, e null é fora. `near` é a distância que ainda pega a borda. */
  function grab(c, x, y, near) {
    if (x < c.x - near || y < c.y - near || x > c.x + c.w + near || y > c.y + c.h + near) return null;
    const side = (v, a, size) => { const n = Math.min(near, size / 3); return v < a + n ? -1 : v > a + size - n ? 1 : 0; };
    return [side(x, c.x, c.w), side(y, c.y, c.h)];
  }
  // leva a borda, o canto ou o corte inteiro (`c`, como estava no clique) por dx e dy
  function drag(c, [hx, hy], dx, dy, W, H) {
    if (!hx && !hy) return inside({ ...c, x: c.x + dx, y: c.y + dy }, W, H);
    const s = shape(c.ratio, W, H), min = Math.max(16, Math.max(W, H) / 40), midX = c.x + c.w / 2, midY = c.y + c.h / 2;
    // quanto cabe com a borda oposta parada, ou crescendo para as duas pontas nos lados que ninguém puxou
    const roomW = hx < 0 ? c.x + c.w : hx > 0 ? W - c.x : 2 * Math.min(midX, W - midX), roomH = hy < 0 ? c.y + c.h : hy > 0 ? H - c.y : 2 * Math.min(midY, H - midY);
    let w = hx ? clamp(c.w + hx * dx, Math.min(min, roomW), roomW) : c.w, h = hy ? clamp(c.h + hy * dy, Math.min(min, roomH), roomH) : c.h;
    if (s) {
      const most = Math.min(roomW, roomH * s);
      w = clamp(hx && hy ? Math.max(w, h * s) : hx ? w : h * s, Math.min(min * Math.max(1, s), most), most);
      if (Math.round(Math.round(w) / s) > roomH) w = Math.floor(w);       // o arredondamento não pode passar da foto
    }
    [w, h] = whole(w, h, s, W, H);
    const from = (dir, a, size, now) => (dir < 0 ? a + size - now : dir > 0 ? a : a + (size - now) / 2);
    return inside({ x: from(hx, c.x, c.w, w), y: from(hy, c.y, c.h, h), w, h, ratio: c.ratio }, W, H);
  }
  // o mesmo corte numa versão da foto de outro tamanho
  function scale(c, W, H, w, h) {
    const x = Math.round(c.x / W * w), y = Math.round(c.y / H * h);
    return { x, y, w: clamp(Math.round(c.w / W * w), 1, w - x), h: clamp(Math.round(c.h / H * h), 1, h - y) };
  }
  return { RATIOS, shape, all, cuts, check, area, reshape, grab, drag, scale };
})();

if (typeof module !== "undefined") module.exports = Crop;
