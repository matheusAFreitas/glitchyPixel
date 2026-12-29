"use strict";
/* glitchyPixel: camadas.
   Cada camada é um glitch completo (as curvas e os efeitos do Engine) aplicado
   sobre as camadas de baixo, ou sobre a foto original, e misturado a elas por
   modo, opacidade e máscara. A lista vai de baixo para cima, e embaixo de todas
   está a foto. Nada aqui toca na tela: quem roda é worker.js.

   Uma camada: { id, on, opacity: 0 a 100, mode: chave de MODES,
     over: "below" (as de baixo) ou "photo" (a foto original),
     keep: "below" ou "color", o que aparece onde a máscara protege,
     hold: o pixel sorting para na borda da máscara, em vez de levar para fora dela o
       que está protegido. Uma camada com máscara de até a 1.6.0 não tem isto ligado,
     fx: o estado do Engine,
     text: o texto (ver Lettering.BASE), numa camada de texto. Ela não faz glitch: só
       escreve por cima das de baixo } */
const Layers = (() => {
  const NEW = { on: true, opacity: 100, mode: "normal", over: "below", keep: "below", hold: true };

  /* ---------- modos de mistura ----------
     b: valor de baixo, t: valor da camada, de 0 a 255. "color" e "luma" não são
     canal a canal e ficam em blend(). */
  const MODES = {
    normal: null,
    darken: Math.min,
    multiply: (b, t) => (b * t) / 255,
    lighten: Math.max,
    screen: (b, t) => b + t - (b * t) / 255,
    add: (b, t) => b + t,
    overlay: (b, t) => (b < 128 ? (2 * b * t) / 255 : 255 - (2 * (255 - b) * (255 - t)) / 255),
    difference: (b, t) => Math.abs(b - t),
    xor: (b, t) => b ^ t,
    color: null,
    luma: null
  };
  const tables = {};
  function tableOf(mode) {
    if (!MODES[mode]) return null;
    if (!tables[mode]) {
      const f = MODES[mode], t = tables[mode] = new Uint8ClampedArray(65536);
      for (let i = 0; i < 65536; i++) t[i] = f(i >> 8, i & 255);
    }
    return tables[mode];
  }

  const LR = 0.2126, LG = 0.7152, LB = 0.0722;
  // out = baixo + (mistura - baixo) * opacidade * máscara; `out` pode ser um dos dois
  function blend(out, below, top, mode, opacity, mask) {
    const t = tableOf(mode), color = mode === "color", luma = mode === "luma", whole = opacity / 100;
    for (let p = 0, o = 0; o < out.length; p++, o += 4) {
      const a = mask ? (mask[p] * whole) / 255 : whole, br = below[o], bg = below[o + 1], bb = below[o + 2];
      let r = top[o], g = top[o + 1], b = top[o + 2];
      if (t) { r = t[(br << 8) | r]; g = t[(bg << 8) | g]; b = t[(bb << 8) | b]; }
      else if (color || luma) {
        // a cor de uma com o brilho da outra, sem sair de 0 a 255
        const yb = LR * br + LG * bg + LB * bb, yt = LR * r + LG * g + LB * b, y = color ? yb : yt;
        if (luma) { r = br; g = bg; b = bb; }
        const d = color ? yb - yt : yt - yb; r += d; g += d; b += d;
        const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
        if (lo < 0) { const k = y / (y - lo); r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; }
        if (hi > 255) { const k = (255 - y) / (hi - y); r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; }
      }
      out[o] = br + (r - br) * a; out[o + 1] = bg + (g - bg) * a; out[o + 2] = bb + (b - bb) * a; out[o + 3] = 255;
    }
    return out;
  }
  const isPlain = (l, mask) => l.mode === "normal" && l.opacity === 100 && !mask;
  const isHeld = (l, mask) => !!mask && l.hold && l.fx.sortOn;

  /* ---------- máscaras ----------
     Vêm todas juntas, { chave: máscara }. A da camada inteira tem o id dela como chave, e a
     de um efeito só, que diz onde ele pega, o id e o interruptor dele: "3.vhsOn". */
  const limitKey = (id, on) => id + "." + on;
  const ownerOf = key => parseInt(key);
  // as dos efeitos ligados desta camada, em pares [interruptor, máscara]
  const limitsOf = (l, masks) => Object.keys(l.fx).filter(on => l.fx[on] && masks[limitKey(l.id, on)]).map(on => [on, masks[limitKey(l.id, on)]]);

  /* ---------- textos ----------
     Os que estão embaixo de todas as outras camadas contam como parte da foto: as que partem
     dela também pegam neles. */
  const wordsOf = text => ({ ...Lettering.BASE, ...text });

  /* ---------- contorno para o arrasto ----------
     smearLine diz de onde vem o contorno de cada direção: a lista de posições, quando a
     pessoa desenhou, ou "auto", para o app achar na foto. Uma direção que falta é de uma
     edição até a 1.5.1, que procurava sem descontar o ruído. lined() troca tudo pelas
     listas; find(direção, old) devolve o que o app acha, ou null. */
  function lined(fx, find) {
    if (!fx.smearOn || fx.smearFrom !== "edge") return { ...fx, smearLine: null };
    const own = fx.smearLine || {};
    return { ...fx, smearLine: Object.fromEntries(Engine.dirsOf(fx).map(([dir]) => [dir, Array.isArray(own[dir]) ? own[dir] : find(dir, !own[dir])])) };
  }
  // o smearLine de `fx` depois que a pessoa mudou `was`: o app procura o contorno das direções que não começavam nele
  function sought(was, fx) {
    const edged = f => (f.smearFrom === "edge" ? Engine.dirsOf(f).map(([dir]) => dir) : []), old = edged(was);
    const lines = { ...Object.fromEntries(edged(fx).filter(dir => !old.includes(dir)).map(dir => [dir, "auto"])), ...fx.smearLine };
    return Object.keys(lines).length ? lines : null;
  }
  // o que dele serve em outra foto: o desenho fica para trás, e o app procura no lugar
  const unhanded = lines => lines && Object.fromEntries(Object.keys(lines).map(dir => [dir, "auto"]));
  /* Até a 1.5.1, o desenhado era um só, { axis: "y" ou "x", at }, e valia para as duas
     direções daquele eixo. Agora ele é o da direção em que os riscos dele estão indo. */
  function renewed(fx) {
    const old = fx.smearLine;
    if (!old || !old.at) return fx;
    const both = old.axis === "y" ? ["up", "down"] : ["left", "right"], now = both.filter(dir => dir === fx.smearDir);
    return { ...fx, smearLine: Object.fromEntries((now.length ? now : both).map(dir => [dir, old.at])) };
  }

  /* ---------- pré-visualização ----------
     Guarda o resultado de cada camada: mexer numa só refaz ela e as de cima, e
     mexer em opacidade, mistura ou máscara não refaz o glitch, a não ser que o
     pixel sorting pare na máscara. Cada imagem calculada ganha um número (os campos
     que terminam em V), e é por ele que uma camada sabe se o que está embaixo dela
     mudou. */
  function renderer() {
    let raw = null, photo = null, w = 0, h = 0, photoV = 0, devKey = "", stamp = 0, spare = null;
    let last = null;            // a imagem do último quadro
    let sent = {};              // números do que a tela já recebeu
    let found = {};             // direção, e se é do jeito antigo -> contorno que o app achou nesta foto
    const kept = new Map();     // id da camada -> { out, outV, outKey, color, hist, acc, accV, accKey, thumbV }; num texto, `piece` fica no lugar de out, color e hist

    // p: { w, h, data } de uma foto comum, ou a versão reduzida do RAW, que é revelada em frame()
    function open(p) {
      ({ w, h } = p); raw = p.lin ? p : null; photo = p.data || new Uint8ClampedArray(w * h * 4);
      spare = new Uint8ClampedArray(w * h * 4); last = photo; photoV = ++stamp; devKey = ""; sent = {}; found = {}; kept.clear();
    }
    // num RAW, a busca usa a revelação neutra: mexer na exposição não pode mudar o contorno
    function find(dir, old) {
      const key = dir + (old ? " old" : "");
      if (!(key in found)) {
        const plain = raw ? new Uint8ClampedArray(w * h * 4) : photo;
        if (raw) Develop.preview(raw, Develop.NEUTRAL, plain);
        found[key] = Contour.find(plain, w, h, dir, old);
      }
      return found[key];
    }
    // as camadas com o contorno já escrito nelas, para a exportação sair igual à tela
    const ready = layers => layers.map(l => ({ ...l, fx: lined(l.fx, find) }));

    /* Devolve só o que mudou desde o quadro anterior: `image` (o resultado),
       `photo` (a foto revelada), `input` (o que a camada `sel` recebe), `hist`
       (o histograma dela), `line` (os contornos que ela usa) e `thumbs`.
       masks: { chave: { v, data } }. */
    function frame({ dev, layers, masks, sel, thumb }) {
      const res = { w, h, hist: null, line: null, thumbs: [] };
      if (raw && JSON.stringify(dev) !== devKey) {
        devKey = JSON.stringify(dev); Develop.preview(raw, dev, photo); photoV = ++stamp;
      }
      for (const id of kept.keys()) if (!layers.some(l => l.id === id)) kept.delete(id);
      let below = photo, belowV = photoV, ground = photo, groundV = photoV, glitched = false;      // ground: a foto com os textos que estão embaixo de tudo
      for (const l of layers) {
        const m = masks[l.id] || null, tint = !!m && l.keep === "color", held = isHeld(l, m), limits = limitsOf(l, masks);
        const src = l.over === "photo" && !l.text ? ground : below, srcV = l.over === "photo" && !l.text ? groundV : belowV;
        if (l.id === sel && srcV !== sent.input) { sent.input = srcV; res.input = src.slice(); }
        if (l.text) {
          if (!kept.has(l.id)) kept.set(l.id, { acc: new Uint8ClampedArray(w * h * 4) });
          const c = kept.get(l.id), T = wordsOf(l.text), outKey = JSON.stringify(l.text);
          if (c.outKey !== outKey) { c.outKey = outKey; c.outV = ++stamp; c.piece = Lettering.render(T, w, h, 1); }
          if (thumb && c.thumbV !== c.outV) { c.thumbV = c.outV; res.thumbs.push([l.id, Lettering.badge(T, thumb, blend)]); }
          if (!l.on || l.opacity === 0) continue;
          const accKey = [belowV, c.outV, l.mode, l.opacity, m && m.v].join();
          if (c.accKey !== accKey) { c.accKey = accKey; c.accV = ++stamp; Lettering.stamp(c.acc, below, w, h, c.piece, blend, l.mode, l.opacity, m && m.data); }
          below = c.acc; belowV = c.accV;
          if (!glitched) { ground = below; groundV = belowV; }
          continue;
        }
        glitched ||= l.on && l.opacity > 0;
        if (!l.on && l.id !== sel) continue;       // a escolhida é calculada mesmo escondida, por causa do histograma
        if (!kept.has(l.id)) kept.set(l.id, { out: new Uint8ClampedArray(w * h * 4) });
        const c = kept.get(l.id), outKey = srcV + (tint ? " color " : " ") + (held ? m.v + " " : "") + limits.map(([on, { v }]) => on + v + " ").join("") + JSON.stringify(l.fx);
        if (c.outKey !== outKey) {
          c.outKey = outKey; c.outV = ++stamp; c.hist = new Uint32Array(3 * 256);
          c.color = tint ? c.color || new Uint8ClampedArray(w * h * 4) : null;
          const fx = lined(l.fx, find), out = Engine.run(src, w, h, 1, fx, Engine.lutsFor(fx).u, { hist: c.hist, bufA: c.out, bufB: spare, color: c.color, stop: held ? m.data : null, limits: Object.fromEntries(limits.map(([on, { data }]) => [on, data])) });
          c.line = fx.smearLine;
          if (out === spare) { spare = c.out; c.out = out; }
        }
        if (l.id === sel) { res.hist = c.hist; res.line = c.line; }
        if (thumb && c.thumbV !== c.outV) { c.thumbV = c.outV; res.thumbs.push([l.id, crop(c.out, w, h, thumb, thumb).data]); }
        if (!l.on || l.opacity === 0) continue;
        if (isPlain(l, m)) { below = c.out; belowV = c.outV; continue; }
        const accKey = [belowV, c.outV, l.mode, l.opacity, m && m.v, tint].join();
        if (c.accKey !== accKey) {
          c.accKey = accKey; c.accV = ++stamp; c.acc = c.acc || new Uint8ClampedArray(w * h * 4);
          if (tint) blend(c.acc, below, Mask.blend(spare, c.color, c.out, m.data), l.mode, l.opacity, null);
          else blend(c.acc, below, c.out, l.mode, l.opacity, m && m.data);
        }
        below = c.acc; belowV = c.accV;
      }
      if (raw && photoV !== sent.photo) { sent.photo = photoV; res.photo = photo.slice(); }
      if (belowV !== sent.image) { sent.image = belowV; res.image = below.slice(); }
      last = below;
      return res;
    }

    /* um pedaço do último quadro em JPEG, com o lado maior reduzido a `long`: a miniatura
       da edição guardada. É feita aqui porque, na página, o navegador pode esperar até
       1 s para começar a comprimir, e a edição só vai para o disco junto com ela */
    function small({ x, y, w: pw, h: ph, long }) {
      const k = Math.min(1, long / Math.max(pw, ph)), whole = new OffscreenCanvas(pw, ph), c = new OffscreenCanvas(Math.max(1, Math.round(pw * k)), Math.max(1, Math.round(ph * k)));
      whole.getContext("2d").putImageData(new ImageData(last, w, h), -x, -y);
      const p = c.getContext("2d"); p.imageSmoothingQuality = "high"; p.drawImage(whole, 0, 0, c.width, c.height);
      return c.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    }

    // uma lista de camadas em cima da foto limpa, sem tocar no que frame() guarda: o teste com Shift
    const trial = ({ layers }) => full(photo.slice(), w, h, 1, ready(layers), {});

    // uma lista de camadas aplicada numa miniatura da foto, para as predefinições
    function tile({ layers, tw, th }) {
      const small = crop(photo, w, h, tw, th), { x0, y0, s } = small;
      // os mesmos contornos, no pedaço da foto que a miniatura mostra
      const cut = ([dir, at]) => {
        const [n, from, many, start, size, room] = Engine.upright(dir) ? [tw, x0, w, y0, h, th] : [th, y0, h, x0, w, tw];
        return [dir, at && Array.from({ length: n }, (_, i) => Math.max(0, Math.min(1, (at[Math.min(at.length - 1, ((from + (i + 0.5) / s) / many * at.length) | 0)] * size - start) * s / room)))];
      };
      // e o centro da lente, no mesmo lugar da foto
      const moved = ({ smearLine: lines, splitX, splitY, ...fx }) => ({ ...fx, smearLine: lines && Object.fromEntries(Object.entries(lines).map(cut)), splitX: (splitX * w / 100 - x0) * s / tw * 100, splitY: (splitY * h / 100 - y0) * s / th * 100 });
      const put = t => t && { ...t, x: (t.x * w - x0) * s / tw, y: (t.y * h - y0) * s / th };
      return full(small.data, tw, th, s, ready(layers).map(l => ({ ...l, fx: moved(l.fx), text: put(l.text) })), {});
    }
    // um estilo de texto escrito em cima da mesma miniatura, do tamanho que couber
    const look = ({ text, mode, tw, th }) => Lettering.sample(wordsOf(text), crop(photo, w, h, tw, th).data, tw, th, blend, mode);
    return { open, frame, small, trial, tile, look, ready };
  }

  /* recorta o meio da foto, ou só do pedaço `from` dela, na proporção pedida e reduz
     pela média; s é a escala em relação à foto, e x0 e y0 onde o recorte começa nela */
  function crop(src, w, h, tw, th, from = { x: 0, y: 0, w, h }) {
    const s = Math.max(tw / from.w, th / from.h), x0 = from.x + (from.w - tw / s) / 2, y0 = from.y + (from.h - th / s) / 2, out = new Uint8ClampedArray(tw * th * 4);
    const n = Math.max(1, Math.min(6, Math.round(1 / s)));      // n × n amostras por ponto
    for (let y = 0, o = 0; y < th; y++) for (let x = 0; x < tw; x++, o += 4) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const sx = Math.min(w - 1, (x0 + (x + (i + 0.5) / n) / s) | 0), sy = Math.min(h - 1, (y0 + (y + (j + 0.5) / n) / s) | 0), q = (sy * w + sx) * 4;
        r += src[q]; g += src[q + 1]; b += src[q + 2];
      }
      const k = 1 / (n * n); out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k; out[o + 3] = 255;
    }
    return { data: out, s, x0, y0 };
  }

  /* ---------- a pilha inteira de uma vez, sem guardar nada: exportação e miniaturas ----------
     masks: { chave: função que devolve a máscara no tamanho da foto }. Cada uma só é chamada
     na vez da camada dela, com a foto ainda inteira, porque é a cor da foto que guia a
     máscara. `photo` vira rascunho assim que ninguém mais precisa dela: em 32 MP, cada
     cópia são 128 MB. */
  function full(photo, w, h, s, layers, masks, step) {
    let list = layers.filter(l => l.on && l.opacity > 0);
    // uma camada que cobre tudo e parte da foto esconde as de baixo, menos os textos que fazem parte da foto
    const words = list.findIndex(l => !l.text), floor = words < 0 ? list.length : words, cover = list.map(l => !l.text && isPlain(l, masks[l.id]) && l.over === "photo").lastIndexOf(true);
    list = [...list.slice(0, floor), ...list.slice(Math.max(floor, cover))];
    const pool = [], take = () => pool.pop() || new Uint8ClampedArray(photo.length);
    let acc = photo, ground = photo;           // ground: a foto com os textos que estão embaixo de tudo
    list.forEach((l, i) => {
      if (step) step(i + 1, list.length);
      const next = list.slice(i + 1), whole = masks[l.id], photoBusy = next.some(n => masks[n.id] || limitsOf(n, masks).length), groundBusy = next.some(n => n.over === "photo" && !n.text);
      const busy = buf => (buf === photo && photoBusy) || (buf === ground && groundBusy), drop = buf => { if (!busy(buf)) pool.push(buf); };
      if (l.text) {
        const mask = whole ? whole() : null, needed = i < floor ? acc === photo && photoBusy : busy(acc);
        acc = Lettering.stamp(needed ? take() : acc, acc, w, h, Lettering.render(wordsOf(l.text), w, h, s), blend, l.mode, l.opacity, mask);
        if (i < floor) ground = acc;
        return;
      }
      const luts = Engine.lutsFor(l.fx).u, src = l.over === "photo" ? ground : acc, limits = Object.fromEntries(limitsOf(l, masks).map(([on, get]) => [on, get()]));
      if (isPlain(l, whole) && !busy(src)) {
        const spare = take(), out = Engine.run(src, w, h, s, l.fx, luts, { inPlace: true, bufA: spare, limits });
        pool.push(out === src ? spare : src);
        if (acc !== src) drop(acc);
        acc = out; return;
      }
      const tint = whole && l.keep === "color" ? take() : null, a = take(), b = take();
      const held = isHeld(l, whole) ? whole() : null;
      const out = Engine.run(src, w, h, s, l.fx, luts, { bufA: a, bufB: b, color: tint, stop: held, limits });
      pool.push(out === a ? b : a);
      let mask = held || (whole ? whole() : null);
      if (tint) { Mask.blend(out, tint, out, mask); mask = null; pool.push(tint); }
      blend(out, acc, out, l.mode, l.opacity, mask);
      drop(acc); acc = out;
    });
    return acc;
  }

  /* job: { data, w, h, scale, layers, masks, guide: { data, w, h }, crop, type }. `guide`
     é a foto da pré-visualização, onde as máscaras foram pintadas. O corte vem por
     último: { x, y, w, h } em pontos da foto, ou null. As camadas passaram por ready(). */
  async function exportFile(job, step) {
    const { data, w, h, guide } = job;
    const masks = Object.fromEntries(Object.entries(job.masks).map(([key, m]) => [key, () => Mask.upscale(m.data, guide.data, guide.w, guide.h, data, w, h)]));
    const out = full(data, w, h, job.scale, job.layers, masks, step);
    const cut = job.crop || { x: 0, y: 0, w, h }, c = new OffscreenCanvas(cut.w, cut.h);
    c.getContext("2d").putImageData(new ImageData(out, w, h), -cut.x, -cut.y);
    return c.convertToBlob({ type: job.type, quality: 0.95 });
  }

  /* ---------- atende os pedidos da tela ----------
     Devolve [resposta, buffers a transferir]. As máscaras ficam guardadas aqui:
     a tela só manda de novo os dados da que mudou. */
  function server() {
    const R = renderer();
    let masks = {};
    return async (job, step) => {
      // nenhuma conta com texto começa antes de as fontes dele chegarem
      const texts = [job.text, ...(job.layers || []).map(l => l.text)].filter(Boolean).map(wordsOf);
      if (!texts.every(Lettering.loaded)) await Lettering.load(texts);
      if (job.do === "open") { masks = {}; R.open(job.photo); return [null, []]; }
      if (job.do === "tile" || job.do === "look" || job.do === "trial") { const d = R[job.do](job); return [d, [d.buffer]]; }
      if (job.do === "ready") return [R.ready(job.layers), []];
      if (job.do === "small") return [await R.small(job), []];
      if (job.do === "export") return [await exportFile(job, step), []];
      masks = Object.fromEntries(Object.entries(job.masks).map(([id, m]) => [id, m.data ? m : masks[id]]));
      const r = R.frame({ ...job, masks });
      return [r, [r.image, r.photo, r.input, ...r.thumbs.map(t => t[1])].filter(Boolean).map(a => a.buffer)];
    };
  }

  return { NEW, MODES, blend, limitKey, ownerOf, lined, renewed, sought, unhanded, renderer, full, crop, server };
})();

if (typeof module !== "undefined") module.exports = Layers;
