"use strict";
/* glitchyPixel: editor de curva. O eixo de baixo é o que a curva lê: o brilho da
   foto ou, com cada canal lido separado, quanto a foto tem daquela cor. A altura é
   o que cada valor vira no canal escolhido, e a faixa embaixo mostra as cores disso.
   get(): { fx, luts, hist, pixel } do momento; `pixel` é a cor da foto debaixo do
   mouse, que aparece na curva, na faixa e na legenda. changed(): a curva mudou. */
function makeCurve({ get, changed }) {
  const { $, el, press, palette } = UI, E = Engine;
  const cv = $("curve"), x = cv.getContext("2d"), strip = $("strip"), ramp = el("canvas");
  const PAD = 9, RGB = ["r", "g", "b"], COL = { r: "#ff5d5d", g: "#58e07f", b: "#7298ff" }, BACK = { r: "#452a2c", g: "#263d2c", b: "#2b3352" };
  let ch = "r", drag = -1;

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
    const { fx, luts, hist, pixel } = get();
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
    if (at) line(at[RGB.indexOf(ch)], "#eeeeec");
    const dot = (px, py, r, fill, line) => { x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = fill; x.fill(); if (line) { x.lineWidth = 2; x.strokeStyle = line; x.stroke(); } };
    for (const c of RGB.filter(c => c !== ch).concat(ch)) {
      const f = luts.f[c], on = c === ch, v = at && at[RGB.indexOf(c)];
      x.strokeStyle = COL[c]; x.globalAlpha = on ? 1 : 0.45; x.lineWidth = on ? 2.25 : 1.25; x.lineJoin = "round"; x.beginPath();
      for (let i = 0; i < E.LUTN; i += 2) x.lineTo(X(i / (E.LUTN - 1)), Y(f[i]));
      x.lineTo(X(1), Y(f[E.LUTN - 1])); x.stroke(); x.globalAlpha = 1;
      if (at) dot(X(v), Y(f[Math.round(v * (E.LUTN - 1))]), 3, COL[c]);
    }
    fx.curves[ch].forEach((p, i) => dot(X(p[0]), Y(p[1]), 4.5, i === drag ? COL[ch] : "#19191a", COL[ch]));
    drawStrip(fx, d, at);
    $("capFrom").textContent = luma ? "escuro" : "pouco"; $("capTo").textContent = luma ? "claro" : "muito";
    $("capWhat").textContent = luma ? "a cor que cada brilho vira" : "o que cada canal vira";
    $("capWhat").hidden = !!pixel; $("capPixel").hidden = !pixel;
    if (pixel) [pixel, E.colorOf(pixel, fx, luts.u)].forEach((c, i) => { $("capPixel").children[i].style.background = `rgb(${c})`; });
  }

  /* A faixa fica embaixo do eixo da curva, no mesmo alinhamento. Uma linha quando
     um brilho só decide as três cores; três quando cada canal é lido separado,
     porque aí a mesma cor cai num ponto diferente de cada curva. */
  function drawStrip(fx, d, at) {
    const [w, h] = fit(strip, d), g = strip.getContext("2d"), split = fx.src !== "luma", rows = split ? 3 : 1;
    const one = Math.max(1, Math.round(d)), left = Math.round(PAD * d), wide = w - 2 * left, high = Math.floor((h - Math.round(6 * d) - one * (rows - 1)) / rows);
    palette(ramp, fx, split);
    g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = false;
    for (let k = 0; k < rows; k++) {
      const top = k * (high + one);
      g.drawImage(ramp, 0, k, ramp.width, 1, left, top, wide, high);
      if (split) { g.fillStyle = COL[RGB[k]]; g.fillRect(left - 5 * one, top, 3 * one, high); }
      if (!at) continue;
      const px = left + Math.round(at[k] * wide);
      g.fillStyle = "#000"; g.fillRect(px - 2 * one, top, 4 * one, high); g.fillStyle = "#fff"; g.fillRect(px - one, top, 2 * one, high);
    }
  }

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

  return { draw, pull, end, get channel() { return ch; } };
}
