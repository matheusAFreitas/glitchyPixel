"use strict";
/* glitchyPixel: o que dá para agarrar na foto. Alguns efeitos têm um lugar nela, e em
   vez de procurar o controle a pessoa arrasta a própria coisa: a faixa da fita VHS, a
   linha reta e o contorno em que os riscos do arrasto começam. Funções puras, sem
   tocar na tela.

   Uma peça é { k, dir, at }. k: "band" é a faixa inteira, "top" e "bottom" as beiradas
   dela, "start" a linha reta e "edge" o contorno dos riscos que vão para `dir`. at: as
   posições dela, de 0 a 1 a partir do alto, ou da esquerda se os riscos são deitados.
   of: onde a faixa começa e acaba. */
const Grips = (() => {
  const TALL = 0.3, THIN = 0.01;   // até onde a altura da faixa vai, em partes da foto
  const PEEK = 0.03;               // o que sobra dela à vista na beira da foto, para dar para pegar de novo
  const within = (v, a, b) => Math.max(a, Math.min(b, v)), tenth = v => Math.round(v * 10) / 10;
  const back = dir => dir === "up" || dir === "left";       // nestas, o começo é contado do outro lado
  const upright = p => !p.dir || Engine.upright(p.dir);

  // as peças de uma camada. lineOf(direção): o contorno em uso nela, ou null
  function all(fx, lineOf) {
    const list = [], start = fx.smearStart / 100, top = fx.vhsTrackPos / 100, bottom = top + fx.vhsTrackH / 100;
    if (fx.smearOn) for (const [dir] of Engine.dirsOf(fx)) {
      const line = fx.smearFrom === "edge" && lineOf(dir);
      list.push(line ? { k: "edge", dir, at: line } : { k: "start", dir, at: [back(dir) ? 1 - start : start] });
    }
    if (fx.vhsOn && fx.vhsTrackH > 0) list.push(...[["top", [top]], ["bottom", [bottom]], ["band", [top, bottom]]].map(([k, at]) => ({ k, at, of: [top, bottom] })));
    return list;
  }

  // a distância de um ponto a uma linha, contando as paredes entre uma coluna e outra
  function away(at, u, v, n, size) {
    if (at.length === 1) return Math.abs(v - at[0] * size);
    let best = Infinity;
    for (let i = 0; i < at.length; i++) {
      const a = at[i] * size, b = at[Math.min(i + 1, at.length - 1)] * size, du = u - (i + 0.5) / at.length * n;
      best = Math.min(best, du * du + Math.max(Math.min(a, b) - v, 0, v - Math.max(a, b)) ** 2);
    }
    return Math.sqrt(best);
  }
  /* A peça que o mouse pega em (x, y), numa foto de w × h: a linha mais perto, a até
     `reach` pontos, ou a faixa. Dentro dela, uma linha que passa por baixo só é pega bem
     de perto, e as beiradas ocupam no máximo um quarto da altura cada uma, para uma faixa
     fina também poder ser movida. */
  function near(list, x, y, w, h, reach) {
    const band = list.find(p => p.k === "band"), [a, b] = band ? band.at.map(v => v * h) : [0, -1], inside = y >= a && y <= b;
    let best = null, least = Infinity;
    for (const p of list) if (p !== band) {
      const d = upright(p) ? away(p.at, x, y, w, h) : away(p.at, y, x, h, w);
      if (d < least && d <= (!inside ? reach : p.dir ? reach / 2 : Math.min(reach, (b - a) / 4))) { best = p; least = d; }
    }
    return best || (inside ? band : null);
  }

  /* O que muda na camada quando a peça anda (dx, dy), em partes da foto: valores de fx ou,
     no contorno, { line }. seen: de onde até onde o corte deixa a foto aparecer, de cima
     para baixo. */
  function drag(p, dx, dy, seen = [0, 1]) {
    const d = upright(p) ? dy : dx;
    if (p.k === "edge") return { line: Array.from(p.at, v => within(v + d, 0, 1)) };
    if (p.k === "start") return { smearStart: tenth(within(back(p.dir) ? 1 - p.at[0] - d : p.at[0] + d, 0, 1) * 100) };
    const [top, bottom] = p.of, tall = bottom - top, peek = Math.min(PEEK, tall);
    if (p.k === "bottom") return { vhsTrackH: tenth(within(bottom + d - top, THIN, TALL) * 100) };
    if (p.k === "band") return { vhsTrackPos: tenth(within(top + d, Math.max(0, seen[0] - tall + peek), seen[1] - peek) * 100) };
    const vhsTrackPos = tenth(within(top + d, Math.max(0, bottom - TALL), bottom - THIN) * 100);
    return { vhsTrackPos, vhsTrackH: tenth(bottom * 100 - vhsTrackPos) };
  }
  return { TALL, all, near, drag };
})();

if (typeof module !== "undefined") module.exports = Grips;
