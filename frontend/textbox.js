"use strict";
/* glitchyPixel: o quadro do texto na foto. Arrastar o meio dele move o texto, um canto muda
   o tamanho, um lado diz até onde a linha vai, e a alça de cima gira. Tudo em volta do centro
   do texto. Funções puras, sem tocar na tela.

   Um quadro é { cx, cy, turn, box }: o centro do texto, em px da pré-visualização, o giro em
   radianos e o retângulo da tinta em volta do centro, [x0, y0, x1, y1], antes do giro. */
const TextBox = (() => {
  const SIZE = [6, 900];                     // menor e maior altura de uma maiúscula
  const within = (v, a, b) => Math.max(a, Math.min(b, v)), round = (v, places) => +v.toFixed(places);
  const turned = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

  // o quadro de um texto numa foto de w × h, com `pad` px de folga, ou null enquanto a fonte dele não chega
  function of(T, w, h, pad = 0) {
    const f = Lettering.frame(T);
    if (!f) return null;
    const [a, b, c, d] = f.box.map(v => v * T.size);
    return { cx: T.x * w, cy: T.y * h, turn: T.spin * Math.PI / 180, box: [a - pad, b - pad, c + pad, d + pad] };
  }
  // um ponto da foto visto de dentro do quadro, e um de dentro dele na foto
  const into = (q, x, y) => turned(x - q.cx, y - q.cy, -q.turn);
  const out = (q, u, v) => { const [x, y] = turned(u, v, q.turn); return [q.cx + x, q.cy + y]; };
  const has = (q, x, y) => { const [u, v] = into(q, x, y), [a, b, c, d] = q.box; return u >= a && u <= c && v >= b && v <= d; };

  /* Onde se pega, com as alças em (u, v): os cantos ("size"), o meio dos lados ("wrap") e o
     ponto de girar ("turn"), que fica `arm` px acima. */
  function handles({ box: [a, b, c, d] }, arm) {
    return [{ k: "turn", at: [(a + c) / 2, b - arm] },
      ...[[a, b], [c, b], [a, d], [c, d]].map(at => ({ k: "size", at })), ...[a, c].map(u => ({ k: "wrap", at: [u, (b + d) / 2] }))];
  }
  // a alça a menos de `reach` px do ponto, { k: "move" } dentro do quadro, ou null
  function grab(q, x, y, reach, arm) {
    const [u, v] = into(q, x, y), near = handles(q, arm).map(p => ({ p, far: Math.hypot(p.at[0] - u, p.at[1] - v) })).filter(o => o.far <= reach).sort((a, b) => a.far - b.far)[0];
    return near ? near.p : has(q, x, y) ? { k: "move" } : null;
  }
  // o cursor de cada uma, que vira junto com o texto
  function cursor(q, { k, at }) {
    if (k === "move" || k === "turn") return k;
    const way = (k === "wrap" ? 0 : at[0] * at[1] > 0 ? 45 : -45) + q.turn * 180 / Math.PI;
    return ["ew", "nwse", "ns", "nesw"][((Math.round(way / 45) % 4) + 4) % 4];
  }

  /* O que muda no texto quando `part` é arrastada de `from` até `to`, em px da foto. T: o texto
     como estava no começo do arrasto. area: a parte da foto que o corte deixa, { x, y, w, h }.
     near: a quantos px do meio dela o texto gruda; mids diz em que direções ele grudou. */
  function drag(T, part, [fx, fy], [tx, ty], w, h, area, near) {
    const cx = T.x * w, cy = T.y * h, q = { cx, cy, turn: T.spin * Math.PI / 180 };
    if (part.k === "move") {
      const stick = (v, from, size) => { const mid = from + size / 2; return Math.abs(v - mid) < near ? [mid, true] : [within(v, from, from + size), false]; };
      const [x, midX] = stick(cx + tx - fx, area.x, area.w), [y, midY] = stick(cy + ty - fy, area.y, area.h);
      return { set: { x: round(x / w, 5), y: round(y / h, 5) }, mids: [midX, midY] };
    }
    if (part.k === "turn") {
      const deg = Math.atan2(ty - cy, tx - cx) * 180 / Math.PI + 90, flat = Math.round(deg / 45) * 45, spin = Math.abs(deg - flat) < 4 ? flat : Math.round(deg);
      return { set: { spin: spin > 180 ? spin - 360 : spin } };
    }
    if (part.k === "size") {
      // só conta o quanto o mouse andou na direção do canto
      const from = [fx - cx, fy - cy], k = ((tx - cx) * from[0] + (ty - cy) * from[1]) / Math.max(1, from[0] ** 2 + from[1] ** 2);
      return { set: { size: round(within(T.size * k, ...SIZE), 1) } };
    }
    return { set: { wrap: round(Math.max(1, 2 * Math.abs(into(q, tx, ty)[0]) / T.size), 2) } };
  }

  /* O que ainda é do app, e não da pessoa. `want` é o tamanho que o estilo pediu, para uma foto
     de 1200 px: o texto quebra a linha e encolhe o que for preciso para caber na parte da foto
     que aparece. `place` é o lugar dele no que sobra dela, [0, 0] no alto à esquerda e [1, 1]
     embaixo à direita: por mais comprido que o texto fique, ele não sai da foto. Quando a
     pessoa muda o tamanho, want vira 0, e quando ela arrasta ou gira, place vira null. */
  const margin = area => 0.06 * Math.min(area.w, area.h);
  // o retângulo reto em volta do texto, já girado, a partir do centro dele
  function reach(T) {
    const [a, b, c, d] = Lettering.lay(T).box.map(v => v * T.size), at = [[a, b], [c, b], [c, d], [a, d]].map(([u, v]) => turned(u, v, T.spin * Math.PI / 180)), xs = at.map(p => p[0]), ys = at.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  /* O maior tamanho, até o que o estilo pediu, em que o texto quebrado na largura `room` cabe
     na altura `tall`. As linhas ficam parecidas, e nenhuma palavra é partida. */
  function fill(T, most, room, tall) {
    const { rows, longest, lay, fit } = Lettering, free = lay({ ...T, wrap: 0 }), [x0, y0, x1, y1] = free.box, long = longest(T), spare = Math.max(0, x1 - x0 - free.W);      // spare: o que o fundo e a tinta passam da linha
    const up = v => round(v + 0.01, 2), at = size => ({ ...T, size, wrap: x1 - x0 > room / size ? up(room / size - spare) : 0 });
    const fits = t => (y1 - y0 + ((rows(t) - 1) * free.pitch + 1 - free.H) * free.shape[3]) * t.size <= tall;
    let now = at(Math.min(most, room / (long + spare)));
    if (!fits(now)) { let a = 0, b = now.size; for (let i = 0; i < 12; i++) { const mid = (a + b) / 2; if (fits(at(mid))) a = mid; else b = mid; } now = at(a || b); }
    if (now.wrap) {                          // a quebra mais estreita que dá o mesmo número de linhas
      let a = long, b = now.wrap - 0.01;
      const n = rows(now);
      for (let i = 0; i < 8; i++) { const mid = (a + b) / 2; if (rows({ ...now, wrap: up(mid) }) > n) a = mid; else b = mid; }
      now.wrap = up(b);
    }
    return { ...now, size: round(within(fit(now, room, tall, now.size), ...SIZE), 1) };
  }
  function settle(T, w, h, area) {
    const m = margin(area), now = T.want ? fill(T, T.want * Math.max(area.w, area.h) / 1200, area.w - 2 * m, area.h * 0.7) : { ...T };
    if (T.place) {
      const [x0, y0, x1, y1] = reach(now), [px, py] = T.place;
      now.x = round((area.x + m + px * (area.w - 2 * m - x1 + x0) - x0) / w, 5); now.y = round((area.y + m + py * (area.h - 2 * m - y1 + y0) - y0) / h, 5);
    }
    return now;
  }
  // o lugar de um texto, para guardar num estilo
  function placeOf(T, w, h, area) {
    if (T.place) return T.place;
    const m = margin(area), [x0, y0, x1, y1] = reach(T), at = (v, free) => (free > 1 ? round(within(v / free, 0, 1), 3) : 0.5);
    return [at(T.x * w + x0 - area.x - m, area.w - 2 * m - x1 + x0), at(T.y * h + y0 - area.y - m, area.h - 2 * m - y1 + y0)];
  }
  // as palavras mudaram de `was` para T: num texto alinhado a um lado, é esse lado que fica parado
  function keep(was, T, w, h) {
    const way = { left: 1, right: -1 }[T.align] || 0, wide = t => Lettering.lay(t).W * t.size, [x, y] = turned(way * (wide(T) - wide(was)) / 2, 0, T.spin * Math.PI / 180);
    return way ? { ...T, x: round(T.x + x / w, 5), y: round(T.y + y / h, 5) } : T;
  }
  /* Um estilo num texto, ou num texto novo, sem T. Fica o que já é da pessoa: as palavras, se
     ela escreveu (`typed`), o lugar e o giro, se ela moveu, e a largura que ela deu. */
  function dress(T, style, w, h, area) {
    const now = { ...Lettering.BASE, place: [0.5, 0.5], ...style, typed: !!T?.typed };
    if (now.typed) now.say = T.say;
    if (T && !T.place) Object.assign(now, { x: T.x, y: T.y, spin: T.spin, place: null });
    if (!T || T.want) return settle({ ...now, want: now.size }, w, h, area);
    const wide = t => { const [a, , c] = Lettering.lay(t).box; return c - a; };
    now.wrap = T.wrap;
    return settle({ ...now, want: 0, size: round(within(wide(T) * T.size / wide(now), ...SIZE), 1) }, w, h, area);
  }

  return { SIZE, of, out, has, handles, grab, cursor, drag, settle, placeOf, keep, dress };
})();

if (typeof module !== "undefined") module.exports = TextBox;
