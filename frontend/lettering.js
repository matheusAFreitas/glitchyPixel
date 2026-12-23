"use strict";
/* glitchyPixel: o texto em cima da foto, com a cara dos textos de edits (dreamcore,
   weirdcore, breakcore, glitchcore e companhia). O navegador desenha as letras, e o
   estrago nelas é feito aqui, ponto a ponto. Roda no worker; a página usa só as medidas.

   Um texto é o que difere de BASE. `size` é a altura de uma maiúscula, em px da
   pré-visualização, e x e y são o centro dele, de 0 a 1 na foto. As outras medidas são
   em partes de size (100 = a altura de uma maiúscula) e os sorteios contam por letra ou
   por essas partes: o texto cresce com tudo que tem, e a foto exportada sai igual à
   tela. Os estilos prontos ficam em styles.js. */
const Lettering = (() => {
  const { hash2, vnoise } = Engine;

  // chave guardada na edição -> [o nome na lista, o arquivo]. `mix` sorteia uma de MIX para cada letra
  const FONTS = {
    sans: ["Reta", "arimo"], serif: ["Com serifa", "tinos"], italic: ["Serifa inclinada", "tinos-italic"], comic: ["Gibi", "comic-relief"],
    tall: ["Alta e grossa", "anton"], dela: ["Gorda", "dela-gothic-one"], reggae: ["Rasgada", "reggae-one"], bubble: ["Bolha", "bagel-fat-one"],
    wide: ["Larga", "syncopate"], tech: ["Futurista", "goldman"], glitch: ["Quebrada", "rubik-glitch"], pixel: ["Pixel", "pixelify-sans"],
    bit: ["Pixel miúda", "silkscreen"], scan: ["Monitor velho", "workbench"], term: ["Terminal", "vt323"], osd: ["Pixel japonesa", "dotgothic16"],
    digits: ["Relógio digital", "dseg7"], goth: ["Gótica", "manufacturing-consent"], jacq: ["Gótica de pixel", "jacquard-24"], metal: ["Metal", "metal"],
    script: ["Caligrafia", "pinyon-script"], hand: ["À mão", "covered-by-your-grace"], rough: ["Pincel seco", "rock-salt"], type: ["Máquina de escrever", "special-elite"],
    mix: ["Misturadas", ""]
  };
  const MIX = ["sans", "serif", "tall", "dela", "type", "bubble", "goth", "comic", "tech"];
  const SQUARE = ["pixel", "bit", "scan", "term", "osd", "jacq"];      // feitas de quadradinhos: o contorno delas tem quina

  // typed: as palavras são da pessoa. want e place: o tamanho e o lugar que ainda são do app (ver textbox.js).
  // title: o título da janela de erro num texto de uma linha só; "Erro" é o dos textos da 1.11.0, que não o traziam
  const BASE = {
    say: "", typed: false, want: 0, place: null, font: "sans", size: 90, x: 0.5, y: 0.5, spin: 0, wrap: 0, align: "center",      // wrap: até onde vai a linha, em alturas de maiúscula; 0 não quebra
    caps: "as", track: 0, lead: 100, tall: 100, slant: 0, arch: 0,
    fill: "flat", ink: "#ffffff", ink2: "#ff4fa0", edge: 0, edgeInk: "#000000", edge2: 0, edge2Ink: "#ffffff",
    deep: 0, deepTurn: 315, deepInk: "#000000", glow: 0, glowInk: "#ffffff", back: "none", backInk: "#000000", title: "Erro",
    split: 0, splitTurn: 0, slice: 0, wave: 0, melt: 0, pixel: 0, holes: 0, scan: 0, blur: 0, loose: 0, marks: 0,
    echo: 0, echoX: 30, echoY: 30, echoLook: "same", echoInk: "#ff4fa0", echoBoth: false, charm: "none", charms: 6, charmInk: "#ffffff",
    seed: 1977
  };

  /* ---------- fontes ----------
     Cada uma só é lida quando um texto a usa. Enquanto não chega, não dá para medir. */
  const shelf = typeof document !== "undefined" ? document.fonts : typeof self !== "undefined" ? self.fonts : null;
  const asked = new Map(), here = new Set();
  const familyOf = k => `"gp ${k}", "Segoe UI Emoji", "Yu Gothic UI", "Meiryo", sans-serif`;
  const fontsOf = T => (T.font === "mix" ? MIX : [T.font in FONTS ? T.font : BASE.font]);
  function load(texts) {
    return Promise.all([...new Set(texts.flatMap(fontsOf))].map(k => {
      if (!asked.has(k)) {
        const f = new FontFace("gp " + k, `url(fonts/${FONTS[k][1]}.woff2)`);
        shelf.add(f); asked.set(k, f.load().catch(err => console.error("fonte " + k, err)).then(() => { here.add(k); }));
      }
      return asked.get(k);
    }));
  }
  const loaded = T => fontsOf(T).every(k => here.has(k));

  /* ---------- medidas ----------
     Tudo em alturas de maiúscula, a partir de letras de 1000 px: as mesmas em qualquer escala. */
  const REF = 1000, EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;
  const sheet = (w, h) => {
    const g = new OffscreenCanvas(Math.max(1, w), Math.max(1, h)).getContext("2d", { willReadFrequently: true });
    g.fontKerning = "normal"; g.textRendering = "geometricPrecision";
    return g;
  };
  let ruler = null;
  const sizes = new Map(), heights = new Map();
  function measure(font, text) {
    const key = font + " " + text;
    if (sizes.has(key)) return sizes.get(key);
    ruler ||= sheet(1, 1); ruler.font = `${REF}px ${familyOf(font)}`;
    if (!heights.has(font) || !here.has(font)) heights.set(font, ruler.measureText(font === "digits" ? "8" : "H").actualBoundingBoxAscent || REF * 0.7);
    const m = ruler.measureText(text), k = 1 / heights.get(font), size = { w: m.width * k, l: -m.actualBoundingBoxLeft * k, r: m.actualBoundingBoxRight * k, t: -m.actualBoundingBoxAscent * k, b: m.actualBoundingBoxDescent * k };
    if (sizes.size > 5000) sizes.clear();
    if (here.has(font)) sizes.set(key, size);      // antes de a fonte chegar, as medidas são de outra
    return size;
  }
  const bodyOf = font => { measure(font, "H"); return REF / heights.get(font); };       // o corpo da letra que dá uma maiúscula de altura 1

  /* ---------- as letras no lugar ---------- */
  const cutter = new Intl.Segmenter("pt-BR", { granularity: "grapheme" }), letters = text => Array.from(cutter.segment(text), s => s.segment);
  function cased(text, how) {
    if (how === "up") return text.toLocaleUpperCase("pt-BR");
    if (how === "low") return text.toLocaleLowerCase("pt-BR");
    if (how !== "mix") return text;
    let n = 0;
    return letters(text).map(c => (/\p{L}/u.test(c) ? (n++ % 2 ? c.toLocaleUpperCase("pt-BR") : c.toLocaleLowerCase("pt-BR")) : c)).join("");
  }
  // quanto cada letra anda, já com o ajuste entre ela e a seguinte
  function steps(font, cs, track) {
    return cs.map((c, i) => {
      const next = cs[i + 1], { w } = measure(font, c);
      return w + track + (next && font !== "mix" ? measure(font, c + next).w - w - measure(font, next).w : 0);
    });
  }
  // as letras de um parágrafo e onde cada uma começa. Ajeitar um texto passa muitas vezes pelo mesmo
  const spreads = new Map();
  function spread(text, font, track) {
    const key = [font, track, text].join("\n");
    if (spreads.has(key)) return spreads.get(key);
    const cs = letters(text), at = [0];
    for (const w of steps(font, cs, track)) at.push(at[at.length - 1] + w);
    if (spreads.size > 60) spreads.clear();
    if (here.has(font)) spreads.set(key, { cs, at });
    return { cs, at };
  }
  // [começo, fim] de cada linha de até `wrap`; uma palavra maior que isso é partida
  function broken({ cs, at }, track, wrap) {
    if (!wrap) return [[0, cs.length]];
    const lines = [], wide = (a, b) => at[b] - at[a] - track;
    let from = 0;
    for (let i = 0; i < cs.length;) {
      let end = i;
      while (end < cs.length && cs[end].trim()) end++;
      if (i > from && wide(from, end) > wrap) { lines.push([from, i]); from = i; }
      if (wide(i, end) > wrap) for (let k = from + 1; k < end; k++) if (wide(from, k + 1) > wrap) { lines.push([from, k]); from = k; }
      while (end < cs.length && !cs[end].trim()) end++;
      i = end;
    }
    lines.push([from, cs.length]);
    return lines.map(([a, b]) => { while (b > a && !cs[b - 1].trim()) b--; return [a, b]; });
  }
  // o texto antes de virar linhas. Na janela de erro, a primeira é o título
  function parts(T) {
    const font = T.font in FONTS ? T.font : BASE.font, only = font === "mix" ? "sans" : font, paper = T.back === "paper", track = T.track / 100 + (paper ? 0.22 : 0);
    const paras = cased(T.say.normalize("NFC"), T.caps).split("\n"), title = T.back === "window" && paras.length > 1 ? paras.shift() : null;
    return { font, only, paper, track, title, paras: paras.map(p => spread(p, only, track)) };
  }
  // em quantas linhas ele fica, e a largura da palavra mais comprida, em alturas de maiúscula
  function rows(T) { const { paras, track } = parts(T); return paras.reduce((n, p) => n + broken(p, track, T.wrap).length, 0); }
  function longest(T) {
    const { paras, track } = parts(T);
    let most = 0.2;
    for (const { cs, at } of paras) for (let i = 0, from = 0; i < cs.length; i++) if (cs[i].trim()) most = Math.max(most, at[i + 1] - at[from] - track); else from = i + 1;
    return most;
  }

  const MARKS = [..."´`^~¨¯°¸"], PAPERS = [["#f3efe4", "#141414"], ["#141414", "#f3efe4"], ["#d3232a", "#ffffff"], ["#f0c419", "#141414"], ["#cfd8dc", "#20304f"], ["#f3efe4", "#d3232a"], ["#e7b9c8", "#2a0d18"], ["#ffffff", "#141414"]];
  const PX = 0.11;                           // um "px" da janela de erro: a maiúscula dela tem uns 9
  /* Onde fica cada letra. Uma letra é { c, font, x, y: o meio dela, ox, oy: de lá até onde
     o navegador a desenha, w, turn, grow, ink: a tinta em volta do meio, n: a ordem dela }.
     A forma de todas é esticada e inclinada por `shape`, em volta do meio. */
  function lay(T) {
    const { font, only, paper, track, title, paras } = parts(T), one = n => (font === "mix" ? MIX[Math.floor(hash2(n, 31, T.seed) * MIX.length)] : font);
    const pitch = 1.5 * T.lead / 100, tall = T.tall / 100, lean = Math.tan(T.slant * Math.PI / 180) * tall;
    const lines = paras.flatMap(p => broken(p, track, T.wrap).map(([a, b]) => { const cs = p.cs.slice(a, b); return { cs, at: steps(only, cs, track) }; }));
    for (const l of lines) l.w = Math.max(0, l.at.reduce((a, b) => a + b, 0) - track);
    const W = Math.max(0.2, ...lines.map(l => l.w)), H = 1 + (lines.length - 1) * pitch, list = [];
    let n = 0;
    lines.forEach((l, row) => {
      let x = T.align === "left" ? -W / 2 : T.align === "right" ? W / 2 - l.w : -l.w / 2;
      l.x = x; l.y = -H / 2 + 1 + row * pitch;
      l.cs.forEach((c, i) => {
        const step = l.at[i];
        if (c.trim()) {
          const f = one(n), { w } = measure(f, c), k = T.loose / 100, dice = q => hash2(n, q, T.seed) - 0.5;
          list.push({ c, n, font: f, x: x + (measure(only, c).w) / 2 + dice(1) * 0.5 * k, y: l.y - 0.5 + dice(2) * 1.1 * k, w, ox: -w / 2, oy: 0.5,
            turn: dice(3) * (1.2 * k + (paper ? 0.3 : 0)), grow: 1 + dice(4) * (0.9 * k + (paper ? 0.35 : 0)) });
          n++;
        }
        x += step;
      });
    });
    // em arco, as letras viram junto com a linha
    if (T.arch) {
      const bend = T.arch / 100 * Math.PI, R = W / bend;
      for (const q of list) { const a = q.x / R, r = R - q.y; q.x = r * Math.sin(a); q.y = R - r * Math.cos(a) - R * (1 - Math.cos(bend / 2)) / 2; q.turn += a; }
    }
    // as marcas empilhadas em cima e embaixo das letras, como num texto zalgo
    const main = list.length;
    if (T.marks) for (const q of list.slice(0, main)) for (const side of [-1, 1]) {
      const many = Math.round(hash2(q.n, side + 60, T.seed) * T.marks / 100 * 6);
      for (let i = 0; i < many; i++) {
        const dice = k => hash2(q.n * 16 + i, k + side, T.seed), c = MARKS[Math.floor(dice(70) * MARKS.length)], m = measure(q.font, c), grow = 0.9 + dice(73) * 0.9;
        list.push({ c, n: q.n, font: q.font, mark: true, x: q.x + (dice(76) - 0.5) * q.w, y: q.y + side * (0.72 + i * 0.27 + dice(79) * 0.12), w: m.w, ox: -(m.l + m.r) / 2, oy: -(m.t + m.b) / 2, turn: (dice(82) - 0.5) * 0.7, grow });
      }
    }
    for (const q of list) { const m = measure(q.font, q.c), pad = paper && !q.mark ? 0.16 : 0; q.ink = [q.ox + m.l - pad, q.oy + m.t - pad, q.ox + m.r + pad, q.oy + m.b + pad]; if (pad) { q.ink[1] = Math.min(q.ink[1], -0.5 - pad); q.ink[3] = Math.max(q.ink[3], 0.5 + pad); } }
    const G = { list, lines, W, H, pitch, shape: [1, 0, -lean, tall], paper, font: list[0]?.font || only };
    if (T.back === "window") frameWindow(G, T, title);
    G.box = G.window ? G.window.box : boxOf(G, T);
    return G;
  }
  // a matriz que leva uma letra desenhada em volta de (0, 0) ao lugar dela
  function place(q, [, , c, d]) {
    const co = Math.cos(q.turn) * q.grow, si = Math.sin(q.turn) * q.grow;
    return [co, si, co * c - si * d, si * c + co * d, q.x + c * q.y, d * q.y];
  }
  // o retângulo reto em volta da tinta de uma letra, já no lugar dela
  function around(q, shape) {
    const [a, b, c, d, e, f] = place(q, shape), [l, t, r, u] = q.ink, xs = [a * l + c * t, a * r + c * t, a * l + c * u, a * r + c * u], ys = [b * l + d * t, b * r + d * t, b * l + d * u, b * r + d * u];
    return [Math.min(...xs) + e, Math.min(...ys) + f, Math.max(...xs) + e, Math.max(...ys) + f];
  }
  // o que contém a tinta de todas e as tarjas; as marcas de zalgo ficam de fora
  function boxOf(G, T) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const add = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
    for (const q of G.list) if (!q.mark) { const [x0, y0, x1, y1] = around(q, G.shape); add(x0, y0); add(x1, y1); }
    if (T.back === "bar") for (const r of bars(G)) for (const x of [r[0], r[2]]) for (const y of [r[1], r[3]]) add(x + G.shape[2] * y, G.shape[3] * y);
    return box[0] > box[2] ? [-0.5, -0.5, 0.5, 0.5] : box;
  }
  const bars = G => G.lines.filter(l => l.w > 0).map(l => [l.x - 0.4, l.y - 1.32, l.x + l.w + 0.4, l.y + 0.42]);

  /* A janela de erro dos Windows antigos. Com duas linhas ou mais, a primeira é o título. */
  function frameWindow(G, T, title) {
    const p = PX, icon = 32 * p, gap = 13 * p, name = title === null ? T.title : title, long = letters(name).reduce((x, c) => x + measure(G.font, c).w, 0);
    const wide = Math.max(gap * 2 + icon + 14 * p + G.W, long + 46 * p, 120 * p), high = 22 * p + gap + Math.max(icon, G.H + 0.3) + 12 * p + 23 * p + 11 * p, x0 = -wide / 2, y0 = -high / 2;
    const left = x0 + gap + icon + 14 * p + G.W / 2, middle = y0 + 22 * p + gap + Math.max(icon, G.H + 0.3) / 2;
    for (const q of G.list) { q.x += left; q.y += middle; }
    for (const l of G.lines) { l.x += left; l.y += middle; }
    G.window = { box: [x0, y0, x0 + wide, y0 + high], name, icon: [x0 + gap, middle - icon / 2, icon] };
    G.shape = [1, 0, 0, 1];
  }

  /* ---------- as cores ---------- */
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), mixed = (a, b, k) => { const [p, q] = [rgb(a), rgb(b)]; return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * k)).join()})`; };
  const RAINBOW = ["#ff2a2a", "#ff9a1f", "#ffe92e", "#36e04a", "#27c4ff", "#4a4dff", "#e03bff"], CANDY = ["#ff2fa4", "#b8ff1f", "#25e6ff", "#ffe81f", "#b04bff", "#ff7a1f"];
  // os degradês: [posição, cor] ao longo da altura de uma maiúscula
  const RAMPS = {
    fade: ({ ink, ink2 }) => [[0.05, ink], [0.95, ink2]],
    chrome: ({ ink, ink2 }) => [[0, "#ffffff"], [0.2, mixed(ink, "#ffffff", 0.35)], [0.46, mixed(ink, ink2, 0.75)], [0.5, ink2], [0.54, "#ffffff"], [0.68, ink], [0.88, mixed(ink, ink2, 0.8)], [1, mixed(ink, "#ffffff", 0.3)]]
  };
  const inkOf = (T, q) => (T.fill === "two" ? (q.n % 2 ? T.ink2 : T.ink) : CANDY[Math.floor(hash2(q.n, 90, T.seed) * CANDY.length)]);

  /* ---------- o desenho ----------
     `g` é uma folha com o centro do texto em (ox, oy) e U pontos por altura de maiúscula. */
  function pen(g, G, U, ox, oy) {
    const at = (q, run) => {
      const [a, b, c, d, e, f] = place(q, G.shape);
      g.setTransform(a, b, c, d, ox + e * U, oy + f * U); g.font = `${bodyOf(q.font) * U}px ${familyOf(q.font)}`;
      run(q);
    };
    const each = run => { for (const q of G.list) at(q, run); };
    return {
      at, each, still() { g.setTransform(1, 0, 0, 1, ox, oy); },
      fill: () => each(q => g.fillText(q.c, q.ox * U, q.oy * U)),
      // o contorno passa por fora da letra: ele é o dobro da largura, e a letra cobre a metade de dentro
      stroke(wide) { each(q => { g.lineJoin = SQUARE.includes(q.font) ? "miter" : "round"; g.lineWidth = Math.max(0.6, 2 * wide * U) / q.grow; g.strokeText(q.c, q.ox * U, q.oy * U); }); }
    };
  }
  function wipe(g) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.fillStyle = g.strokeStyle = "#000"; }
  // sem meio-tom na borda, como no Paint: cada ponto é da letra ou não é
  function harden(g) {
    const { width: w, height: h } = g.canvas, img = g.getImageData(0, 0, w, h), d = img.data;
    for (let o = 3; o < d.length; o += 4) d[o] = d[o] > 110 ? 255 : 0;
    g.putImageData(img, 0, 0);
  }
  // estende o que está na folha por um caminho reto de (dx, dy) pontos
  function sweep(g, dx, dy) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (let done = 0; done < n;) { const go = Math.min(done + 1, n - done); g.drawImage(g.canvas, Math.round(dx * go / n), Math.round(dy * go / n)); done += go; }
  }

  /* A tinta que escorre: cada gota nasce onde uma letra acaba, { x, y, w, long } em alturas de
     maiúscula a partir do meio do texto. O lugar delas é procurado numa folha à parte, que
     não depende da escala: na foto exportada escorrem as mesmas gotas da tela. */
  const DROP = 0.085;
  function dropsOf(G, T) {
    const pad = T.marks ? 2.5 : 0.3, [x0, y0, x1, y1] = G.box.map((v, i) => (i < 2 ? v - pad : v + pad)), U = Math.min(100, Math.sqrt(8e6 / ((x1 - x0) * (y1 - y0))), 16000 / (x1 - x0), 16000 / (y1 - y0));
    const g = sheet(Math.ceil((x1 - x0) * U), Math.ceil((y1 - y0) * U)), { width: w, height: h } = g.canvas, list = [];
    pen(g, G, U, -x0 * U, -y0 * U).fill();
    const D = g.getImageData(0, 0, w, h).data;
    for (let k = Math.ceil(x0 / DROP); (k + 1) * DROP < x1; k++) {
      const dice = q => hash2(k, q, T.seed + 11), mid = Math.floor(((k + 0.5) * DROP - x0) * U), ends = [];
      if (dice(1) > 0.25 + 0.6 * T.melt / 100) continue;
      for (let y = 1, o = (w + mid) * 4 + 3; y < h; y++, o += w * 4) {
        if (D[o] < 128 && D[o - w * 4] >= 128) ends.push([y / U, Infinity]);
        else if (ends.length && D[o] >= 128 && D[o - w * 4] < 128) ends[ends.length - 1][1] = y / U;
      }
      if (!ends.length) continue;
      // quase sempre por fora da letra: dentro de um "e" ela taparia o vão
      const outer = ends.filter(([y, next]) => next - y > 0.42), from = dice(4) < 0.2 || !outer.length ? ends : outer;
      list.push({ x: k * DROP, y: y0 + from[Math.floor(dice(3) * from.length)][0], w: DROP, long: (0.08 + dice(2) ** 2) * T.melt / 100 * 2.6 });
    }
    return list;
  }
  // uma gota: larga onde sai da letra, mais fina no meio e redonda na ponta. more: quanto o contorno passa dela
  function drop(m, d, more, hard) {
    const x0 = d.x - more, x1 = d.x + d.w + more, top = d.y - 0.6 * d.w - more, end = d.y + d.long + more, r = (x1 - x0) / 2, slim = Math.min(0.16 * d.w, 0.1 * d.long);
    m.beginPath();
    if (hard) m.rect(x0, top, x1 - x0, Math.round(end - top));
    else {
      m.moveTo(x0, top); m.lineTo(x1, top); m.quadraticCurveTo(x1 - slim, d.y + 0.35 * d.long, x1 - slim * 0.3, Math.max(d.y, end - r));
      m.arc((x0 + x1) / 2, Math.max(d.y, end - r), r - slim * 0.3, 0, Math.PI); m.quadraticCurveTo(x0 + slim, d.y + 0.35 * d.long, x0, top);
    }
    m.fill();
  }

  // o texto inteiro, sem o estrago, na folha `g`. hollow: só o contorno das letras, para as cópias
  function draw(g, G, T, U, ox, oy, hard, hollow) {
    const { width: w, height: h } = g.canvas, m = sheet(w, h), P = pen(m, G, U, ox, oy), edge = T.edge / 100, out = edge + T.edge2 / 100, tall = G.shape[3];
    if (T.melt && !G.window && !G.paper) G.drops ||= dropsOf(G, T);
    const drops = (G.drops || []).map(d => ({ x: ox + d.x * U, y: oy + d.y * U, w: d.w * U, long: d.long * U }));
    const spill = more => { if (drops.length) { m.setTransform(1, 0, 0, 1, 0, 0); for (const d of drops) drop(m, d, more, hard); } };
    const fill = () => { P.fill(); spill(0); }, stroke = wide => { P.stroke(wide); spill(Math.max(0.3, wide * U)); };
    const emoji = G.list.some(q => EMOJI.test(q.c));
    // cada demão é desenhada à parte e recebe a cor depois; sem `paint`, ela já vem pintada. top: é a das letras
    const coat = (run, paint, top) => {
      wipe(m); run();
      if (hard) harden(m);
      if (paint) { m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = "source-atop"; if (typeof paint === "string") { m.fillStyle = paint; m.fillRect(0, 0, w, h); } else paint(); }
      // a gota tem a cor do ponto da letra de onde ela sai
      if (top && drops.length) {
        const D = m.getImageData(0, 0, w, h).data; m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = "source-atop";
        for (const d of drops) { const o = (Math.max(0, Math.round(d.y - Math.max(1.5, 0.03 * U))) * w + Math.floor(d.x + d.w / 2)) * 4; m.fillStyle = `rgb(${D[o]},${D[o + 1]},${D[o + 2]})`; drop(m, d, 0.5, hard); }
      }
      if (top && emoji) { m.globalCompositeOperation = "source-over"; P.each(q => { if (EMOJI.test(q.c)) m.fillText(q.c, q.ox * U, q.oy * U); }); }      // com as cores dele
      g.drawImage(m.canvas, 0, 0);
    };
    const line = Math.max(edge, 0.035), outline = () => { stroke(line); m.globalCompositeOperation = "destination-out"; m.fillStyle = "#000"; fill(); };
    if (hollow) { coat(outline, T.ink); return; }
    if (T.back === "bar") coat(() => { m.setTransform(1, 0, G.shape[2], tall, ox, oy); for (const [x0, y0, x1, y1] of bars(G)) m.fillRect(x0 * U, y0 * U, (x1 - x0) * U, (y1 - y0) * U); }, T.backInk);
    if (G.window) { drawWindow(coat, m, P, G, U, ox, oy); coat(fill, T.ink, true); return; }
    if (G.paper) { drawPapers(g, G, T, U, ox, oy, hard); return; }
    const body = () => { if (T.fill === "none") stroke(line); else { if (out) stroke(out); fill(); } };
    if (T.deep) { const a = T.deepTurn * Math.PI / 180, d = T.deep / 100 * U; coat(() => { body(); sweep(m, Math.cos(a) * d, -Math.sin(a) * d); }, T.deepInk); }
    if (T.fill === "none") { coat(outline, T.ink); return; }
    if (T.edge2) coat(() => stroke(out), T.edge2Ink);
    if (T.edge) coat(() => stroke(edge), T.edgeInk);
    if (T.fill === "two" || T.fill === "many") { coat(() => { P.each(q => { m.fillStyle = inkOf(T, q); m.fillText(q.c, q.ox * U, q.oy * U); }); m.fillStyle = "#000"; m.globalCompositeOperation = "destination-over"; spill(0); }, null, true); return; }
    if (T.fill === "flat") { coat(fill, T.ink, true); return; }
    // o degradê recomeça em cada linha; num texto em arco, ele é um só
    coat(fill, () => {
      const [x0, y0, x1, y1] = G.box, rows = T.arch || G.lines.length < 2 ? [[T.arch ? y0 : (G.lines[0].y - 1) * tall, T.arch ? y1 : G.lines[0].y * tall, -oy, h - oy]]
        : G.lines.map((l, i, all) => [(l.y - 1) * tall, l.y * tall, i ? (l.y - 1 - (G.pitch - 1) / 2) * tall * U : -oy, i < all.length - 1 ? (l.y + (G.pitch - 1) / 2) * tall * U : h - oy]);
      for (const [a, b, from, to] of rows) {
        const ramp = T.fill === "rainbow" ? m.createLinearGradient(ox + x0 * U, 0, ox + x1 * U, 0) : m.createLinearGradient(0, oy + a * U, 0, oy + b * U);
        if (T.fill === "rainbow") RAINBOW.forEach((c, i) => ramp.addColorStop(i / (RAINBOW.length - 1), c)); else for (const [k, c] of RAMPS[T.fill](T)) ramp.addColorStop(k, c);
        m.fillStyle = ramp; m.fillRect(0, oy + from, w, to - from + 1);
      }
    }, true);
  }

  // letras recortadas de revista, cada uma no seu pedaço de papel e numa folha do tamanho dele
  function drawPapers(g, G, T, U, ox, oy, hard) {
    for (const q of G.list) {
      const dice = k => hash2(q.n, k, T.seed), [paper, ink] = PAPERS[Math.floor(dice(40) * PAPERS.length)], [l, t, r, b] = q.ink, rag = i => (dice(41 + i) - 0.5) * 0.16;
      const [x0, y0, x1, y1] = around(q, G.shape).map((v, i) => (i < 2 ? Math.floor(v * U - 0.1 * U - 2) : Math.ceil(v * U + 0.2 * U + 2)) + Math.floor(i % 2 ? oy : ox));
      if (x1 <= 0 || y1 <= 0 || x0 >= g.canvas.width || y0 >= g.canvas.height) continue;
      const m = sheet(x1 - x0, y1 - y0), P = pen(m, G, U, ox - x0, oy - y0);
      const coat = (run, paint) => { wipe(m); m.fillStyle = paint; run(); if (hard) harden(m); g.drawImage(m.canvas, x0, y0); };
      const cut = () => P.at(q, () => { m.beginPath(); [[l, t], [r, t], [r, b], [l, b]].forEach(([x, y], i) => m.lineTo((x + rag(i)) * U, (y + rag(i + 4)) * U)); m.fill(); });
      if (!q.mark) { coat(() => { cut(); sweep(m, 0.05 * U, 0.07 * U); m.globalCompositeOperation = "source-in"; m.fillStyle = "#00000073"; m.fillRect(0, 0, x1 - x0, y1 - y0); }, "#000"); coat(cut, paper); }
      coat(() => P.at(q, () => m.fillText(q.c, q.ox * U, q.oy * U)), ink);
    }
  }

  function drawWindow(coat, m, P, G, U, ox, oy) {
    const p = PX * U, [x0, y0, x1, y1] = G.window.box.map(v => v * U), px = v => Math.round(v), rect = (c, a, b, w, h) => { m.fillStyle = c; m.fillRect(px(ox + a), px(oy + b), px(ox + a + w) - px(ox + a), px(oy + b + h) - px(oy + b)); };
    // uma peça em relevo: a luz vem de cima, da esquerda
    const raised = (a, b, w, h) => { rect("#000000", a, b, w, h); rect("#ffffff", a, b, w - p, h - p); rect("#808080", a + p, b + p, w - 2 * p, h - 2 * p); rect("#c0c0c0", a + p, b + p, w - 3 * p, h - 3 * p); };
    const w = x1 - x0, bx = x1 - 21 * p, by = y0 + 5 * p, [ix, iy, is] = G.window.icon.map(v => v * U), okw = 75 * p, okx = (x0 + x1) / 2 - okw / 2, oky = y1 - 34 * p;
    coat(() => {
      m.setTransform(1, 0, 0, 1, 0, 0); raised(x0, y0, w, y1 - y0);
      const blue = m.createLinearGradient(ox + x0, 0, ox + x1, 0); blue.addColorStop(0, "#000080"); blue.addColorStop(1, "#1084d0"); rect(blue, x0 + 3 * p, y0 + 3 * p, w - 6 * p, 18 * p);
      raised(bx, by, 16 * p, 14 * p); raised(okx, oky, okw, 23 * p);
      m.fillStyle = "#e00000"; m.beginPath(); m.arc(ox + ix + is / 2, oy + iy + is / 2, is / 2, 0, 7); m.fill();
      m.lineCap = "butt"; m.strokeStyle = "#ffffff"; m.lineWidth = 4 * p; m.beginPath();
      for (const d of [-1, 1]) { m.moveTo(ox + ix + is / 2 - 7 * p, oy + iy + is / 2 - 7 * p * d); m.lineTo(ox + ix + is / 2 + 7 * p, oy + iy + is / 2 + 7 * p * d); }
      m.stroke(); m.strokeStyle = "#000000"; m.lineWidth = 1.7 * p; m.beginPath();
      for (const d of [-1, 1]) { m.moveTo(ox + bx + 4 * p, oy + by + 6.5 * p - 3.5 * p * d); m.lineTo(ox + bx + 11 * p, oy + by + 6.5 * p + 3.5 * p * d); }
      m.stroke();
    });
    const { font } = G, word = (text, x, y, color) => coat(() => { P.still(); m.font = `${bodyOf(font) * U}px ${familyOf(font)}`; m.fillText(text, x, y); }, color);
    word(G.window.name, x0 + 7 * p, y0 + 16.5 * p, "#ffffff"); word("OK", (x0 + x1) / 2 - measure(font, "OK").w * U / 2, oky + 16 * p, "#000000");
  }

  /* ---------- enfeites ----------
     Desenhos pequenos, sorteados em volta das letras. */
  const CHARMS = {
    spark(g, r) { g.moveTo(0, -r); for (let i = 1; i < 5; i++) { const a = i * Math.PI / 2 - Math.PI / 2; g.quadraticCurveTo(0, 0, Math.cos(a) * r, Math.sin(a) * r); } },
    star(g, r) { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, d = i % 2 ? r * 0.42 : r; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); } },
    heart(g, r) { g.moveTo(0, r * 0.9); g.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.8, -r * 1.15, 0, -r * 0.4); g.bezierCurveTo(r * 0.8, -r * 1.15, r * 1.5, -r * 0.1, 0, r * 0.9); },
    cross(g, r) { const t = r * 0.12; g.moveTo(-t, -r); for (const [x, y] of [[t, -r], [t, -r * 0.42], [r * 0.58, -r * 0.42], [r * 0.58, -r * 0.18], [t, -r * 0.18], [t, r], [-t, r], [-t, -r * 0.18], [-r * 0.58, -r * 0.18], [-r * 0.58, -r * 0.42], [-t, -r * 0.42]]) g.lineTo(x, y); },
    eye(g, r) {
      g.moveTo(-r, 0); g.quadraticCurveTo(0, -r * 1.15, r, 0); g.quadraticCurveTo(0, r * 1.15, -r, 0); g.closePath();
      for (const [d, back] of [[0.44, true], [0.27, false]]) { g.moveTo(r * d, 0); g.arc(0, 0, r * d, 0, 2 * Math.PI, back); }
    }
  };
  // quanto um ponto está longe do retângulo; dentro dele, o contrário de quanto falta para sair
  function gap(x, y, [x0, y0, x1, y1]) {
    const dx = Math.max(x0 - x, x - x1), dy = Math.max(y0 - y, y - y1);
    return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
  }
  function charm(g, G, T, U, ox, oy, hard) {
    const run = CHARMS[T.charm], list = G.window ? [G.window.box] : G.list.filter(q => !q.mark).map(q => around(q, G.shape));
    if (!run || !list.length) return;
    const m = sheet(g.canvas.width, g.canvas.height), done = [];
    m.fillStyle = T.charmInk;
    for (let i = 0; i < T.charms; i++) {
      const r = 0.13 + hash2(i, 7, T.seed + 7) ** 2 * 0.36;
      let best = null;
      // de vários lugares na beira das letras, o que menos cobre as letras e os outros enfeites
      for (let k = 0; k < 30; k++) {
        const dice = q => hash2(i * 64 + k, q, T.seed + 8), [x0, y0, x1, y1] = list[Math.floor(dice(1) * list.length)], off = r * (0.2 + 0.7 * dice(4));
        const x = x0 - 0.7 * r + dice(2) * (x1 - x0 + 1.4 * r), y = dice(3) < 0.6 ? y0 - off : y1 + off;
        const over = Math.min(...list.map(b => gap(x, y, b))) - 0.5 * r, apart = Math.min(0.9, ...done.map(p => Math.hypot(p.x - x, p.y - y) - p.r - r)), good = Math.min(0, over) * 4 + apart;
        if (!best || good > best.good) best = { x, y, r, good };
      }
      done.push(best);
      m.setTransform(1, 0, 0, 1, ox + best.x * U, oy + best.y * U);
      if (T.charm !== "spark") m.rotate((hash2(i, 6, T.seed + 7) - 0.5) * (T.charm === "cross" ? 0.3 : 0.9));
      m.beginPath(); run(m, r * U); m.fill();
    }
    if (hard) harden(m);
    g.drawImage(m.canvas, 0, 0);
  }

  /* ---------- o estrago ----------
     Linhas deslocadas em pedaços ou em onda, falhas na tinta e linhas de TV. */
  // quanto a linha que está a `v` alturas de maiúscula do meio anda para o lado
  function slider(T) {
    const force = T.slice / 100, sway = T.wave / 100, bands = [];
    if (force) for (let v = -40, k = 0; v < 40; k++) {
      const to = v + 0.05 + hash2(k, 1, T.seed + 3) ** 2 * 0.55;
      bands.push([to, hash2(k, 2, T.seed + 3) < 0.25 + 0.45 * force ? (hash2(k, 3, T.seed + 3) - 0.5) * 2 * (0.12 + 1.3 * force * force) : 0]); v = to;
    }
    let i = 0;
    return v => {                            // as linhas são pedidas de cima para baixo
      while (i < bands.length - 1 && v >= bands[i][0]) i++;
      return (bands.length ? bands[i][1] : 0) + (sway ? sway * 0.42 * Math.sin(v * 3.6 + T.seed) + sway * 0.16 * Math.sin(v * 9.7 + T.seed * 2) : 0);
    };
  }
  function slide(g, T, U, oy, hard) {
    const { width: w, height: h } = g.canvas, out = sheet(w, h), of = slider(T);
    out.imageSmoothingEnabled = !hard;
    for (let y = 0, from = 0, was = null; y <= h; y++) {
      const raw = y < h ? of((y + 0.5 - oy) / U) * U : NaN, now = hard ? Math.round(raw) : raw;
      if (now === was) continue;
      if (was !== null) out.drawImage(g.canvas, 0, from, w, y - from, was, from, w, y - from);
      from = y; was = now;
    }
    return out;
  }
  function spoil(g, T, U, ox, oy, hard) {
    const { width: w, height: h } = g.canvas, img = g.getImageData(0, 0, w, h), D = img.data;
    const line = 0.13, dark = T.scan / 100, need = T.holes / 100 * 0.62, soft = hard ? 1e-6 : 0.03;
    // quanto de um pedaço da altura está nas linhas acesas, que ocupam 55 % dela
    const lit = t => Math.floor(t) + Math.min(1, (t - Math.floor(t)) / 0.55);
    for (let y = 0, o = 3; y < h; y++) {
      const v = (y - oy) / U, a = v / line, b = (v + 1 / U) / line, keep = 1 - dark * (1 - (lit(b) - lit(a)) * 0.55 / (b - a));
      for (let x = 0; x < w; x++, o += 4) {
        if (!D[o]) continue;
        let k = keep;
        if (need) { const u = (x - ox) / U, n = vnoise(u * 3 + 90, v * 3 + 90, T.seed + 21) * 0.5 + vnoise(u * 19 + 90, v * 19 + 90, T.seed + 22) * 0.5; k *= Math.max(0, Math.min(1, (n - need) / soft + 0.5)); }
        D[o] *= k;
      }
    }
    g.putImageData(img, 0, 0);
  }

  /* ---------- do texto ao pedaço de foto ----------
     Devolve { x, y, w, h, data, apart }, os pontos RGBA que vão por cima de uma foto de
     w × h na escala s, ou null se nada aparece. apart: quanto o vermelho e o azul se
     afastam, em pontos. As folhas só têm o que cabe na foto, e as de um texto enorme são
     um pouco menos finas que ela, para a memória dar. */
  const MOST = 24e6;
  function render(T, w, h, s) {
    if (!T.say.trim()) return null;
    const G = lay(T), S = T.size * s, turn = T.spin * Math.PI / 180, co = Math.cos(turn), si = Math.sin(turn), hard = T.pixel > 0;
    const cell = hard ? Math.max(1, Math.round(T.pixel / 100 * T.size)) * s : 1, cx = hard ? Math.round(T.x * w / s) * s : T.x * w, cy = hard ? Math.round(T.y * h / s) * s : T.y * h;
    const n = T.echo, both = T.echoBoth ? 1 : 0, ex = T.echoX / 100, ey = T.echoY / 100, glow = T.glow / 100, haze = T.blur / 100 * 0.3 * S;
    // até onde os efeitos vão além das letras, em alturas de maiúscula
    const side = 0.12 + (T.edge + T.edge2) / 100 + T.deep / 100 + (T.marks ? 1.9 : 0) + (T.charm !== "none" ? 1 : 0) + (T.fill === "none" ? 0.1 : 0) + T.loose / 200, across = side + (T.slice ? 0.12 + 1.3 * (T.slice / 100) ** 2 : 0) + T.wave / 100 * 0.6, down = side + T.melt / 100 * 2.9;
    const reach = (glow ? 3 * (0.1 + 0.4 * glow) : 0) + 3 * haze / S + T.split / 100 + 0.1;
    // a parte da foto que o texto pode alcançar, vista de dentro dele
    const seen = [Infinity, Infinity, -Infinity, -Infinity];
    for (const x of [-cx, w - cx]) for (const y of [-cy, h - cy]) { const u = (x * co + y * si) / S, v = (y * co - x * si) / S; seen[0] = Math.min(seen[0], u); seen[1] = Math.min(seen[1], v); seen[2] = Math.max(seen[2], u); seen[3] = Math.max(seen[3], v); }
    const [a, b, c, d] = G.box, far = reach + 1.5 * (T.slice || T.wave || T.melt ? across - side : 0);
    const all = [a - across + Math.min(0, n * ex, -n * ex * both), b - side + Math.min(0, n * ey, -n * ey * both), c + across + Math.max(0, n * ex, -n * ex * both), d + down + Math.max(0, n * ey, -n * ey * both)];
    const u0 = Math.max(all[0], seen[0] - far), v0 = Math.max(all[1], seen[1] - far - T.melt / 100 * 2.9), u1 = Math.min(all[2], seen[2] + far), v1 = Math.min(all[3], seen[3] + far);
    if (u0 >= u1 || v0 >= v1) return null;
    const fine = Math.min(1 / cell, Math.sqrt(MOST / ((u1 - u0) * (v1 - v0) * S * S))), U = S * fine;      // pontos da folha por ponto da foto, e por altura de maiúscula
    // a folha começa num ponto inteiro da foto, para uma sem giro não ser desenhada de novo
    const x0 = Math.floor((cx + u0 * S) * fine) / fine, y0 = Math.floor((cy + v0 * S) * fine) / fine, ox = (cx - x0) * fine, oy = (cy - y0) * fine, W = Math.ceil(ox + u1 * U) + 1, H = Math.ceil(oy + v1 * U) + 1;

    let L = sheet(W, H);
    if (n && T.echoLook !== "same") {
      const one = sheet(W, H); draw(one, G, T.echoLook === "hollow" ? T : { ...T, fill: "flat", ink: T.echoInk, edge: 0, edge2: 0, deep: 0, back: "none" }, U, ox, oy, hard, T.echoLook === "hollow");
      for (let k = n; k > 0; k--) for (const way of both ? [-1, 1] : [1]) { L.globalAlpha = T.echoLook === "fade" ? (1 - k / (n + 1)) ** 1.2 : 1; L.drawImage(one.canvas, Math.round(way * k * ex * U), Math.round(way * k * ey * U)); }
      L.globalAlpha = 1;
    }
    const one = n && T.echoLook === "same" ? sheet(W, H) : L;
    draw(one, G, T, U, ox, oy, hard);
    if (one !== L) { for (let k = n; k > 0; k--) for (const way of both ? [-1, 1] : [1]) L.drawImage(one.canvas, Math.round(way * k * ex * U), Math.round(way * k * ey * U)); L.drawImage(one.canvas, 0, 0); }
    charm(L, G, T, U, ox, oy, hard);
    if (T.slice || T.wave) L = slide(L, T, U, oy, hard);
    if (T.holes || T.scan) spoil(L, T, U, Math.round(ox), Math.round(oy), hard);

    const away = T.split / 100 * S, way = turn - T.splitTurn * Math.PI / 180, apart = away >= 0.5 ? [Math.round(Math.cos(way) * away), Math.round(Math.sin(way) * away)] : null;
    if (!turn && !glow && !haze && fine === 1) return { x: x0, y: y0, w: W, h: H, data: L.getImageData(0, 0, W, H).data, apart };
    // girado, borrado ou com brilho: vai para outra folha, já na posição da foto
    const pad = reach * S, corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => { const dx = x0 + x / fine - cx, dy = y0 + y / fine - cy; return [cx + dx * co - dy * si, cy + dx * si + dy * co]; }), xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
    const px = Math.floor(Math.max(-away - 1, Math.min(...xs) - pad)), py = Math.floor(Math.max(-away - 1, Math.min(...ys) - pad)), pw = Math.ceil(Math.min(w + away + 1, Math.max(...xs) + pad)) - px, ph = Math.ceil(Math.min(h + away + 1, Math.max(...ys) + pad)) - py;
    if (pw <= 0 || ph <= 0) return null;
    // a posição da primeira folha numa outra, k vezes menor que a foto
    const P = sheet(pw, ph), set = (g, k) => g.setTransform(co / fine / k, si / fine / k, -si / fine / k, co / fine / k, (cx - px + (x0 - cx) * co - (y0 - cy) * si) / k, (cy - py + (x0 - cx) * si + (y0 - cy) * co) / k);
    // o brilho, um largo e um justo, é borrado numa folha menor e depois ampliado: de tão macio não se nota, e é bem mais rápido
    if (glow) {
      let sum = null, was = 1;
      for (const r of [0.1 + 0.4 * glow, 0.03 + 0.12 * glow]) {
        const k = Math.max(1, r * S / 4), one = sheet(Math.ceil(pw / k), Math.ceil(ph / k)), far = sum;
        one.imageSmoothingQuality = "medium"; one.filter = `blur(${r * S / k}px)`; set(one, k); one.drawImage(L.canvas, 0, 0);
        sum = sheet(one.canvas.width, one.canvas.height);
        if (far) sum.drawImage(far.canvas, 0, 0, far.canvas.width * was / k, far.canvas.height * was / k);
        for (let i = glow > 0.5 ? 2 : 1; i > 0; i--) sum.drawImage(one.canvas, 0, 0);
        was = k;
      }
      const { width: gw, height: gh } = sum.canvas;
      sum.globalCompositeOperation = "source-in"; sum.fillStyle = T.glowInk; sum.fillRect(0, 0, gw, gh); P.drawImage(sum.canvas, 0, 0, gw * was, gh * was);
    }
    P.imageSmoothingEnabled = !hard; P.imageSmoothingQuality = "high"; P.filter = haze >= 0.3 ? `blur(${haze}px)` : "none"; set(P, 1); P.drawImage(L.canvas, 0, 0);
    return { x: px, y: py, w: pw, h: ph, data: P.getImageData(0, 0, pw, ph).data, apart };
  }

  /* Põe o pedaço sobre a foto: `out` recebe `below` com o texto, e pode ser o próprio
     `below`. blend é o de layers.js, que mistura as cores conforme o modo. */
  function stamp(out, below, w, h, piece, blend, mode, opacity, mask) {
    if (out !== below) out.set(below);
    if (!piece) return out;
    const { x: px, y: py, w: pw, h: ph, data: D, apart } = piece, [dx, dy] = apart || [0, 0], mx = Math.abs(dx), my = Math.abs(dy);
    const x0 = Math.max(0, px - mx), x1 = Math.min(w, px + pw + mx), y0 = Math.max(0, py - my), y1 = Math.min(h, py + ph + my), n = x1 - x0;
    if (n <= 0) return out;
    const top = new Uint8ClampedArray(n * 4), got = new Uint8ClampedArray(n * 4), veil = new Uint8ClampedArray(n * 4), force = opacity / 100;
    const ways = [[dx, dy], [0, 0], [-dx, -dy]];
    for (let y = y0; y < y1; y++) {
      veil.fill(0);
      let any = false;
      // cada cor vem do lugar dela, com a tinta que há lá
      for (let c = 0; c < 3; c++) {
        const [sx, sy] = ways[c], row = y - py - sy;
        if (row < 0 || row >= ph) continue;
        for (let x = Math.max(x0, px + sx), o = (x - x0) * 4 + c, q = (row * pw + x - px - sx) * 4, end = Math.min(x1, px + pw + sx); x < end; x++, o += 4, q += 4) if (D[q + 3]) { top[o] = D[q + c]; veil[o] = D[q + 3]; any = true; }
      }
      if (!any) continue;
      const at = (y * w + x0) * 4, under = below.subarray(at, at + n * 4);
      for (let o = 0; o < n * 4; o++) if (!veil[o]) top[o] = under[o];
      blend(got, under, top, mode, 100, null);
      for (let x = 0, o = 0, p = y * w + x0; x < n; x++, o += 4, p++) {
        const k = mask ? force * mask[p] / 255 : force;
        for (let c = 0; c < 3; c++) if (veil[o + c]) { const b = under[o + c]; out[at + o + c] = b + (got[o + c] - b) * k * veil[o + c] / 255; }
      }
    }
    return out;
  }

  /* ---------- na tela ---------- */
  // o quadro do texto em volta do centro dele, em px da pré-visualização: [x0, y0, x1, y1]
  const frames = new Map();
  function frame(T) {
    if (!loaded(T)) return null;
    const { x, y, size, spin, want, place, ...rest } = T, key = JSON.stringify(rest);
    if (!frames.has(key)) { if (frames.size > 200) frames.clear(); const G = lay(T); frames.set(key, { box: G.box, w: G.W }); }
    return frames.get(key);
  }
  // o tamanho com que o texto cabe em w × h, sem passar de `most`
  function fit(T, w, h, most = Infinity) {
    const [a, b, c, d] = lay(T).box, turn = T.spin * Math.PI / 180, co = Math.abs(Math.cos(turn)), si = Math.abs(Math.sin(turn)), W = c - a, H = d - b;
    return Math.min(most, w / (W * co + H * si), h / (W * si + H * co));
  }
  /* Uma tinta lisa, sem nada em volta, some num fundo parecido com ela. Aí o texto fica com a
     contrária, clara ou escura. data: a imagem de w × h embaixo dele. */
  function suit(T, data, w, h) {
    if (T.fill !== "flat" || T.edge || T.deep || T.glow || T.echo || T.back !== "none") return T;
    const [a, b, c, d] = lay(T).box.map(v => v * T.size), x0 = Math.max(0, Math.floor(T.x * w + a)), x1 = Math.min(w, Math.ceil(T.x * w + c)), y0 = Math.max(0, Math.floor(T.y * h + b)), y1 = Math.min(h, Math.ceil(T.y * h + d));
    const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b, step = Math.max(1, Math.round((x1 - x0) / 60));
    let sum = 0, n = 0;
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const o = (y * w + x) * 4; sum += luma(data[o], data[o + 1], data[o + 2]); n++; }
    if (!n || Math.abs(luma(...rgb(T.ink)) - sum / n) > 80) return T;
    return { ...T, ink: sum / n > 128 ? "#141414" : "#f4f1e8" };
  }
  // escreve no meio de uma miniatura, por cima do que há em `data`, do tamanho que couber
  function sample(T, data, tw, th, blend, mode = "normal", room = 0.84) {
    const flat = { ...T, spin: 0, wrap: 0 }, size = fit(flat, tw * room, th * room), [a, b, c, d] = lay(flat).box, put = { ...flat, size, x: 0.5 - (a + c) / 2 * size / tw, y: 0.5 - (b + d) / 2 * size / th };
    return stamp(data, data, tw, th, render(mode === "normal" ? suit(put, data, tw, th) : put, tw, th, 1), blend, mode, 100, null);
  }
  // o quadradinho de uma camada: as duas primeiras letras, sobre um cinza que não some com elas
  function badge(T, side, blend) {
    const say = T.back === "window" ? T.say : letters(T.say.replace(/\s+/g, "")).slice(0, 2).join(""), dark = T.fill === "flat" && !T.edge && Math.max(...rgb(T.ink)) < 90, data = new Uint8ClampedArray(side * side * 4);
    for (let o = 0; o < data.length; o += 4) { data[o] = data[o + 1] = data[o + 2] = dark ? 190 : 40; data[o + 3] = 255; }
    return sample({ ...T, say, echo: Math.min(T.echo, 2), charm: "none" }, data, side, side, blend);
  }

  return { FONTS, BASE, CHARMS, load, loaded, familyOf, rows, longest, lay, render, stamp, frame, fit, suit, sample, badge };
})();

if (typeof module !== "undefined") module.exports = Lettering;
