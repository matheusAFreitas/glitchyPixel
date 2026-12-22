"use strict";
/* glitchyPixel: interface. Liga os controles ao estado S e chama o Engine.
   window.go só existe dentro do app (funções de app.go); aberto direto
   no navegador, o app guarda predefinições no localStorage e baixa o PNG. */
(() => {
  const E = Engine, R = Develop, M = Mask, $ = id => document.getElementById(id);
  const PREVIEW_LONG = 1200;   // lado maior da pré-visualização; os px dos controles valem nesta escala
  const native = window.go ? window.go.main.App : null;
  const clone = o => JSON.parse(JSON.stringify(o));
  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };

  let S = clone(E.BASE);
  let D = clone(R.NEUTRAL);      // revelação do RAW: é da foto, não entra nas predefinições
  let active = "b:Térmico";      // predefinição marcada: "b:" de fábrica, "u:" do usuário, "" nenhuma
  let userPresets = [];          // [{name, state}]
  const MASK0 = { keep: "photo" };
  let mask = null;               // Uint8ClampedArray do tamanho da pré-visualização; null = glitch na foto toda.
                                 // Nunca muda depois de pronta: cada traço cria outra, e o desfazer guarda as antigas.
  let V = clone(MASK0);          // opções da máscara: também são da foto
  let ch = "r";
  let L = E.lutsFor(S);

  /* ---------- fonte e pré-visualização ---------- */
  const view = $("view"), vctx = view.getContext("2d");
  const hist = new Uint32Array(256);
  let source = null, prev = null, bufA = null, bufB = null, bufColor = null, shown = null;
  let showOriginal = false, dirty = true, stale = true, devDirty = false;   // stale: o glitch precisa ser refeito
  let glitch = null;             // último resultado do Engine; pintar a máscara não o refaz

  function setSource(elm, w, h, name) {
    source = { el: elm, w, h, name };
    const k = Math.min(1, PREVIEW_LONG / Math.max(w, h)), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k));
    const t = el("canvas"); t.width = pw; t.height = ph;
    const x = t.getContext("2d", { willReadFrequently: true }); x.drawImage(elm, 0, 0, pw, ph);
    usePreview(x.getImageData(0, 0, pw, ph));
    $("develop").hidden = true; D = clone(R.NEUTRAL); dropMask(); History.forget();
  }
  /* RAW: `raw` guarda o arquivo e a versão reduzida, em 16 bits, de onde a
     pré-visualização é revelada de novo a cada ajuste. */
  function setRawSource(raw, name) {
    source = { raw, w: raw.fullW, h: raw.fullH, name };
    D = clone(R.NEUTRAL); dropMask(); History.forget();
    usePreview(new ImageData(raw.w, raw.h));
    devDirty = true; $("develop").hidden = false; syncControls();
  }
  function usePreview(img) {
    const pw = img.width, ph = img.height;
    prev = img;
    bufA = new Uint8ClampedArray(pw * ph * 4); bufB = new Uint8ClampedArray(pw * ph * 4);
    bufColor = new Uint8ClampedArray(pw * ph * 4); shown = new ImageData(pw, ph);
    view.width = pw; view.height = ph; dirty = stale = true;
  }
  function render() {
    if (!prev) return;
    const w = prev.width, h = prev.height;
    if (devDirty) { devDirty = false; if (source.raw) R.preview(source.raw, D, prev.data); }
    if (stale) {
      stale = false; hist.fill(0);
      glitch = E.run(prev.data, w, h, 1, S, L.u, { hist, bufA, bufB, color: bufColor });
    }
    if (mask) M.blend(shown.data, V.keep === "color" ? bufColor : prev.data, glitch, mask); else shown.data.set(glitch);
    if (mask && $("maskShow").checked) stripeProtected(shown.data, w);
    vctx.putImageData(showOriginal ? prev : shown, 0, 0);
    drawCurve();
  }
  function loop() { if (dirty) { dirty = false; render(); } requestAnimationFrame(loop); }
  function touch(curvesChanged) { if (curvesChanged) L = E.lutsFor(S); dirty = stale = true; History.later(); }
  function touchDevelop() { devDirty = true; touch(false); }

  /* ---------- desfazer e refazer ----------
     Toda mudança em S, D ou na máscara passa por touch() ou touchMask(), que agenda um passo. Um arrasto vira
     um passo só (nada é gravado com o botão do mouse apertado) e cada clique
     fecha o passo anterior antes de começar o dele. */
  const History = (() => {
    const steps = [], MAX = 300, MAX_MASKS = 120;   // [{s: S, D e V em JSON, m: máscara, active}]; cada máscara ocupa até 1,4 MB
    const now = () => JSON.stringify([S, D, V]), same = p => p.m === mask && p.s === now();
    let pos = -1, timer = 0, down = false;
    function commit() {
      clearTimeout(timer); timer = 0;
      if (pos >= 0 && same(steps[pos])) return;
      steps.length = pos + 1; steps.push({ s: now(), m: mask, active });
      while (steps.length > MAX || new Set(steps.map(p => p.m)).size > MAX_MASKS) steps.shift();
      pos = steps.length - 1; buttons();
    }
    function later() {
      clearTimeout(timer); timer = down ? 0 : setTimeout(commit, 500);
      buttons();
    }
    function buttons() {
      $("btnUndo").disabled = pos <= 0 && (pos < 0 || same(steps[pos]));
      $("btnRedo").disabled = pos >= steps.length - 1;
    }
    function go(d) {
      if (down) return;
      commit();
      if (!steps[pos + d]) return;
      pos += d; [S, D, V] = JSON.parse(steps[pos].s); mask = steps[pos].m; devDirty = true; active = steps[pos].active;
      syncControls(); L = E.lutsFor(S); dirty = stale = true; buttons();
    }
    // foto nova: a revelação e a máscara da anterior não valem para ela, só o glitch continua desfazível
    function forget() {
      if (pos < 0) return;
      const seen = steps.splice(0).map(p => ({ s: JSON.stringify([JSON.parse(p.s)[0], D, V]), m: null, active: p.active }));
      let at = 0;
      seen.forEach((p, i) => {
        if (!steps.length || steps[steps.length - 1].s !== p.s) steps.push(p);
        if (i === pos) at = steps.length - 1;
      });
      pos = at; buttons();
    }
    window.addEventListener("pointerdown", () => { if (pos >= 0) commit(); down = true; }, true);
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, () => { down = false; if (pos >= 0) later(); }, true);
    window.addEventListener("keydown", e => { if (pos >= 0 && (e.key === "Enter" || e.key === " ")) commit(); }, true);
    return { commit, later, forget, undo: () => go(-1), redo: () => go(1) };
  })();
  $("btnUndo").addEventListener("click", History.undo);
  $("btnRedo").addEventListener("click", History.redo);

  /* ---------- máscara ---------- */
  const stage = $("stage"), ring = $("brush");
  const brush = { size: 60, soft: 20, edges: true, tol: 20 };
  let tool = "", stroke = null, pointer = null;   // tool: "protect", "reveal" ou "" (pincel guardado)

  function touchMask() { dirty = true; History.later(); }
  function setMask(m) { mask = m; touchMask(); }
  function dropMask() { mask = null; stroke = null; V = clone(MASK0); syncMask(); }
  function syncMask() { $("maskKeep").value = V.keep; }
  // listras claras e escuras: aparecem em cima de qualquer cor de glitch
  function stripeProtected(d, w) {
    for (let p = 0, o = 0; p < mask.length; p++, o += 4) {
      const a = (255 - mask[p]) / 255 * 0.55;
      if (!a) continue;
      const v = ((p % w) + Math.floor(p / w)) % 16 < 8 ? 255 : 0;
      d[o] += (v - d[o]) * a; d[o + 1] += (v - d[o + 1]) * a; d[o + 2] += (v - d[o + 2]) * a;
    }
  }
  function setTool(t) {
    tool = tool === t ? "" : t;
    $("btnProtect").setAttribute("aria-pressed", tool === "protect"); $("btnReveal").setAttribute("aria-pressed", tool === "reveal");
    $("maskHint").textContent = tool
      ? "Pinte na foto. Shift troca entre proteger e pôr glitch; [ e ] mudam o tamanho; Esc guarda o pincel."
      : "Escolha um pincel e pinte na foto: proteger deixa a parte intacta, pôr glitch devolve o efeito.";
    stage.classList.toggle("painting", !!tool); moveRing();
  }
  // onde a foto está dentro do canvas, que ocupa o palco inteiro (object-fit: contain)
  function photoRect() {
    const r = view.getBoundingClientRect(), k = Math.min(r.width / view.width, r.height / view.height);
    return { k, x: r.left + (r.width - view.width * k) / 2, y: r.top + (r.height - view.height * k) / 2 };
  }
  function moveRing() {
    ring.hidden = !tool || !pointer;
    if (ring.hidden) return;
    const s = stage.getBoundingClientRect(), d = Math.max(4, brush.size * photoRect().k);
    ring.style.width = ring.style.height = d + "px";
    ring.style.transform = `translate(${pointer[0] - s.left - d / 2}px, ${pointer[1] - s.top - d / 2}px)`;
  }
  function paintTo(e) { const r = photoRect(); stroke.to((e.clientX - r.x) / r.k, (e.clientY - r.y) / r.k); dirty = true; }
  view.addEventListener("pointerdown", e => {
    if (!tool || e.button !== 0 || !prev) return;
    view.setPointerCapture(e.pointerId);
    stroke = M.stroke(mask, prev.data, prev.width, prev.height,
      { value: (tool === "protect") !== e.shiftKey ? 0 : 255, size: brush.size, soft: brush.soft, tol: brush.edges ? brush.tol : null });
    mask = stroke.mask; paintTo(e); touchMask();
  });
  view.addEventListener("pointermove", e => {
    pointer = [e.clientX, e.clientY]; moveRing();
    if (stroke) for (const p of e.getCoalescedEvents?.() || [e]) paintTo(p);
  });
  for (const ev of ["pointerup", "pointercancel"]) view.addEventListener(ev, () => { stroke = null; });
  view.addEventListener("pointerleave", () => { pointer = null; moveRing(); });
  $("btnProtect").addEventListener("click", () => setTool("protect"));
  $("btnReveal").addEventListener("click", () => setTool("reveal"));
  $("btnMaskAll").addEventListener("click", () => setMask(new Uint8ClampedArray(prev.width * prev.height)));
  $("btnMaskInvert").addEventListener("click", () => setMask(mask ? M.invert(mask) : new Uint8ClampedArray(prev.width * prev.height)));
  $("btnMaskClear").addEventListener("click", () => setMask(null));
  $("maskKeep").addEventListener("change", e => { V.keep = e.target.value; touchMask(); });
  $("maskShow").addEventListener("change", () => { dirty = true; });

  /* ---------- editor de curva ---------- */
  const cv = $("curve"), cctx = cv.getContext("2d"), strip = $("strip"), sctx = strip.getContext("2d");
  const PAD = 12, COL = { r: "#ff5d5d", g: "#58e07f", b: "#6b93ff" };
  let drag = null;
  function sizeCanvas(c) {
    const d = window.devicePixelRatio || 1, r = c.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return d;
  }
  function drawCurve() {
    const d = sizeCanvas(cv), W = cv.width / d, H = cv.height / d, x = cctx;
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H);
    const iw = W - 2 * PAD, ih = H - 2 * PAD, X = v => PAD + v * iw, Y = v => H - PAD - v * ih;
    let mx = 1; for (let i = 1; i < 255; i++) if (hist[i] > mx) mx = hist[i];
    x.fillStyle = "#26272e"; x.beginPath(); x.moveTo(X(0), Y(0));
    for (let i = 0; i < 256; i++) x.lineTo(X(i / 255), Y(Math.min(1, Math.sqrt(hist[i] / mx)) * 0.92));
    x.lineTo(X(1), Y(0)); x.fill();
    x.strokeStyle = "#31333c"; x.lineWidth = 1; x.beginPath();
    for (let k = 0; k <= 4; k++) { x.moveTo(X(k / 4) + 0.5, Y(0)); x.lineTo(X(k / 4) + 0.5, Y(1)); x.moveTo(X(0), Y(k / 4) + 0.5); x.lineTo(X(1), Y(k / 4) + 0.5); }
    x.stroke();
    x.setLineDash([3, 4]); x.beginPath(); x.moveTo(X(0), Y(0)); x.lineTo(X(1), Y(1)); x.stroke(); x.setLineDash([]);
    for (const c of ["r", "g", "b"].filter(c => c !== ch).concat(ch)) {
      const f = L.f[c]; x.strokeStyle = COL[c]; x.globalAlpha = c === ch ? 1 : 0.4; x.lineWidth = c === ch ? 2.25 : 1.25; x.lineJoin = "round";
      x.beginPath();
      for (let i = 0; i < E.LUTN; i += 2) { const px = X(i / (E.LUTN - 1)), py = Y(f[i]); i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.lineTo(X(1), Y(f[E.LUTN - 1])); x.stroke();
    }
    x.globalAlpha = 1;
    S.curves[ch].forEach((p, i) => {
      x.beginPath(); x.arc(X(p[0]), Y(p[1]), 5, 0, 7);
      x.fillStyle = i === drag ? COL[ch] : "#0d0d10"; x.fill(); x.lineWidth = 2; x.strokeStyle = COL[ch]; x.stroke();
    });
    sizeCanvas(strip);
    const sw = strip.width, sh = strip.height, img = sctx.createImageData(sw, 1), u = L.u;
    for (let i = 0; i < sw; i++) {
      const k = Math.round((i / (sw - 1 || 1)) * (E.LUTN - 1));
      img.data[i * 4] = u.r[k]; img.data[i * 4 + 1] = u.g[k]; img.data[i * 4 + 2] = u.b[k]; img.data[i * 4 + 3] = 255;
    }
    for (let y = 0; y < sh; y++) sctx.putImageData(img, 0, y);
  }
  function curvePos(e) {
    const r = cv.getBoundingClientRect();
    return [E.clamp01((e.clientX - r.left - PAD) / (r.width - 2 * PAD)), E.clamp01(1 - (e.clientY - r.top - PAD) / (r.height - 2 * PAD)), r];
  }
  function nearest(e) {
    const [x, y, r] = curvePos(e), pts = S.curves[ch]; let best = -1, bd = 14;
    pts.forEach((p, i) => { const d = Math.hypot((p[0] - x) * (r.width - 2 * PAD), (p[1] - y) * (r.height - 2 * PAD)); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  cv.addEventListener("pointerdown", e => {
    const pts = S.curves[ch]; let i = nearest(e);
    if (i < 0) { const [x, y] = curvePos(e); pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); i = pts.findIndex(p => p[0] === x && p[1] === y); edited(); }
    drag = i; cv.setPointerCapture(e.pointerId); touch(true);
  });
  cv.addEventListener("pointermove", e => {
    if (drag === null) return;
    const pts = S.curves[ch], [x, y] = curvePos(e);
    const lo = drag > 0 ? pts[drag - 1][0] + 0.002 : 0, hi = drag < pts.length - 1 ? pts[drag + 1][0] - 0.002 : 1;
    pts[drag] = [Math.min(hi, Math.max(lo, x)), y]; edited(); touch(true);
  });
  const endDrag = () => { if (drag !== null) { drag = null; dirty = true; } };
  cv.addEventListener("pointerup", endDrag); cv.addEventListener("pointercancel", endDrag);
  cv.addEventListener("dblclick", e => { const i = nearest(e), pts = S.curves[ch]; if (i >= 0 && pts.length > 2) { pts.splice(i, 1); edited(); touch(true); } });
  window.addEventListener("resize", () => { dirty = true; });

  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
    ch = t.dataset.ch; document.querySelectorAll(".tab").forEach(o => o.setAttribute("aria-pressed", o === t)); dirty = true;
  }));
  function randCurve() {
    const n = 3 + Math.floor(Math.random() * 4), xs = [];
    for (let i = 0; i < n; i++) xs.push(0.06 + Math.random() * 0.88);
    xs.sort((a, b) => a - b);
    const yv = () => (Math.random() < 0.72 ? (Math.random() < 0.5 ? 0 : 1) : Math.random());
    return [[0, Math.random() < 0.8 ? 0 : 1], ...xs.map(x => [x, yv()]), [1, yv()]];
  }
  $("btnRandCurves").addEventListener("click", () => { S.curves = { r: randCurve(), g: randCurve(), b: randCurve() }; edited(); touch(true); });
  $("btnFlip").addEventListener("click", () => { S.curves[ch] = S.curves[ch].map(p => [p[0], 1 - p[1]]); edited(); touch(true); });
  $("btnLine").addEventListener("click", () => { S.curves[ch] = [[0, 0], [1, 1]]; edited(); touch(true); });
  for (const id of ["src", "interp"]) $(id).addEventListener("change", e => { S[id] = e.target.value; edited(); touch(true); });

  /* ---------- seções de efeito ----------
     Cada seção: título, chave do liga/desliga (toggle) e lista de controles.
     Controle sem `t` é um slider. Para um efeito novo, acrescente uma seção aqui. */
  const pct = v => v + "%", px = v => v + " px", plain = v => String(v);
  const DIRS = [["down", "Para baixo"], ["up", "Para cima"], ["right", "Para a direita"], ["left", "Para a esquerda"]];
  const SECTIONS = [
    { id: "pre", title: "Antes da curva", controls: [
      { k: "exposure", label: "Exposição", min: -2, max: 2, step: 0.05, fmt: v => (v > 0 ? "+" : "") + (+v).toFixed(2) + " EV" },
      { k: "contrast", label: "Contraste", min: -100, max: 100, fmt: v => (v > 0 ? "+" : "") + v },
      { k: "noise", label: "Ruído", min: 0, max: 100, fmt: pct },
      { k: "grain", label: "Tamanho do grão", min: 1, max: 8, fmt: px },
      { k: "noiseColor", t: "check", label: "Ruído colorido (um sorteio por canal)" },
      { k: "levels", label: "Faixas de brilho", min: 2, max: 33, fmt: v => (v >= 33 ? "contínuo" : v) },
      { k: "mix", label: "Mistura com o original", min: 0, max: 100, fmt: pct }] },
    { id: "sort", title: "Pixel sorting", toggle: "sortOn", controls: [
      { k: "sortDir", t: "select", label: "Direção", options: DIRS },
      { k: "sortLo", label: "Brilho mínimo do trecho", min: 0, max: 100, fmt: pct },
      { k: "sortHi", label: "Brilho máximo do trecho", min: 0, max: 100, fmt: pct },
      { k: "sortMax", label: "Comprimento máximo", min: 10, max: 1200, fmt: px }] },
    { id: "mosh", title: "Datamosh", toggle: "moshOn", controls: [
      { k: "moshAmt", label: "Força", min: 0, max: 300, fmt: px },
      { k: "moshBlock", label: "Tamanho do bloco", min: 4, max: 64, fmt: px },
      { k: "moshTurb", label: "Tamanho das manchas", min: 1, max: 20, fmt: v => v + " blocos" }] },
    { id: "blocks", title: "Blocos corrompidos", toggle: "blocksOn", controls: [
      { k: "blocksDensity", label: "Blocos afetados", min: 0, max: 60, fmt: pct },
      { k: "blocksSize", label: "Tamanho do bloco", min: 4, max: 128, fmt: px },
      { k: "blocksShift", label: "Deslocamento máximo", min: 0, max: 400, fmt: px }] },
    { id: "sync", title: "Sinal fora de sincronia", toggle: "syncOn", controls: [
      { k: "lineProb", label: "Linhas afetadas", min: 0, max: 100, fmt: pct },
      { k: "lineShift", label: "Deslocamento máximo", min: 0, max: 400, fmt: px },
      { k: "lineBand", label: "Altura das faixas", min: 1, max: 80, fmt: px },
      { k: "chan", label: "Desalinhar R e B", min: 0, max: 40, fmt: px }] },
    { id: "smear", title: "Arrasto de pixels", toggle: "smearOn", controls: [
      { k: "smearDir", t: "select", label: "Direção", options: DIRS },
      { k: "smearDensity", label: "Colunas afetadas", min: 0, max: 100, fmt: pct },
      { k: "smearStart", label: "Onde começa", min: 0, max: 100, fmt: pct },
      { k: "smearJitter", label: "Irregularidade do início", min: 0, max: 100, fmt: pct },
      { k: "smearLen", label: "Comprimento", min: 5, max: 100, fmt: pct },
      { k: "smearBand", label: "Largura de cada risco", min: 1, max: 40, fmt: px }] },
    { id: "vhs", title: "Fita VHS", toggle: "vhsOn", controls: [
      { k: "vhsBleed", label: "Cor escorrendo", min: 0, max: 60, fmt: px },
      { k: "vhsTrackPos", label: "Posição da faixa de tracking", min: 0, max: 100, fmt: pct },
      { k: "vhsTrackH", label: "Altura da faixa", min: 0, max: 30, fmt: pct },
      { k: "vhsTrackShift", label: "Tremor da faixa", min: 0, max: 200, fmt: px },
      { k: "vhsDrop", label: "Falhas na fita", min: 0, max: 200, fmt: plain }] },
    { id: "inter", title: "Entrelaçado", toggle: "interOn", controls: [
      { k: "interLine", label: "Espessura das linhas", min: 1, max: 6, fmt: px },
      { k: "interShift", label: "Deslocamento dos campos", min: 0, max: 60, fmt: px },
      { k: "interDark", label: "Escurecer linhas", min: 0, max: 100, fmt: pct }] }
  ];
  const signed = v => (v > 0 ? "+" : "") + v;
  const DEVELOP = [
    { k: "ev", label: "Exposição do RAW", min: -4, max: 4, step: 0.05, fmt: v => (v > 0 ? "+" : "") + (+v).toFixed(2) + " EV" },
    { k: "temp", label: "Temperatura (frio, quente)", min: -100, max: 100, fmt: signed },
    { k: "tint", label: "Matiz (verde, magenta)", min: -100, max: 100, fmt: signed },
    { k: "devContrast", label: "Contraste do RAW", min: -100, max: 100, fmt: signed },
    { k: "highlights", label: "Altas luzes", min: -100, max: 100, fmt: signed },
    { k: "shadows", label: "Sombras", min: -100, max: 100, fmt: signed },
    { k: "nrLuma", label: "Reduzir ruído", min: 0, max: 100, fmt: pct },
    { k: "nrColor", label: "Reduzir ruído de cor", min: 0, max: 100, fmt: pct }
  ];
  // o pincel é ferramenta, não edição: fica fora do desfazer e das predefinições
  const BRUSH = [
    { k: "size", id: "brushSize", label: "Tamanho do pincel", min: 4, max: 400, fmt: px },
    { k: "soft", id: "brushSoft", label: "Borda macia", min: 0, max: 100, fmt: pct },
    { k: "edges", id: "brushEdges", t: "check", label: "Não passar das bordas (segue a cor no centro do pincel)" },
    { k: "tol", id: "brushTol", label: "Tolerância de cor", min: 1, max: 100, fmt: plain }
  ];
  const SYNC = [];   // funções que copiam S e D para cada controle

  function buildControl(c, host, dev) {
    if (c.t === "check") {
      const lab = el("label", "check"), inp = el("input"), sp = el("span");
      inp.type = "checkbox"; inp.id = c.k; lab.htmlFor = c.k; sp.textContent = c.label; lab.append(inp, sp); host.append(lab);
      inp.addEventListener("change", () => { S[c.k] = inp.checked; edited(); touch(false); });
      SYNC.push(() => { inp.checked = !!S[c.k]; });
    } else if (c.t === "select") {
      const f = el("div", "field"), lab = el("label"), sel = el("select");
      lab.htmlFor = c.k; lab.textContent = c.label; sel.id = c.k;
      for (const [v, t] of c.options) { const o = el("option"); o.value = v; o.textContent = t; sel.append(o); }
      f.append(lab, sel); host.append(f);
      sel.addEventListener("change", () => { S[c.k] = sel.value; edited(); touch(false); });
      SYNC.push(() => { sel.value = S[c.k]; });
    } else {
      const d = el("div", "sl"), lab = el("label"), out = el("output"), inp = el("input");
      lab.htmlFor = c.k; lab.textContent = c.label; out.htmlFor = c.k; out.id = c.k + "-out";
      inp.type = "range"; inp.id = c.k; inp.min = c.min; inp.max = c.max; inp.step = c.step || 1;
      d.append(lab, out, inp); host.append(d);
      const state = () => (dev ? D : S);
      inp.addEventListener("input", () => {
        state()[c.k] = +inp.value; out.textContent = c.fmt(+inp.value);
        if (dev) touchDevelop(); else { edited(); touch(false); }
      });
      SYNC.push(() => { inp.value = state()[c.k]; out.textContent = c.fmt(state()[c.k]); });
    }
  }
  for (const c of BRUSH) {
    const check = c.t === "check", d = el(check ? "label" : "div", check ? "check" : "sl"), inp = el("input"), text = el(check ? "span" : "label");
    inp.id = c.id; text.textContent = c.label;
    if (check) { inp.type = "checkbox"; inp.checked = brush[c.k]; d.append(inp, text); }
    else {
      const out = el("output"); text.htmlFor = out.htmlFor = c.id;
      inp.type = "range"; inp.min = c.min; inp.max = c.max; inp.value = brush[c.k]; out.textContent = c.fmt(brush[c.k]);
      inp.addEventListener("input", () => { out.textContent = c.fmt(+inp.value); });
      d.append(text, out, inp);
    }
    inp.addEventListener("input", () => { brush[c.k] = check ? inp.checked : +inp.value; $("brushTol").disabled = !brush.edges; moveRing(); });
    $("maskControls").append(d);
  }
  setTool("");
  DEVELOP.forEach(c => buildControl(c, $("developControls"), true));
  $("btnDevReset").addEventListener("click", () => { D = clone(R.NEUTRAL); syncControls(); touchDevelop(); });
  const secHost = $("sections");
  for (const sec of SECTIONS) {
    if (!sec.toggle) {
      const d = el("div", "sec"), h = el("h2"); h.textContent = sec.title; d.append(h);
      sec.controls.forEach(c => buildControl(c, d)); secHost.append(d);
      continue;
    }
    const d = el("details", "sec fx"), sm = el("summary"), sw = el("label", "sw"), inp = el("input"), sp = el("span"), body = el("div", "body");
    d.id = "sec-" + sec.id; inp.type = "checkbox"; inp.id = sec.toggle; sp.textContent = sec.title;
    sw.append(inp, sp); sm.append(sw); d.append(sm, body);
    sec.controls.forEach(c => buildControl(c, body)); secHost.append(d);
    inp.addEventListener("change", () => { S[sec.toggle] = inp.checked; d.classList.toggle("on", inp.checked); if (inp.checked) d.open = true; edited(); touch(false); });
    SYNC.push(() => { inp.checked = !!S[sec.toggle]; d.classList.toggle("on", inp.checked); d.open = inp.checked; });
  }
  $("seed").addEventListener("input", e => { S.seed = Math.max(0, Math.min(999999, Math.floor(+e.target.value || 0))); edited(); touch(false); });
  $("btnSeed").addEventListener("click", () => { S.seed = Math.floor(Math.random() * 1e6); $("seed").value = S.seed; edited(); touch(false); });

  function syncControls() {
    SYNC.forEach(f => f()); syncMask();
    $("src").value = S.src; $("interp").value = S.interp; $("seed").value = S.seed;
    renderPresets();
  }

  /* ---------- predefinições ---------- */
  const presetHost = $("presets"), info = $("info");
  const Store = native
    ? { load: () => native.LoadPresets(), save: list => native.SavePresets(list) }
    : { load: async () => { try { return JSON.parse(localStorage.getItem("glitchypixel.presets") || "[]"); } catch (_) { return []; } },
        save: async list => { try { localStorage.setItem("glitchypixel.presets", JSON.stringify(list)); } catch (_) { /* sem armazenamento */ } } };

  function renderPresets() {
    presetHost.textContent = "";
    const add = (name, key, user) => {
      const chip = el("span", "chip" + (user ? " user" : "")), b = el("button");
      chip.dataset.on = String(active === key); b.type = "button"; b.textContent = name;
      b.addEventListener("click", () => applyPreset(key));
      chip.append(b);
      if (user) {
        const d = el("button", "del"); d.type = "button"; d.textContent = "×"; d.setAttribute("aria-label", "Apagar " + name);
        d.addEventListener("click", () => {
          if (d.dataset.armed) { deletePreset(name); return; }
          d.dataset.armed = "1"; d.textContent = "apagar?";
          setTimeout(() => { if (d.isConnected) { delete d.dataset.armed; d.textContent = "×"; } }, 2500);
        });
        chip.append(d);
      }
      presetHost.append(chip);
    };
    Object.keys(BUILTIN_PRESETS).forEach(n => add(n, "b:" + n, false));
    userPresets.forEach(p => add(p.name, "u:" + p.name, true));
  }
  function edited() { if (active) { active = ""; renderPresets(); } }
  function applyPreset(key) {
    const name = key.slice(2);
    if (key[0] === "b") { const seed = S.seed; S = Object.assign(clone(E.BASE), clone(BUILTIN_PRESETS[name])); S.seed = seed; }
    else { const p = userPresets.find(q => q.name === name); if (!p) return; S = Object.assign(clone(E.BASE), clone(p.state)); }
    active = key; syncControls(); touch(true);
  }
  async function savePreset() {
    const name = $("presetName").value.trim();
    if (!name) { info.textContent = "Dê um nome à predefinição antes de salvar."; $("presetName").focus(); return; }
    const entry = { name, state: clone(S) }, i = userPresets.findIndex(p => p.name === name);
    if (i >= 0) userPresets[i] = entry; else userPresets.push(entry);
    await Store.save(userPresets);
    active = "u:" + name; $("presetName").value = ""; renderPresets();
    info.textContent = (i >= 0 ? "Predefinição atualizada: " : "Predefinição salva: ") + name;
  }
  async function deletePreset(name) {
    userPresets = userPresets.filter(p => p.name !== name);
    if (active === "u:" + name) active = "";
    await Store.save(userPresets); renderPresets();
    info.textContent = "Predefinição apagada: " + name;
  }
  $("btnSavePreset").addEventListener("click", savePreset);
  $("presetName").addEventListener("keydown", e => { if (e.key === "Enter") savePreset(); });

  /* ---------- abrir foto ---------- */
  let opening = 0;   // só a última foto pedida entra na tela
  /* Cada pedido usa um worker novo, para a memória do leitor de RAW voltar inteira. */
  function rawWorker(msg) {
    return new Promise((res, rej) => {
      const w = new Worker("raw/worker.js");
      const end = (f, v) => { w.terminate(); f(v); };
      w.onmessage = e => (e.data.error ? end(rej, new Error(e.data.error)) : end(res, e.data));
      w.onerror = e => end(rej, new Error(e.message || "worker"));
      w.postMessage(msg);
    });
  }
  async function openRaw(file) {
    const turn = ++opening;
    setBusy("Revelando o RAW…");
    try {
      const raw = await rawWorker({ file, long: PREVIEW_LONG });
      raw.file = file;
      raw.base = R.baseExposure(raw, raw.thumb ? await thumbLuma(raw.thumb) : null);
      delete raw.thumb;
      if (turn !== opening) return;
      setRawSource(raw, file.name.replace(/\.[^.]+$/, ""));
      info.textContent = `${file.name} · ${raw.fullW} × ${raw.fullH} px · ${raw.model}`;
    } catch (err) {
      console.error(err);
      if (turn === opening) info.textContent = "Não consegui ler esse RAW. O arquivo pode estar incompleto.";
    } finally { if (turn === opening && !exporting) setBusy(""); }
  }
  // brilho médio (0 a 255) do JPEG que a câmera fez, para partir dele
  async function thumbLuma(jpeg) {
    try {
      const bmp = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }), { resizeWidth: 96, resizeHeight: 64, resizeQuality: "medium" });
      const c = el("canvas"); c.width = 96; c.height = 64;
      const x = c.getContext("2d"); x.drawImage(bmp, 0, 0); bmp.close();
      const d = x.getImageData(0, 0, 96, 64).data; let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return sum / (96 * 64);
    } catch (_) { return null; }
  }
  async function openFile(file) {
    if (!file || exporting) return;
    if (/\.cr3$/i.test(file.name)) { await openRaw(file); return; }
    const turn = ++opening;
    setBusy("");
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { info.textContent = "Esse arquivo não abre aqui. Use CR3, PNG, JPEG ou WebP."; return; }
    const img = new Image(), url = URL.createObjectURL(file);
    try { img.src = url; await img.decode(); }
    catch (_) { info.textContent = "Não consegui ler essa imagem. Exporte de novo em PNG ou JPEG."; URL.revokeObjectURL(url); return; }
    if (turn !== opening) { URL.revokeObjectURL(url); return; }
    setSource(img, img.naturalWidth, img.naturalHeight, file.name.replace(/\.[^.]+$/, ""));
    info.textContent = `${file.name} · ${img.naturalWidth} × ${img.naturalHeight} px`;
  }
  async function pickPhoto() {
    if (!native) { $("file").click(); return; }
    try {
      const f = await native.PickPhoto();
      if (!f) return;
      const res = await fetch("/api/photo");
      if (!res.ok) throw new Error(await res.text());
      await openFile(new File([await res.blob()], f.name, { type: f.type }));
    } catch (err) { console.error(err); info.textContent = "Não consegui abrir o arquivo."; }
  }
  $("btnOpen").addEventListener("click", pickPhoto);
  $("file").addEventListener("change", e => { openFile(e.target.files[0]); e.target.value = ""; });
  stage.addEventListener("dragover", e => { e.preventDefault(); stage.classList.add("drop"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("drop"));
  stage.addEventListener("drop", e => { e.preventDefault(); stage.classList.remove("drop"); openFile(e.dataTransfer.files[0]); });
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => e.preventDefault());

  /* ---------- comparar com o original ---------- */
  const bo = $("btnOriginal"), hold = v => { if (showOriginal !== v) { showOriginal = v; dirty = true; } };
  bo.addEventListener("pointerdown", () => hold(true));
  for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) bo.addEventListener(ev, () => hold(false));
  bo.addEventListener("keydown", e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); hold(true); } });
  bo.addEventListener("keyup", () => hold(false));

  /* ---------- exportar em resolução total ---------- */
  const busy = $("busy"), setBusy = t => { busy.textContent = t || ""; busy.classList.toggle("on", !!t); };
  let exporting = false;
  async function exportImage() {
    if (!source || exporting) return;
    const base = (source.name || "foto") + "-glitch";
    let target = null;
    if (native) {
      try { target = await native.PickExport(base + ".png"); }
      catch (err) { console.error(err); info.textContent = "Não consegui abrir a janela de salvar."; return; }
      if (!target) { info.textContent = "Exportação cancelada."; return; }
    }
    exporting = true; $("btnExport").disabled = true;
    // a edição pode mudar enquanto o RAW é revelado: vale a do momento do clique
    const src = source, state = clone(S), dev = clone(D), luts = L, pw = prev.width, ph = prev.height;
    const m = mask && { data: mask.slice(), small: prev.data.slice(), keep: V.keep };
    setBusy(`${src.raw ? "Revelando" : "Processando"} ${src.w} × ${src.h} px…`);
    await new Promise(r => setTimeout(r, 60));
    try {
      let id = null;
      if (src.raw) {
        const { file, base, w, h, clip, matrix, lin } = src.raw;
        const full = await rawWorker({ file, D: dev, preview: { base, w, h, clip, matrix, lin } });
        id = new ImageData(full.data, full.w, full.h);
      }
      const w = id ? id.width : src.w, h = id ? id.height : src.h, c = el("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true });
      if (!id) { x.drawImage(src.el, 0, 0, w, h); id = x.getImageData(0, 0, w, h); }
      let out;
      if (m) {
        // a parte protegida precisa de uma cópia a mais da foto na memória
        const full = M.upscale(m.data, m.small, pw, ph, id.data, w, h), color = m.keep === "color" ? new Uint8ClampedArray(id.data.length) : null;
        out = E.run(id.data, w, h, w / pw, state, luts.u, { inPlace: !!color, color });
        M.blend(out, color || id.data, out, full);
      } else out = E.run(id.data, w, h, w / pw, state, luts.u, { inPlace: true });
      if (out !== id.data) id.data.set(out);
      x.putImageData(id, 0, 0);
      const jpeg = !!target && target.type === "image/jpeg";
      const blob = await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("encode"))), jpeg ? "image/jpeg" : "image/png", 0.95));
      if (native) {
        const res = await fetch("/api/export", { method: "POST", body: await blob.arrayBuffer() });
        if (!res.ok) throw new Error(await res.text());
        info.textContent = "Salvo: " + target.name;
      } else { const a = el("a"); a.href = URL.createObjectURL(blob); a.download = base + ".png"; a.click(); info.textContent = `Salvo: ${base}.png`; }
    } catch (err) {
      console.error(err);
      info.textContent = "A exportação falhou. Confira se dá para gravar nessa pasta; se a foto for muito grande, pode ter faltado memória.";
    }
    setBusy(""); exporting = false; $("btnExport").disabled = false;
  }
  $("btnExport").addEventListener("click", exportImage);

  /* ---------- atualização ---------- */
  if (native) {
    const btn = $("btnUpdate"), dlg = $("updDialog"), status = $("updStatus"), go = $("btnUpdGo"), later = $("btnUpdLater");
    const WARN = "O app fecha e abre de novo na versão nova. Exporte antes a foto em que está mexendo.";
    let upd = null, updating = false;
    btn.hidden = false;
    function showUpdate() {
      $("updTitle").textContent = "Versão " + upd.latest;
      $("updNotes").textContent = upd.notes.replace(/^[-*] /gm, "• ").replace(/[`*]/g, "");
      status.textContent = `Você está na ${upd.current}. ${WARN}`;
      dlg.showModal();
    }
    async function check(quiet) {
      btn.disabled = true;
      if (!quiet) info.textContent = "Procurando atualização…";
      try {
        const u = await native.CheckUpdate();
        btn.title = "Versão " + u.current;
        upd = u.available ? u : null;
        if (upd) { btn.textContent = "Atualizar para " + upd.latest; btn.classList.add("news"); }
        if (!quiet) { info.textContent = upd ? "Há uma versão nova: " + upd.latest : `Você já está na versão mais nova (${u.current}).`; if (upd) showUpdate(); }
      } catch (err) { if (!quiet) info.textContent = "Não consegui procurar atualização: " + err; }
      btn.disabled = false;
    }
    btn.addEventListener("click", () => (upd ? showUpdate() : check(false)));
    later.addEventListener("click", () => dlg.close());
    dlg.addEventListener("cancel", e => { if (updating) e.preventDefault(); });
    $("btnUpdPage").addEventListener("click", () => window.runtime.BrowserOpenURL(upd.url));
    window.runtime.EventsOn("update-progress", p => { status.textContent = p < 100 ? `Baixando… ${p}%` : "Abrindo a versão nova…"; });
    go.addEventListener("click", async () => {
      if (exporting) { status.textContent = "Espere a exportação terminar."; return; }
      updating = go.disabled = later.disabled = true; status.textContent = "Baixando…";
      try { await native.StartUpdate(); }
      catch (err) {
        status.textContent = `Não deu para atualizar: ${err}. Você também pode baixar pelo GitHub.`;
        updating = go.disabled = later.disabled = false;
      }
    });
    check(true);
  }

  /* ---------- atalhos ---------- */
  window.addEventListener("keydown", e => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && (k === "z" || k === "y")) {
      // no nome da predefinição, Ctrl+Z desfaz o texto digitado
      if ((e.target.id === "presetName" && e.target.value) || $("updDialog").open) return;
      e.preventDefault();
      if (k === "y" || e.shiftKey) History.redo(); else History.undo();
      return;
    }
    if (tool && !mod && !$("updDialog").open && !/^(text|number)$/.test(e.target.type)) {
      if (k === "escape") { setTool(""); return; }
      if (k === "[" || k === "]") {
        const s = $("brushSize"); s.value = k === "]" ? Math.ceil(brush.size * 1.15) : Math.floor(brush.size / 1.15);
        s.dispatchEvent(new Event("input")); return;
      }
    }
    if (mod && k === "o") { e.preventDefault(); pickPhoto(); }
    else if (mod && k === "e") { e.preventDefault(); exportImage(); }
    else if (k === "f11" && native) {
      e.preventDefault();
      window.runtime.WindowIsFullscreen().then(on => (on ? window.runtime.WindowUnfullscreen() : window.runtime.WindowFullscreen()));
    }
  });

  /* ---------- início ---------- */
  (async () => {
    S = Object.assign(clone(E.BASE), clone(BUILTIN_PRESETS["Térmico"]));
    const demo = makeDemoScene(); setSource(demo, demo.width, demo.height, "exemplo");
    syncControls(); touch(true); History.commit(); requestAnimationFrame(loop);
    try { const list = await Store.load(); if (Array.isArray(list)) { userPresets = list.filter(p => p && typeof p.name === "string" && p.state); renderPresets(); } }
    catch (err) { console.error(err); }
  })();
})();
