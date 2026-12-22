"use strict";
/* glitchyPixel: editor de curva. O eixo de baixo é o que a curva lê: o brilho da
   foto ou, com cada canal lido separado, quanto a foto tem daquela cor. A altura é
   o que cada valor vira no canal escolhido, e a faixa embaixo mostra as cores disso.
   get(): { fx, luts, hist, pixel, input } do momento; `pixel` é a cor da foto debaixo
   do mouse, que aparece na curva, na faixa e na legenda, e `input` a foto que a
   curva lê, { data, w, area }. changed(): a curva mudou. pointed(): o mouse passou
   pela faixa, ou saiu dela, e o que lit() devolve mudou. */
function makeCurve({ get, changed, pointed }) {
  const { $, el, press, palette } = UI, E = Engine;
  const cv = $("curve"), x = cv.getContext("2d"), strip = $("strip"), ramp = el("canvas");
  const NAMES = { r: "vermelho", g: "verde", b: "azul" }, tones = el("canvas");
  const PAD = 9, RGB = ["r", "g", "b"], COL = { r: "#ff5d5d", g: "#58e07f", b: "#7298ff" }, BACK = { r: "#452a2c", g: "#263d2c", b: "#2b3352" };
  let ch = "r", drag = -1, aim = null;       // aim: { c, at }, o canal e o ponto do eixo que o mouse aponta na faixa

  // em que ponto do eixo cai uma cor da foto, para a curva de cada canal
  function where(fx, rgb) {
    const pre = E.preTable(fx), v = rgb.map(c => pre[c]), Y = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    return v.map(c => E.snap(fx, fx.src === "luma" ? Y : c));
  }
  // o canvas com um ponto para cada ponto da tela, para nada sair borrado
  function fit(c, d) {
    const box = c.getBoundingClientRect(), w = Math.round(box.width * d), h = Math.round(box.height * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return [w, h];
  }

  function draw() {
    const { fx, luts, hist, pixel, input } = get();
    const d = window.devicePixelRatio || 1;
    if (!fx || !cv.offsetWidth) return;
    const [w, h] = fit(cv, d), W = w / d, H = h / d, iw = W - 2 * PAD, ih = H - 2 * PAD, X = v => PAD + v * iw, Y = v => H - PAD - v * ih;
    const luma = fx.src === "luma", at = pixel && where(fx, pixel);
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H);

    if (hist) {
      // média com os vizinhos, porque exposição e contraste deixam buracos; o preto e o branco estourados ficam de fora
      const seen = hist.subarray(256 * RGB.indexOf(ch), 256 * RGB.indexOf(ch) + 256), many = seen.length - 1;
      const level = Array.from(seen, (n, i) => { if (!i || i === many) return n; const near = seen.subarray(Math.max(1, i - 2), Math.min(many, i + 3)); return near.reduce((a, b) => a + b) / near.length; });
      const top = Math.max(1, ...level.slice(1, many));
      x.fillStyle = luma ? "#333336" : BACK[ch]; x.beginPath(); x.moveTo(X(0), Y(0));
      level.forEach((n, i) => x.lineTo(X(i / many), Y(Math.min(1, Math.sqrt(n / top)) * 0.92)));
      x.lineTo(X(1), Y(0)); x.fill();
    }
    x.strokeStyle = "#3d3d41"; x.lineWidth = 1; x.beginPath();
    for (let k = 0; k <= 4; k++) {
      const a = Math.round(X(k / 4)) + 0.5, b = Math.round(Y(k / 4)) + 0.5;
      x.moveTo(a, Y(0)); x.lineTo(a, Y(1)); x.moveTo(X(0), b); x.lineTo(X(1), b);
    }
    x.stroke();

    const line = (v, color) => { x.strokeStyle = color; x.beginPath(); x.moveTo(X(v), Y(0)); x.lineTo(X(v), Y(1)); x.stroke(); };
    if (at && !luma) RGB.forEach((c, i) => { if (c !== ch) line(at[i], BACK[c]); });
    if (at) line(at[RGB.indexOf(ch)], "#eeeeec"); else if (aim) line(aim.at, "#eeeeec");
    const dot = (px, py, r, fill, line) => { x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = fill; x.fill(); if (line) { x.lineWidth = 2; x.strokeStyle = line; x.stroke(); } };
    for (const c of RGB.filter(c => c !== ch).concat(ch)) {
      const f = luts.f[c], on = c === ch, v = at && at[RGB.indexOf(c)];
      x.strokeStyle = COL[c]; x.globalAlpha = on ? 1 : 0.45; x.lineWidth = on ? 2.25 : 1.25; x.lineJoin = "round"; x.beginPath();
      for (let i = 0; i < E.LUTN; i += 2) x.lineTo(X(i / (E.LUTN - 1)), Y(f[i]));
      x.lineTo(X(1), Y(f[E.LUTN - 1])); x.stroke(); x.globalAlpha = 1;
      if (at) dot(X(v), Y(f[Math.round(v * (E.LUTN - 1))]), 3, COL[c]);
    }
    fx.curves[ch].forEach((p, i) => dot(X(p[0]), Y(p[1]), 4.5, i === drag ? COL[ch] : "#19191a", COL[ch]));
    drawStrip(fx, luts, d, at, input);
    const own = aim ? aim.c : ch;
    $("capFrom").textContent = luma ? "escuro" : "pouco " + NAMES[own]; $("capTo").textContent = luma ? "claro" : "muito " + NAMES[own];
    $("capWhat").textContent = aim ? "aceso: o que muda aqui" : luma ? "a cor que cada brilho vira" : "as cores da foto";
    $("capWhat").hidden = !!pixel; $("capPixel").hidden = !pixel;
    if (pixel) [pixel, E.colorsOf([...pixel, 255], fx, luts.u).slice(0, 3)].forEach((c, i) => { $("capPixel").children[i].style.background = `rgb(${c})`; });
  }

  /* A faixa fica embaixo do eixo da curva, no mesmo alinhamento. Uma linha quando
     um brilho só decide as três cores. Quando cada canal é lido separado, a mesma
     cor cai num ponto diferente de cada curva: são três linhas, uma para cada canal,
     e a quarta com as cores que a foto tem em cada ponto da curva escolhida. */
  let rows = [];                             // { c, top, high } de cada linha, em pontos da tela
  function drawStrip(fx, luts, d, at, input) {
    const [w, h] = fit(strip, d), g = strip.getContext("2d"), split = fx.src !== "luma";
    const one = Math.max(1, Math.round(d)), left = Math.round(PAD * d), wide = w - 2 * left, room = h - Math.round(6 * d);
    const high = split ? Math.round(8 * d) : room;
    rows = split ? RGB.map((c, k) => ({ c, top: k * (high + one), high })) : [{ c: ch, top: 0, high }];
    palette(ramp, fx, split);
    g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = false;
    rows.forEach((r, k) => g.drawImage(ramp, 0, k, ramp.width, 1, left, r.top, wide, r.high));
    if (split) {
      const top = 3 * (high + one) + one;
      rows.push({ c: ch, top, high: room - top });
      drawTones(fx, luts, input); g.drawImage(tones, left, top, wide, room - top);
    }
    for (const { c, top, high } of rows) {
      if (split) { g.fillStyle = COL[c]; g.fillRect(left - 5 * one, top, 3 * one, high); }
      if (!at) continue;
      const px = left + Math.round(at[RGB.indexOf(c)] * wide);
      g.fillStyle = "#000"; g.fillRect(px - 2 * one, top, 4 * one, high); g.fillStyle = "#fff"; g.fillRect(px - one, top, 2 * one, high);
    }
  }

  /* As cores da foto, arrumadas pelo que a curva escolhida lê: em cada coluna ficam
     as cores que os pontos daquele valor têm agora. Somar as três linhas de cima no
     mesmo lugar só daria certo para os cinzas. As cores são juntadas em grupos por
     tom, e a raiz da quantidade faz uma luz pequena também aparecer. Onde a foto não
     tem nada, fica o que um cinza daquele valor viraria. */
  const COLS = 160, HIGH = 20, GREYS = 6, HUES = 15, SHADES = 3, KINDS = GREYS + HUES * SHADES;
  let few = null, fewOf = [], tonesOf = "";
  function sample({ data, w, area: a }) {
    if (fewOf[0] === data && fewOf[1] === String(Object.values(a))) return;
    fewOf = [data, String(Object.values(a))]; tonesOf = "";
    const n = Math.min(50000, a.w * a.h); few = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const p = Math.floor(((i * 0.6180339887498949) % 1) * a.w * a.h), o = ((a.y + Math.floor(p / a.w)) * w + a.x + (p % a.w)) * 4;
      few[i * 4] = data[o]; few[i * 4 + 1] = data[o + 1]; few[i * 4 + 2] = data[o + 2];
    }
  }
  function drawTones(fx, luts, input) {
    if (!input) return;
    sample(input);
    const { curves, interp, exposure, contrast, levels, mix } = fx, key = JSON.stringify([ch, curves, interp, exposure, contrast, levels, mix]);
    if (key === tonesOf) return;
    tonesOf = key;
    const now = E.colorsOf(few, fx, luts.u), pre = E.preTable(fx), many = new Float32Array(COLS * KINDS), sum = new Float32Array(COLS * KINDS * 3), c = RGB.indexOf(ch);
    for (let o = 0; o < few.length; o += 4) {
      const x = Math.min(COLS - 1, Math.floor(E.snap(fx, pre[few[o + c]]) * COLS)), r = now[o], g = now[o + 1], b = now[o + 2], top = Math.max(r, g, b), d = top - Math.min(r, g, b);
      let k = Math.min(GREYS - 1, (top * GREYS) >> 8);
      if (d >= 36) {
        const hue = (top === r ? (g - b) / d + 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
        k = GREYS + (Math.floor((hue + 0.5 / HUES) * HUES) % HUES) * SHADES + ((top * SHADES) >> 8);
      }
      // cada ponto conta um pouco nas colunas vizinhas, porque o contraste abre buracos no eixo
      for (let i = Math.max(0, x - 2); i <= Math.min(COLS - 1, x + 2); i++) {
        const v = 3 - Math.abs(i - x), q = i * KINDS + k; many[q] += v; sum[q * 3] += r * v; sum[q * 3 + 1] += g * v; sum[q * 3 + 2] += b * v;
      }
    }
    const min = few.length / 4 * 1e-4;
    tones.width = COLS; tones.height = HIGH;
    const g = tones.getContext("2d"), img = g.createImageData(COLS, HIGH);
    for (let x = 0; x < COLS; x++) {
      const kinds = []; let all = 0;
      for (let q = x * KINDS; q < (x + 1) * KINDS; q++) if (many[q] > min) { all += Math.sqrt(many[q]); kinds.push([all, sum[q * 3] / many[q], sum[q * 3 + 1] / many[q], sum[q * 3 + 2] / many[q]]); }
      if (!all) { const v = Math.round(E.snap(fx, x / (COLS - 1)) * (E.LUTN - 1)); kinds.push([1, ...RGB.map(c => luts.u[c][v])]); }
      for (let y = 0, k = 0; y < HIGH; y++) {
        while (k < kinds.length - 1 && kinds[k][0] < (y + 0.5) / HIGH * all) k++;
        img.data.set([kinds[k][1], kinds[k][2], kinds[k][3], 255], ((HIGH - 1 - y) * COLS + x) * 4);
      }
    }
    g.putImageData(img, 0, 0);
  }

  /* Com o mouse na faixa, os pontos da foto que caem ali ficam acesos: são os que
     mudam quando a curva muda naquele lugar. lit() devolve null, ou uma função que
     diz se uma cor da foto está entre eles. Quem só passa por cima da faixa, a
     caminho de outro botão, não vê a foto piscar. */
  let resting = 0, awake = false;
  function lit() {
    const { fx } = get();
    if (!aim || !awake || !fx) return null;
    const pre = E.preTable(fx), near = Math.max(0.035, fx.levels >= 33 ? 0 : 0.5 / (fx.levels - 1)), on = v => Math.abs(E.snap(fx, v) - aim.at) <= near;
    if (fx.src === "luma") return (r, g, b) => on(0.2126 * pre[r] + 0.7152 * pre[g] + 0.0722 * pre[b]);
    const ok = Uint8Array.from(pre, v => on(v)), c = RGB.indexOf(aim.c);
    return c === 0 ? r => ok[r] : c === 1 ? (r, g) => ok[g] : (r, g, b) => ok[b];
  }
  function point(e) {
    const r = strip.getBoundingClientRect(), d = window.devicePixelRatio || 1, y = (e.clientY - r.top) * d;
    aim = { c: (rows.findLast(k => y >= k.top) || { c: ch }).c, at: E.clamp01((e.clientX - r.left - PAD) / (r.width - 2 * PAD)) };
    draw();
    if (awake) pointed(); else resting = resting || setTimeout(() => { awake = true; pointed(); }, 150);
  }
  strip.addEventListener("pointermove", point);
  strip.addEventListener("pointerleave", () => { clearTimeout(resting); aim = null; resting = 0; draw(); if (awake) { awake = false; pointed(); } });

  function pos(e) {
    const r = cv.getBoundingClientRect(), iw = r.width - 2 * PAD, ih = r.height - 2 * PAD;
    return { x: E.clamp01((e.clientX - r.left - PAD) / iw), y: E.clamp01(1 - (e.clientY - r.top - PAD) / ih), iw, ih };
  }
  function nearest(e) {
    const m = pos(e); let best = -1, bd = 13;
    get().fx.curves[ch].forEach((p, i) => { const d = Math.hypot((p[0] - m.x) * m.iw, (p[1] - m.y) * m.ih); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function add(px, py) {
    const pts = get().fx.curves[ch], p = [px, py];
    pts.push(p); pts.sort((a, b) => a[0] - b[0]);
    return pts.indexOf(p);
  }
  function remove(i) { const pts = get().fx.curves[ch]; if (i >= 0 && pts.length > 2) { pts.splice(i, 1); changed(); } }
  function move(px, py) {
    const pts = get().fx.curves[ch], lo = drag > 0 ? pts[drag - 1][0] + 0.002 : 0, hi = drag < pts.length - 1 ? pts[drag + 1][0] - 0.002 : 1;
    pts[drag] = [Math.min(hi, Math.max(lo, px)), E.clamp01(py)]; changed();
  }
  const end = () => { if (drag >= 0) { drag = -1; draw(); } };

  cv.addEventListener("pointerdown", e => {
    if (e.button === 2) { remove(nearest(e)); return; }
    if (e.button) return;
    const m = pos(e); drag = nearest(e);
    if (drag < 0) { drag = add(m.x, m.y); changed(); } else draw();
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener("pointermove", e => { if (drag >= 0) { const m = pos(e); move(m.x, m.y); } });
  for (const ev of ["pointerup", "pointercancel"]) cv.addEventListener(ev, end);
  cv.addEventListener("dblclick", e => remove(nearest(e)));
  cv.addEventListener("contextmenu", e => e.preventDefault());   // o botão direito apaga o ponto

  /* Puxar na foto: pega a curva no brilho deste ponto e a leva para cima ou para
     baixo. by(d) recebe quanto o mouse andou, em alturas do gráfico. */
  function pull(rgb) {
    const { fx, luts } = get(), at = where(fx, rgb)[RGB.indexOf(ch)], pts = fx.curves[ch];
    drag = pts.findIndex(p => Math.abs(p[0] - at) < 0.025);
    if (drag < 0) drag = add(at, luts.f[ch][Math.round(at * (E.LUTN - 1))]);
    const [px, py] = pts[drag];
    changed();
    return { by: d => move(px, py + d), end };
  }

  const tabs = [...$("channels").children];
  function channel(c) { ch = c; press(tabs, b => b.dataset.ch === c); draw(); }
  for (const b of tabs) b.addEventListener("click", () => channel(b.dataset.ch));
  press(tabs, b => b.dataset.ch === ch);
  new ResizeObserver(draw).observe(cv);

  return { draw, pull, end, lit, get channel() { return ch; } };
}
