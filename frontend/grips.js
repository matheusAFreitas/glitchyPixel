"use strict";
/* glitchyPixel: o que dá para agarrar na foto. Alguns efeitos têm um lugar nela, e em
   vez de procurar o controle a pessoa arrasta a própria coisa: a faixa da fita VHS, a
   linha reta e o contorno em que os riscos do arrasto começam, a onda, a ponta do eco e o
   centro da lente da separação RGB. Funções puras, sem tocar na tela.

   Uma peça é { k, dir, at }. k: "band" é a faixa inteira, "top" e "bottom" as beiradas
   dela, "start" a linha reta e "edge" o contorno dos riscos que vão para `dir`. at: as
   posições dela, de 0 a 1 a partir do alto, ou da esquerda se os riscos são deitados.
   of: onde a faixa começa e acaba. "wave" é uma linha no meio da foto, entortada como as
   dela; sway é quanto cada ponto anda com 1 px de força, e lever o do ponto que se pegou.

   A ponta do eco ("echo") e o centro da lente ("lens") são pontos, e têm no lugar de `at`
   um `spot`, [x, y] de 0 a 1. No eco, path é o caminho das cópias até ela, e pull diz onde
   ela estaria com 1 px de distância entre uma cópia e outra. */
const Grips = (() => {
  const TALL = 0.3, THIN = 0.01;   // até onde a altura da faixa vai, em partes da foto
  const PEEK = 0.03;               // o que sobra dela à vista na beira da foto, para dar para pegar de novo
  const FAR = 150;                 // até onde a distância entre as cópias do eco vai, em px
  const SWAY = 200;                // e a força da onda
  const within = (v, a, b) => Math.max(a, Math.min(b, v)), tenth = v => Math.round(v * 10) / 10;
  const back = dir => dir === "up" || dir === "left";       // nestas, o começo é contado do outro lado
  const upright = p => !p.dir || Engine.upright(p.dir);

  /* A ponta do eco é o centro da cópia mais funda que ainda aparece na foto. Se elas dão a
     volta, é a mais longe do começo: a que voltou para ele não serviria de alavanca. */
  function tail(fx, w, h, [x0, y0, x1, y1]) {
    const copies = Engine.copiesOf(fx), pulls = Engine.copiesOf({ ...fx, echoDist: 1, echoAngle: 0 }).map(c => [c.x, c.y]), far = pulls.map(p => Math.hypot(...p));
    const path = copies.map(c => [0.5 + c.x / w, 0.5 + c.y / h]), seen = path.map(([x, y], i) => (x >= x0 && x <= x1 && y >= y0 && y <= y1 ? far[i] : 0));
    const last = seen.findLastIndex(v => v > 0 && v >= 0.9 * Math.max(...seen));
    return last < 0 ? [] : [{ k: "echo", spot: path[last], path: path.slice(0, last + 1), pull: pulls[last], w, h, angle: fx.echoAngle }];
  }

  /* as peças de uma camada, numa foto de w × h. lineOf(direção): o contorno em uso nela, ou
     null. area: a parte da foto que o corte deixa ver, [x0, y0, x1, y1] */
  function all(fx, lineOf, w, h, area = [0, 0, 1, 1]) {
    const list = [], start = fx.smearStart / 100, top = fx.vhsTrackPos / 100, bottom = top + fx.vhsTrackH / 100;
    if (fx.smearOn) for (const [dir] of Engine.dirsOf(fx)) {
      const line = fx.smearFrom === "edge" && lineOf(dir);
      list.push(line ? { k: "edge", dir, at: line } : { k: "start", dir, at: [back(dir) ? 1 - start : start] });
    }
    if (fx.waveOn) for (const cols of [false, true]) if (fx.waveAxis === "both" || fx.waveAxis === (cols ? "cols" : "rows")) {
      const [n, size, mid] = cols ? [w, h, (area[1] + area[3]) / 2] : [h, w, (area[0] + area[2]) / 2], one = { ...fx, waveForce: 1 }, sway = Array.from({ length: n }, (_, i) => Engine.swing(one, i + 0.5, 1, cols));
      list.push({ k: "wave", dir: cols ? "down" : "right", at: sway.map(v => mid + v * fx.waveForce / size), sway, w, h, was: { ...fx } });
    }
    if (fx.vhsOn && fx.vhsTrackH > 0) list.push(...[["top", [top]], ["bottom", [bottom]], ["band", [top, bottom]]].map(([k, at]) => ({ k, at, of: [top, bottom] })));
    if (fx.splitOn && fx.splitWay === "out") list.push({ k: "lens", spot: [fx.splitX / 100, fx.splitY / 100] });
    if (fx.echoOn) list.push(...tail(fx, w, h, area));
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
  /* A peça que o mouse pega em (x, y), numa foto de w × h: um ponto, a linha mais perto, a
     até `reach` pontos, ou a faixa. Dentro dela, uma linha que passa por baixo só é pega bem
     de perto, e as beiradas ocupam no máximo um quarto da altura cada uma, para uma faixa
     fina também poder ser movida. */
  function near(list, x, y, w, h, reach) {
    const off = p => Math.hypot(x - p.spot[0] * w, y - p.spot[1] * h), [spot] = list.filter(p => p.spot && off(p) <= reach * 1.7).sort((p, q) => off(p) - off(q));
    if (spot) return spot;
    const band = list.find(p => p.k === "band"), [a, b] = band ? band.at.map(v => v * h) : [0, -1], inside = y >= a && y <= b;
    let best = null, least = Infinity;
    for (const p of list) if (p !== band && p.at) {
      const d = upright(p) ? away(p.at, x, y, w, h) : away(p.at, y, x, h, w);
      if (d < least && d <= (!inside ? reach : p.dir ? reach / 2 : Math.min(reach, (b - a) / 4))) { best = p; least = d; }
    }
    if (best && best.sway) best.lever = best.sway[Math.max(0, Math.min(best.sway.length - 1, (upright(best) ? x : y) | 0))];
    return best || (inside ? band : null);
  }

  /* O que muda na camada quando a peça anda (dx, dy), em partes da foto: valores de fx ou,
     no contorno, { line }. seen: de onde até onde o corte deixa a foto aparecer, de cima
     para baixo. */
  function drag(p, dx, dy, seen = [0, 1]) {
    if (p.k === "lens") return { splitX: tenth(within(p.spot[0] + dx, 0, 1) * 100), splitY: tenth(within(p.spot[1] + dy, 0, 1) * 100) };
    if (p.k === "echo") {
      // o passo de uma cópia para a outra que leva a ponta até lá: a posição dela dividida por pull, como números complexos
      const x = (p.spot[0] + dx - 0.5) * p.w, y = (p.spot[1] + dy - 0.5) * p.h, [a, b] = p.pull, m = a * a + b * b, px = (x * a + y * b) / m, py = (y * a - x * b) / m;
      const echoDist = tenth(Math.min(FAR, Math.hypot(px, py)));
      return { echoDist, echoAngle: echoDist ? tenth((Math.atan2(-py, px) * 180 / Math.PI + 360) % 360) : p.angle };
    }
    if (p.k === "wave") {
      // ao longo da linha, a onda vai junto; para o lado, o ponto pego a puxa. Perto do meio ele quase não anda, e a força não pode disparar
      const { waveAt, waveForce, waveSize } = p.was, [along, aside] = upright(p) ? [dx * p.w, dy * p.h] : [dy * p.h, dx * p.w], lever = Math.max(0.5, Math.abs(p.lever)) * (p.lever < 0 ? -1 : 1);
      return { waveAt: tenth(((waveAt - along / waveSize * 100) % 100 + 100) % 100), waveForce: tenth(within(waveForce + aside / lever, 0, SWAY)) };
    }
    const d = upright(p) ? dy : dx;
    if (p.k === "edge") return { line: Array.from(p.at, v => within(v + d, 0, 1)) };
    if (p.k === "start") return { smearStart: tenth(within(back(p.dir) ? 1 - p.at[0] - d : p.at[0] + d, 0, 1) * 100) };
    const [top, bottom] = p.of, tall = bottom - top, peek = Math.min(PEEK, tall);
    if (p.k === "bottom") return { vhsTrackH: tenth(within(bottom + d - top, THIN, TALL) * 100) };
    if (p.k === "band") return { vhsTrackPos: tenth(within(top + d, Math.max(0, seen[0] - tall + peek), seen[1] - peek) * 100) };
    const vhsTrackPos = tenth(within(top + d, Math.max(0, bottom - TALL), bottom - THIN) * 100);
    return { vhsTrackPos, vhsTrackH: tenth(bottom * 100 - vhsTrackPos) };
  }
  return { TALL, FAR, SWAY, all, near, drag };
})();

if (typeof module !== "undefined") module.exports = Grips;
