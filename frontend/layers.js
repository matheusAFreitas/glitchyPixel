"use strict";
/* glitchyPixel: camadas.
   Cada camada é um glitch completo (as curvas e os efeitos do Engine) aplicado
   sobre as camadas de baixo, ou sobre a foto original, e misturado a elas por
   modo, opacidade e máscara. A lista vai de baixo para cima, e embaixo de todas
   está a foto. Nada aqui toca na tela: quem roda é worker.js.

   Uma camada: { id, on, opacity: 0 a 100, mode: chave de MODES,
     over: "below" (as de baixo) ou "photo" (a foto original),
     keep: "below" ou "color", o que aparece onde a máscara protege,
     fx: o estado do Engine } */
const Layers = (() => {
  const NEW = { on: true, opacity: 100, mode: "normal", over: "below", keep: "below" };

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

  /* ---------- pré-visualização ----------
     Guarda o resultado de cada camada: mexer numa só refaz ela e as de cima, e
     mexer em opacidade, mistura ou máscara não refaz o glitch. Cada imagem
     calculada ganha um número (os campos que terminam em V), e é por ele que
     uma camada sabe se o que está embaixo dela mudou. */
  function renderer() {
    let raw = null, photo = null, w = 0, h = 0, photoV = 0, devKey = "", stamp = 0, spare = null;
    let sent = {};              // números do que a tela já recebeu
    const kept = new Map();     // id da camada -> { out, outV, outKey, color, hist, acc, accV, accKey, thumbV }

    // p: { w, h, data } de uma foto comum, ou a versão reduzida do RAW, que é revelada em frame()
    function open(p) {
      ({ w, h } = p); raw = p.lin ? p : null; photo = p.data || new Uint8ClampedArray(w * h * 4);
      spare = new Uint8ClampedArray(w * h * 4); photoV = ++stamp; devKey = ""; sent = {}; kept.clear();
    }

    /* Devolve só o que mudou desde o quadro anterior: `image` (o resultado),
       `photo` (a foto revelada), `input` (o que a camada `sel` recebe), `hist`
       (o histograma dela) e `thumbs`. masks: { id: { v, data } }. */
    function frame({ dev, layers, masks, sel, thumb }) {
      const res = { w, h, hist: null, thumbs: [] };
      if (raw && JSON.stringify(dev) !== devKey) {
        devKey = JSON.stringify(dev); Develop.preview(raw, dev, photo); photoV = ++stamp;
      }
      for (const id of kept.keys()) if (!layers.some(l => l.id === id)) kept.delete(id);
      let below = photo, belowV = photoV;
      for (const l of layers) {
        const m = masks[l.id] || null, tint = !!m && l.keep === "color";
        const src = l.over === "photo" ? photo : below, srcV = l.over === "photo" ? photoV : belowV;
        if (l.id === sel && srcV !== sent.input) { sent.input = srcV; res.input = src.slice(); }
        if (!l.on && l.id !== sel) continue;       // a escolhida é calculada mesmo escondida, por causa do histograma
        if (!kept.has(l.id)) kept.set(l.id, { out: new Uint8ClampedArray(w * h * 4) });
        const c = kept.get(l.id), outKey = srcV + (tint ? " color " : " ") + JSON.stringify(l.fx);
        if (c.outKey !== outKey) {
          c.outKey = outKey; c.outV = ++stamp; c.hist = new Uint32Array(3 * 256);
          c.color = tint ? c.color || new Uint8ClampedArray(w * h * 4) : null;
          const out = Engine.run(src, w, h, 1, l.fx, Engine.lutsFor(l.fx).u, { hist: c.hist, bufA: c.out, bufB: spare, color: c.color });
          if (out === spare) { spare = c.out; c.out = out; }
        }
        if (l.id === sel) res.hist = c.hist;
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
      return res;
    }

    // uma lista de camadas aplicada numa miniatura da foto, para as predefinições
    function tile({ layers, tw, th }) {
      const small = crop(photo, w, h, tw, th);
      return full(small.data, tw, th, small.s, layers, () => null);
    }
    return { open, frame, tile };
  }

  /* recorta o meio da foto na proporção pedida e reduz pela média; s é a escala em relação à foto */
  function crop(src, w, h, tw, th) {
    const s = Math.max(tw / w, th / h), x0 = (w - tw / s) / 2, y0 = (h - th / s) / 2, out = new Uint8ClampedArray(tw * th * 4);
    const n = Math.max(1, Math.min(6, Math.round(1 / s)));      // n × n amostras por ponto
    for (let y = 0, o = 0; y < th; y++) for (let x = 0; x < tw; x++, o += 4) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const sx = Math.min(w - 1, (x0 + (x + (i + 0.5) / n) / s) | 0), sy = Math.min(h - 1, (y0 + (y + (j + 0.5) / n) / s) | 0), q = (sy * w + sx) * 4;
        r += src[q]; g += src[q + 1]; b += src[q + 2];
      }
      const k = 1 / (n * n); out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k; out[o + 3] = 255;
    }
    return { data: out, s };
  }

  /* ---------- a pilha inteira de uma vez, sem guardar nada: exportação e miniaturas ----------
     maskFor(camada) devolve a máscara no tamanho da foto, ou null. `photo` vira
     rascunho assim que ninguém mais precisa dela: em 32 MP, cada cópia são 128 MB. */
  function full(photo, w, h, s, layers, maskFor, step) {
    let list = layers.filter(l => l.on && l.opacity > 0);
    // uma camada que cobre tudo e parte da foto esconde as de baixo
    const masked = new Map(list.map(l => [l, !!maskFor(l, true)]));
    const cover = list.map(l => isPlain(l, masked.get(l)) && l.over === "photo").lastIndexOf(true);
    list = list.slice(Math.max(0, cover));
    const pool = [], take = () => pool.pop() || new Uint8ClampedArray(photo.length);
    let acc = photo;
    list.forEach((l, i) => {
      if (step) step(i + 1, list.length);
      const luts = Engine.lutsFor(l.fx).u, src = l.over === "photo" ? photo : acc;
      const photoBusy = list.slice(i + 1).some(n => masked.get(n) || n.over === "photo");
      const drop = buf => { if (buf !== photo || !photoBusy) pool.push(buf); };
      if (isPlain(l, masked.get(l)) && (src !== photo || !photoBusy)) {
        const spare = take(), out = Engine.run(src, w, h, s, l.fx, luts, { inPlace: true, bufA: spare });
        pool.push(out === src ? spare : src);
        if (acc !== src) drop(acc);
        acc = out; return;
      }
      const tint = masked.get(l) && l.keep === "color" ? take() : null, a = take(), b = take();
      const out = Engine.run(src, w, h, s, l.fx, luts, { bufA: a, bufB: b, color: tint });
      pool.push(out === a ? b : a);
      let mask = maskFor(l);
      if (tint) { Mask.blend(out, tint, out, mask); mask = null; pool.push(tint); }
      blend(out, acc, out, l.mode, l.opacity, mask);
      drop(acc); acc = out;
    });
    return acc;
  }

  /* job: { data, w, h, scale, layers, masks, guide: { data, w, h }, type }. `guide` é a
     foto da pré-visualização, onde as máscaras foram pintadas. */
  async function exportFile(job, step) {
    const { data, w, h, guide } = job, m = job.masks;
    const maskFor = (l, ask) => (!m[l.id] ? null : ask ? true : Mask.upscale(m[l.id].data, guide.data, guide.w, guide.h, data, w, h));
    const out = full(data, w, h, job.scale, job.layers, maskFor, step);
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d").putImageData(new ImageData(out, w, h), 0, 0);
    return c.convertToBlob({ type: job.type, quality: 0.95 });
  }

  /* ---------- atende os pedidos da tela ----------
     Devolve [resposta, buffers a transferir]. As máscaras ficam guardadas aqui:
     a tela só manda de novo os dados da que mudou. */
  function server() {
    const R = renderer();
    let masks = {};
    return async (job, step) => {
      if (job.do === "open") { masks = {}; R.open(job.photo); return [null, []]; }
      if (job.do === "tile") { const d = R.tile(job); return [d, [d.buffer]]; }
      if (job.do === "export") return [await exportFile(job, step), []];
      masks = Object.fromEntries(Object.entries(job.masks).map(([id, m]) => [id, m.data ? m : masks[id]]));
      const r = R.frame({ ...job, masks });
      return [r, [r.image, r.photo, r.input, ...r.thumbs.map(t => t[1])].filter(Boolean).map(a => a.buffer)];
    };
  }

  return { NEW, MODES, blend, renderer, full, crop, server };
})();

if (typeof module !== "undefined") module.exports = Layers;
