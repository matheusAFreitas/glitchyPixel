"use strict";
/* glitchyPixel: o editor. Guarda o que está sendo editado (camadas, máscaras e a
   revelação da foto), pede a imagem pronta ao worker.js e liga os painéis.
   window.go só existe dentro do app (funções de app.go e library.go). Num
   navegador comum dá para editar e baixar o resultado, sem pastas nem edições
   guardadas. */
(() => {
  const E = Engine, R = Develop, M = Mask, { $, el, icon, button, press, clone, control, palette, say } = UI;
  const PREVIEW_LONG = 1200;   // lado maior da pré-visualização; os px dos controles valem nesta escala
  const native = window.go ? window.go.main.App : null;
  const body = document.body;

  /* ---------- o que está sendo editado ---------- */
  let photo = null;      // { name, path, key, w, h, el }, ou com `raw` no lugar de `el`
  let layers = [];       // de baixo para cima (ver layers.js); aqui também têm name, auto (nome dado pelo app) e preset
  let masks = {};        // id da camada -> { v, data }. Cada traço cria outro objeto, e o desfazer guarda os antigos
  let D = clone(R.NEUTRAL);
  let sel = 0;           // id da camada escolhida; 0 é a foto
  let nextId = 1, maskV = 0, seen = 1;

  const cur = () => layers.find(l => l.id === sel) || null;
  const random = () => Math.floor(Math.random() * 1e6);
  function makeLayer(fx, more) {
    const id = nextId++;
    return { name: "Camada " + id, auto: true, preset: "", ...Layers.NEW, ...more, id, fx: { ...clone(E.BASE), ...clone(fx) } };
  }
  // uma camada nova deixa a foto como está: a curva reta lê cada canal, porque a que lê o brilho daria preto e branco
  const cleanFx = () => ({ ...clone(E.BASE), ...BUILTIN_PRESETS["Limpo"], seed: random() });
  const bare = fx => JSON.stringify({ ...clone(E.BASE), ...fx, seed: 0 }), clean = bare(cleanFx());
  // nada foi feito nesta foto ainda
  const isBlank = () => JSON.stringify(D) === JSON.stringify(R.NEUTRAL) && layers.every(l => !masks[l.id] && l.mode === "normal" && bare(l.fx) === clean);

  /* ---------- as contas, fora da tela ---------- */
  function startWorker() {
    const w = new Worker("worker.js"), waiting = new Map(); let n = 0;
    const fail = msg => { for (const p of waiting.values()) p.no(new Error(msg)); waiting.clear(); };
    w.onmessage = ({ data: d }) => {
      const p = waiting.get(d.n);
      if (!p) return;
      if (d.step) { p.step(...d.step); return; }
      waiting.delete(d.n);
      if ("error" in d) p.no(new Error(d.error)); else p.yes(d.result);
    };
    w.onerror = e => fail(e.message || "worker");
    return {
      ask: (job, transfer = [], step = () => {}) => new Promise((yes, no) => { waiting.set(++n, { yes, no, step }); w.postMessage({ n, job }, transfer); }),
      end() { w.terminate(); fail("cancelado"); }
    };
  }
  const work = startWorker();

  /* ---------- imagem na tela ----------
     touch() avisa que algo mudou. Só um quadro é calculado por vez, sempre com o
     estado mais novo, e idle() espera a tela alcançar a edição. */
  const view = $("view"), vctx = view.getContext("2d");
  let px = null, shown = null;       // ImageData: a foto na pré-visualização e o resultado
  let input = null, hist = null;     // o que a camada escolhida recebe, e o histograma disso
  let dirty = false, flying = false, sent = {}, waiters = [], original = false;
  const faces = new Map();           // id da camada -> miniatura

  function touch() { if (photo) { dirty = true; frame(); } }
  async function frame() {
    if (flying || !dirty || !photo) return;
    flying = true; dirty = false;
    const now = photo, send = {}, has = {};
    for (const l of layers) {
      const m = masks[l.id]; if (!m) continue;
      has[l.id] = m.v; send[l.id] = sent[l.id] === m.v ? { v: m.v } : m;
    }
    sent = has;
    try {
      const r = await work.ask({ do: "frame", dev: D, layers, masks: send, sel, thumb: 48 });
      if (photo === now) receive(r);
    } catch (err) { console.error(err); say("Algo deu errado ao desenhar a foto. Desfaça a última mudança com Ctrl+Z.", { bad: true }); }
    flying = false;
    if (dirty) frame(); else { for (const f of waiters.splice(0)) f(); settled(); }
  }
  const idle = () => (flying || dirty ? new Promise(f => waiters.push(f)) : Promise.resolve());
  function receive(r) {
    if (r.photo) px = new ImageData(r.photo, r.w, r.h);
    if (r.image) shown = new ImageData(r.image, r.w, r.h);
    if (r.input) input = r.input;
    hist = r.hist;
    for (const [id, data] of r.thumbs) { faces.set(id, new ImageData(data, 48, 48)); drawFace(id); }
    if (r.photo) drawFace(0);
    paint(); curve.draw();
  }
  function paint() {
    if (!shown || body.classList.contains("loading")) return;
    if (view.width !== shown.width || view.height !== shown.height) { view.width = shown.width; view.height = shown.height; stage.reset(); }
    const m = !original && tab === "mask" && show.maskShow && masks[sel];
    if (!m) { vctx.putImageData(original ? px : shown, 0, 0); return; }
    const t = new ImageData(new Uint8ClampedArray(shown.data), shown.width, shown.height);
    stripes(t.data, m.data, shown.width); vctx.putImageData(t, 0, 0);
  }
  // listras claras e escuras: aparecem em cima de qualquer cor de glitch
  function stripes(d, m, w) {
    for (let p = 0, o = 0; p < m.length; p++, o += 4) {
      const a = (255 - m[p]) / 255 * 0.55;
      if (!a) continue;
      const v = ((p % w) + Math.floor(p / w)) % 16 < 8 ? 255 : 0;
      d[o] += (v - d[o]) * a; d[o + 1] += (v - d[o + 1]) * a; d[o + 2] += (v - d[o + 2]) * a;
    }
  }
  function settled() { Edits.write(); tiles(); }

  /* ---------- desfazer e refazer ----------
     Toda mudança chama changed(), que agenda um passo. Um arrasto vira um passo
     só (nada é gravado com o botão do mouse apertado), assim como as setas num
     mesmo controle. Qualquer outro clique ou tecla fecha o passo anterior antes de
     começar o dele. */
  const History = (() => {
    const MAX = 300, MAX_MASKS = 120;      // cada máscara ocupa até 1,4 MB
    let steps = [], pos = -1, timer = 0, down = false, last = null, hand = null;   // hand: o controle que o teclado está mexendo
    const now = () => ({ s: JSON.stringify([layers, D]), m: { ...masks }, sel });
    const same = (a, b) => a.s === b.s && Object.keys({ ...a.m, ...b.m }).every(id => a.m[id] === b.m[id]);
    function commit() {
      clearTimeout(timer); timer = 0;
      if (!photo) return;
      const n = now();
      if (pos >= 0 && same(steps[pos], n)) { buttons(); return; }
      steps.length = pos + 1; steps.push(n);
      while (steps.length > MAX || new Set(steps.flatMap(p => Object.values(p.m))).size > MAX_MASKS) steps.shift();
      pos = steps.length - 1; buttons(); Edits.later();
    }
    function later() { clearTimeout(timer); timer = down ? 0 : setTimeout(commit, 500); buttons(); }
    function buttons() {
      $("btnUndo").disabled = pos <= 0 && (pos < 0 || same(steps[pos], now()));
      $("btnRedo").disabled = pos >= steps.length - 1;
    }
    function go(d) {
      if (down || !photo || body.classList.contains("loading")) return;
      commit();
      const from = steps[pos], to = steps[pos + d];
      if (!to) return;
      pos += d; [layers, D] = JSON.parse(to.s); masks = { ...to.m };
      // mostra a camada que o passo mudou
      sel = [d < 0 ? from.sel : to.sel, to.sel].find(id => id === 0 || layers.some(l => l.id === id)) ?? 0;
      syncAll(); touch(); buttons(); Edits.later();
    }
    window.addEventListener("pointerdown", e => {
      // o número que está sendo digitado vale para a camada de agora, não para a que este clique vai escolher
      if (document.activeElement !== e.target) endTyping(".num, #seed");
      // o segundo clique num controle deslizante volta ao padrão: não fecha o passo que o primeiro abriu
      const twice = last && last.target === e.target && e.target.type === "range" && e.timeStamp - last.timeStamp < 500;
      if (!twice && timer) commit();
      last = e; hand = null; down = e.target.tagName !== "SELECT";   // a lista aberta pelo Windows engole o pointerup
    }, true);
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, () => { down = false; if (pos >= 0) later(); }, true);
    window.addEventListener("keydown", e => {
      if (timer && !(e.target === hand && /^(Arrow|Page|Home|End)/.test(e.key))) commit();
      hand = e.target;
    }, true);
    // o mouse saiu da janela, talvez para fechar: grava já, sem esperar o meio segundo
    document.documentElement.addEventListener("pointerleave", () => { if (timer) commit(); });
    return { commit, later, reset() { steps = []; pos = -1; commit(); }, undo: () => go(-1), redo: () => go(1) };
  })();
  $("btnUndo").addEventListener("click", History.undo);
  $("btnRedo").addEventListener("click", History.redo);
  function changed() { touch(); History.later(); }
  function endTyping(which = "input[type=text]") { const a = document.activeElement; if (a && a.matches(which)) a.blur(); }

  /* ---------- edição guardada de cada foto ----------
     Cada passo do histórico vai para o disco assim que a imagem dele fica pronta,
     com uma miniatura do resultado. A foto em si nunca é alterada. O que o disco
     recusar espera aqui e é tentado de novo, mesmo que a pessoa troque de foto. */
  const Edits = (() => {
    let saved = "", due = false, queue = Promise.resolve(), retry = 0, failed = false;
    const waiting = new Map();             // foto -> [edição, miniatura] que ainda não chegaram ao disco
    const packs = new WeakMap();           // máscara -> ela comprimida, para não comprimir de novo a cada passo
    const state = () => JSON.stringify([layers, D, Object.entries(masks).map(([id, m]) => [id, m.v])]);
    const base64 = blob => new Promise((yes, no) => { const f = new FileReader(); f.onload = () => yes(f.result.slice(f.result.indexOf(",") + 1)); f.onerror = no; f.readAsDataURL(blob); });
    const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));
    function pack(m) {
      if (!packs.has(m)) packs.set(m, through(m.data, new CompressionStream("deflate")).blob().then(base64));
      return packs.get(m);
    }
    function smaller(long) {
      const k = Math.min(1, long / Math.max(shown.width, shown.height)), full = el("canvas"), c = el("canvas");
      full.width = shown.width; full.height = shown.height; full.getContext("2d").putImageData(shown, 0, 0);
      c.width = Math.max(1, Math.round(full.width * k)); c.height = Math.max(1, Math.round(full.height * k));
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(full, 0, 0, c.width, c.height);
      return new Promise(yes => c.toBlob(yes, "image/jpeg", 0.85));
    }
    function write() {
      if (!due) return queue;
      due = false;
      const id = state();
      if (!native || !photo || !photo.key || !shown || id === saved) return queue;
      saved = id;
      const { key } = photo, { width: w, height: h } = shown, blank = isBlank();
      const doc = { v: 1, layers: clone(layers), dev: { ...D }, sel, masks: {} }, all = Object.entries(masks);
      const thumb = blank ? "" : smaller(400).then(base64).catch(err => { console.error(err); return ""; });   // sem a miniatura, a edição vai mesmo assim
      return queue = queue.then(async () => {
        for (const [i, m] of all) if (layerIn(doc, i)) doc.masks[i] = { w, h, z: await pack(m) };
        waiting.set(key, [blank ? "" : JSON.stringify(doc), await thumb]);
        await flush();
      }).catch(err => { console.error(err); saved = ""; say("Não consegui guardar a edição desta foto.", { bad: true }); });
    }
    async function flush() {
      clearTimeout(retry);
      let refused = 0;
      for (const [key, what] of waiting) {
        if (refused === 2) break;            // o problema não é de um arquivo só: não adianta insistir agora
        try { library.edited(key, await native.SaveEdit(key, ...what)); waiting.delete(key); }
        catch (err) { console.error(err); refused++; }
      }
      if (waiting.size) {
        say("Não consegui guardar a edição. Vou continuar tentando; confira se o disco está cheio.", { bad: true });
        retry = setTimeout(() => { queue = queue.then(flush); }, 5000);
      } else if (failed) say("Pronto, a edição foi guardada.");
      failed = waiting.size > 0;
    }
    const layerIn = (doc, id) => doc.layers.some(l => String(l.id) === String(id));

    // traz de volta o que write() guardou; w e h são os da pré-visualização
    async function read(text, w, h) {
      const doc = JSON.parse(text), found = {};
      for (const [id, m] of Object.entries(doc.masks || {})) {
        const z = Uint8Array.from(atob(m.z), c => c.charCodeAt(0));
        const data = new Uint8ClampedArray(await through(z, new DecompressionStream("deflate")).arrayBuffer());
        if (data.length !== m.w * m.h) continue;
        found[id] = { v: ++maskV, data: m.w === w && m.h === h ? data : data.constructor.from({ length: w * h },
          (_, p) => data[(((((p / w) | 0) + 0.5) * m.h / h) | 0) * m.w + (((p % w) + 0.5) * m.w / w | 0)]) };
      }
      return { layers: doc.layers.map(l => ({ ...Layers.NEW, name: "Camada", auto: false, preset: "", ...l, fx: { ...clone(E.BASE), ...l.fx } })),
        masks: found, D: { ...R.NEUTRAL, ...doc.dev }, sel: doc.sel };
    }
    return { read, write, waiting, later() { due = true; if (!flying && !dirty) write(); }, opened() { saved = state(); due = false; } };
  })();

  /* ---------- palco ---------- */
  let tab = "color", pulling = false, pointer = null;
  const ring = $("ring");
  const stage = makeStage({
    box: $("stage"), canvas: view,
    tool: () => (!photo || !shown ? null : painting() ? brushTool : pulling && tab === "color" && cur() ? pullTool : null),
    hover(x, y, e) {
      pointer = x === null ? null : { x, y, shift: e.shiftKey }; moveRing();
      if (tab === "color") curve.draw();
    },
    changed() { $("btnFit").textContent = stage.zoomed === 1 ? "Ajustar" : stage.zoomed.toFixed(1).replace(".", ",") + "×"; moveRing(); }
  });
  // a cor que a camada escolhida recebe no ponto debaixo do mouse
  function pixel() {
    if (!pointer || !input || !shown) return null;
    const x = Math.floor(pointer.x), y = Math.floor(pointer.y), o = (y * shown.width + x) * 4;
    return x < 0 || y < 0 || x >= shown.width || y >= shown.height ? null : [input[o], input[o + 1], input[o + 2]];
  }
  $("btnFit").addEventListener("click", stage.reset);
  $("btnZoomIn").addEventListener("click", () => stage.zoom(1.5));
  $("btnZoomOut").addEventListener("click", () => stage.zoom(1 / 1.5));

  function hold(on) { if (original !== on) { original = on; paint(); $("btnOriginal").setAttribute("aria-pressed", String(on)); } }
  $("btnOriginal").addEventListener("pointerdown", () => hold(true));
  for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) $("btnOriginal").addEventListener(ev, () => hold(false));

  /* ---------- curva ---------- */
  const NO_LUTS = E.lutsFor(E.BASE);
  let luts = NO_LUTS;
  const curve = makeCurve({
    get: () => ({ fx: cur() && cur().fx, luts, hist, pixel: pullTool.hand ? pullTool.from : pixel() }),
    changed() { editedFx(); }
  });
  const pullTool = {
    hand: null, from: null, y: 0,
    down(x, y, e) { const p = pixel(); if (!p) return; this.from = p; this.y = e.clientY; this.hand = curve.pull(p); },
    move(x, y, e) { if (this.hand) this.hand.by((this.y - e.clientY) / 260); },
    up() { if (this.hand) this.hand.end(); this.hand = null; }
  };
  function setPulling(on) { pulling = on; $("btnPull").setAttribute("aria-pressed", String(on)); $("stage").classList.toggle("pulling", on && tab === "color"); stage.cursor(); }
  $("btnPull").addEventListener("click", () => setPulling(!pulling));
  function randomCurve() {
    const n = 3 + Math.floor(Math.random() * 4), xs = [], y = () => (Math.random() < 0.72 ? (Math.random() < 0.5 ? 0 : 1) : Math.random());
    for (let i = 0; i < n; i++) xs.push(0.06 + Math.random() * 0.88);
    xs.sort((a, b) => a - b);
    return [[0, Math.random() < 0.8 ? 0 : 1], ...xs.map(x => [x, y()]), [1, y()]];
  }
  $("btnRandCurves").addEventListener("click", () => { cur().fx.curves = { r: randomCurve(), g: randomCurve(), b: randomCurve() }; editedFx(); });
  $("btnFlip").addEventListener("click", () => { const c = cur().fx.curves; c[curve.channel] = c[curve.channel].map(p => [p[0], 1 - p[1]]); editedFx(); });
  $("btnLine").addEventListener("click", () => { cur().fx.curves[curve.channel] = [[0, 0], [1, 1]]; editedFx(); });

  /* ---------- painéis de ajuste ---------- */
  const SYNC = [];                          // funções que levam o estado para cada controle
  const show = { maskShow: false };         // opções que valem só para a tela
  function place(host, list, get, set) {
    for (const c of list) { const k = control(c, () => get()[c.k], v => set(c.k, v)); $(host).append(k.node); SYNC.push(k.sync); }
  }
  const fx = () => (cur() ? cur().fx : E.BASE), setFx = (k, v) => { cur().fx[k] = v; editedFx(); };
  place("curveControls", Controls.CURVE, fx, setFx);
  place("colorControls", Controls.COLOR, fx, setFx);
  place("developControls", Controls.DEVELOP, () => D, (k, v) => { D[k] = v; changed(); });
  place("layerControls", Controls.LAYER, () => cur() || Layers.NEW, (k, v) => { cur()[k] = v; changed(); });
  $("btnDevReset").addEventListener("click", () => { D = clone(R.NEUTRAL); syncControls(); changed(); });

  for (const e of Controls.EFFECTS) {
    const box = el("section", "effect"), inside = el("div", "inside");
    const head = control({ k: e.toggle, t: "toggle", label: e.title }, () => fx()[e.toggle], v => { setFx(e.toggle, v); syncControls(); });
    inside.id = e.toggle + "-controls"; box.append(head.node, inside); $("effects").append(box);
    place(inside.id, e.controls, fx, setFx);
    SYNC.push(() => { head.sync(); box.classList.toggle("on", fx()[e.toggle]); });
  }
  const seed = $("seed");
  function setSeed(v) { setFx("seed", Math.max(0, Math.min(999999, Math.floor(v) || 0))); seed.value = fx().seed; }
  seed.addEventListener("change", () => setSeed(+seed.value.replace(/\D/g, "")));
  seed.addEventListener("keydown", e => { if (e.key === "Enter") seed.blur(); });
  $("btnSeed").addEventListener("click", () => setSeed(random()));
  SYNC.push(() => { seed.value = fx().seed; });

  function syncControls() {
    const l = cur();
    luts = l ? E.lutsFor(l.fx) : NO_LUTS;
    for (const f of SYNC) f();
    const n = Controls.EFFECTS.filter(e => fx()[e.toggle]).length;
    $("fxCount").textContent = n || ""; $("maskDot").textContent = masks[sel] ? "●" : "";
    $("btnDuplicate").disabled = $("btnDelete").disabled = !l;
    $("layerControls").hidden = !l; syncForm();
    $("over").parentNode.classList.toggle("off", !!l && layers[0] === l);     // embaixo de todas, as duas opções dão no mesmo
    $("tab-photo").hidden = !photo; $("develop").hidden = !(photo && photo.raw); $("noDevelop").hidden = !$("develop").hidden;
    $("noLayer").textContent = layers.length ? "Para mexer no glitch, escolha uma camada à esquerda." : "Esta foto está sem camadas. Escolha uma predefinição ou crie uma camada no +.";
    body.dataset.tab = l ? tab : "photo";
    press($("tabs").children, b => b.dataset.tab === tab);
    curve.draw();
  }
  // o glitch da camada escolhida mudou
  function editedFx() {
    const l = cur();
    luts = E.lutsFor(l.fx);
    if (l.preset) { l.preset = ""; markPresets(); }
    const strip = document.querySelector(`#layers [data-id="${l.id}"] .strip`);
    if (strip) palette(strip, l.fx);
    const n = Controls.EFFECTS.filter(e => l.fx[e.toggle]).length; $("fxCount").textContent = n || "";
    curve.draw(); changed();
  }
  function setTab(t) {
    if (!cur()) return;
    tab = t; if (t !== "color" && pulling) setPulling(false);
    syncControls(); syncBrush(); paint();
  }
  for (const b of $("tabs").children) b.addEventListener("click", () => setTab(b.dataset.tab));

  /* ---------- camadas ---------- */
  const list = $("layers");
  function drawFace(id) {
    const c = list.querySelector(`[data-id="${id}"] .face`);
    if (!c) return;
    if (id) { if (faces.has(id)) c.getContext("2d").putImageData(faces.get(id), 0, 0); }
    else if (px) c.getContext("2d").putImageData(new ImageData(Layers.crop(px.data, px.width, px.height, 48, 48).data, 48, 48), 0, 0);
  }
  function drawMaskFace(c, m) {
    const { width: w, height: h } = px, img = new ImageData(24, 24), s = Math.max(w, h) / 24;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const px = Math.floor(w / 2 + (x - 11.5) * s), py = Math.floor(h / 2 + (y - 11.5) * s), o = (y * 24 + x) * 4;
      if (px >= 0 && py >= 0 && px < w && py < h) img.data.fill(m.data[py * w + px], o, o + 3), img.data[o + 3] = 255;
    }
    c.getContext("2d").putImageData(img, 0, 0);
  }
  const canvas = (cls, size) => { const c = el("canvas", cls); c.width = c.height = size; return c; };

  function renderLayers() {
    const rows = layers.slice().reverse().map(l => {
      const row = el("li"), text = el("div", "text"), name = el("span", "name", l.name), strip = el("canvas", "strip");
      const eye = button("tool eye", l.on ? "Esconder a camada" : "Mostrar a camada", () => { l.on = !l.on; renderLayers(); syncBrush(); changed(); }, l.on ? "eye" : "hidden");
      row.dataset.id = l.id; row.tabIndex = 0; row.classList.toggle("off", !l.on);
      palette(strip, l.fx); text.append(name, strip); row.append(eye, canvas("face", 48), text);
      if (masks[l.id]) {
        const m = button("mask", "Editar a máscara", () => { select(l.id); setTab("mask"); }), c = canvas("", 24);
        m.textContent = ""; m.title = "Editar a máscara"; m.setAttribute("aria-label", "Editar a máscara"); drawMaskFace(c, masks[l.id]); m.append(c); row.append(m);
      }
      row.addEventListener("dblclick", e => { if (!e.target.closest("button")) rename(l, name); });
      row.addEventListener("pointerdown", e => { if (!e.button && !e.target.closest("button, input")) { select(l.id); drag(row, l, e); } });
      return row;
    });
    const base = el("li", "base"), text = el("div", "text");
    base.dataset.id = 0; base.tabIndex = 0; text.append(el("span", "name", "Foto"), el("span", "hint", photo && photo.raw ? "Revelação do RAW" : "Original"));
    base.append(canvas("face", 48), text); base.addEventListener("pointerdown", () => select(0));
    list.replaceChildren(...rows, base);
    for (const l of layers) drawFace(l.id);
    drawFace(0); markLayer();
  }
  function markLayer() {
    for (const li of list.children) { const on = +li.dataset.id === sel; li.classList.toggle("on", on); if (on) li.setAttribute("aria-current", "true"); else li.removeAttribute("aria-current"); }
  }
  function select(id) {
    if (sel === id) return;
    sel = id; markLayer(); syncControls(); syncBrush(); markPresets(); touch();
  }
  // pelo teclado: setas escolhem, Ctrl e setas mudam a ordem, F2 muda o nome
  list.addEventListener("keydown", e => {
    const at = [...list.children].indexOf(e.target), d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (at < 0) return;
    const go = i => { const li = list.children[i]; if (li) { select(+li.dataset.id); li.focus(); } };
    if (d && !e.ctrlKey) { e.preventDefault(); go(at + d); }
    else if (d && cur()) { e.preventDefault(); moveLayer(cur(), layers.indexOf(cur()) - d); go([...list.children].findIndex(li => +li.dataset.id === sel)); }
    else if (e.key === "Enter") go(at);
    else if (e.key === "F2" && cur()) rename(cur(), list.children[at].querySelector(".name"));
  });
  // arrastar uma camada muda a ordem; as outras abrem espaço
  function drag(row, l, start) {
    const rows = [...list.children].slice(0, -1), from = rows.indexOf(row), step = rows.length > 1 ? Math.abs(rows[1].offsetTop - rows[0].offsetTop) : 0;
    let to = from, moving = false;
    row.setPointerCapture(start.pointerId);
    row.onpointermove = e => {
      const d = e.clientY - start.clientY;
      if (!step || (!moving && Math.abs(d) < 5)) return;
      moving = true; row.classList.add("dragging");
      to = Math.max(0, Math.min(rows.length - 1, from + Math.round(d / step)));
      row.style.transform = `translateY(${Math.max(-from * step, Math.min((rows.length - 1 - from) * step, d))}px)`;
      rows.forEach((r, i) => { if (r !== row) r.style.transform = `translateY(${i > from && i <= to ? -step : i < from && i >= to ? step : 0}px)`; });
    };
    row.onpointerup = row.onpointercancel = () => {
      row.onpointermove = row.onpointerup = row.onpointercancel = null;
      if (moving) moveLayer(l, layers.length - 1 - to);
    };
  }
  function moveLayer(l, at) {
    if (at >= 0 && at < layers.length && layers[at] !== l) { layers.splice(layers.indexOf(l), 1); layers.splice(at, 0, l); changed(); }
    renderLayers(); syncControls();
  }
  function rename(l, span) {
    const inp = el("input"); inp.type = "text"; inp.maxLength = 40; inp.value = l.name; inp.setAttribute("aria-label", "Nome da camada");
    span.replaceWith(inp); inp.focus(); inp.select();
    inp.addEventListener("keydown", e => { if (e.key === "Escape") inp.value = l.name; if (e.key === "Enter" || e.key === "Escape") { e.stopPropagation(); inp.blur(); } });
    inp.addEventListener("blur", () => {
      const name = inp.value.trim(), still = layers.find(o => o.id === l.id);
      if (still && name && name !== still.name) { still.name = name; still.auto = false; History.later(); }
      renderLayers();
    });
  }
  // põe uma camada em cima da escolhida; com a foto escolhida, em cima de todas
  function insert(l) {
    layers.splice(cur() ? layers.indexOf(cur()) + 1 : layers.length, 0, l);
    sel = l.id; syncAll(); changed();
  }
  function newLayer() { if (photo) insert(makeLayer(cleanFx())); }
  function duplicate() {
    const l = cur(); if (!l) return;
    const { id } = l, copy = { ...clone(l), id: nextId++, name: l.name.replace(/ \(cópia\)$/, "") + " (cópia)", auto: false };
    if (masks[id]) masks = { ...masks, [copy.id]: masks[id] };
    insert(copy);
  }
  function deleteLayer() {
    const l = cur(); if (!l) return;
    const at = layers.indexOf(l), { [l.id]: gone, ...rest } = masks;
    layers.splice(at, 1); masks = rest; sel = layers.length ? layers[Math.max(0, at - 1)].id : 0;
    syncAll(); changed(); say(`“${l.name}” apagada. Ctrl+Z desfaz.`);
  }
  $("btnNew").addEventListener("click", newLayer);
  $("btnDuplicate").addEventListener("click", duplicate);
  $("btnDelete").addEventListener("click", deleteLayer);

  /* ---------- máscara ---------- */
  const brush = {}; for (const c of Controls.BRUSH) brush[c.k] = c.base;
  brush.edges = true;                       // o pincel é ferramenta, não edição: fica fora do desfazer
  let erase = false;                        // false: protege a foto; true: devolve o glitch
  let stroke = null;
  const painting = () => tab === "mask" && !!cur();
  place("brushControls", Controls.BRUSH, () => brush, (k, v) => { brush[k] = v; moveRing(); syncBrush(); });
  place("maskControls", Controls.MASK, () => ({ keep: cur() ? cur().keep : "below", ...show }), (k, v) => {
    if (k === "keep") { cur().keep = v; changed(); } else { show[k] = v; paint(); }
  });

  function setMask(data) {
    const { [sel]: old, ...rest } = masks;
    masks = data ? { ...rest, [sel]: { v: ++maskV, data } } : rest;
    renderLayers(); syncBrush(); $("maskDot").textContent = masks[sel] ? "●" : ""; changed();
  }
  const emptyMask = () => new Uint8ClampedArray(px.width * px.height);
  function setErase(on) { erase = on; syncBrush(); }
  function syncBrush() {
    press($("brushTool").children, b => (b.dataset.tool === "reveal") === erase);
    $("maskHint").textContent = cur() && !cur().on ? "Esta camada está escondida: a pintura só aparece quando você mostrar a camada de novo."
      : erase ? "Pinte na foto onde o glitch desta camada entra." : "Pinte na foto o que deve ficar livre desta camada.";
    $("tol").closest(".row").classList.toggle("off", !brush.edges);
    $("btnMaskInvert").disabled = $("btnMaskClear").disabled = !masks[sel];
    $("stage").classList.toggle("painting", painting()); stage.cursor(); moveRing();
  }
  function moveRing() {
    ring.hidden = !painting() || !pointer || !shown;
    if (ring.hidden) return;
    const s = $("stage").getBoundingClientRect(), r = view.getBoundingClientRect(), d = Math.max(4, brush.size * stage.scale);
    ring.style.width = ring.style.height = d + "px"; ring.classList.toggle("reveal", erase !== pointer.shift);
    ring.style.transform = `translate(${r.left - s.left + pointer.x * stage.scale - d / 2}px, ${r.top - s.top + pointer.y * stage.scale - d / 2}px)`;
  }
  const brushTool = {
    down(x, y, e) {
      stroke = M.stroke(masks[sel] && masks[sel].data, px.data, px.width, px.height,
        { value: erase !== e.shiftKey ? 255 : 0, size: brush.size, soft: brush.soft, tol: brush.edges ? brush.tol : null });
      this.move(x, y);
    },
    move(x, y) { stroke.to(x, y); masks = { ...masks, [sel]: { v: ++maskV, data: stroke.mask } }; touch(); },
    up() { stroke = null; renderLayers(); syncControls(); syncBrush(); History.later(); }
  };
  for (const b of $("brushTool").children) b.addEventListener("click", () => setErase(b.dataset.tool === "reveal"));
  $("btnMaskAll").addEventListener("click", () => { setMask(emptyMask()); setErase(true); });
  $("btnMaskInvert").addEventListener("click", () => setMask(M.invert(masks[sel].data)));
  $("btnMaskClear").addEventListener("click", () => { setMask(null); setErase(false); });

  /* ---------- predefinições ----------
     "b:" de fábrica, "u:" da pessoa e "last" para as camadas da foto anterior.
     Uma com `state` vale para a camada escolhida; uma com `layers` troca todas. */
  let presets = [], unknown = [], lastLook = null, saveAll = false;   // unknown: as que esta versão não entende, que ficam no arquivo como estão
  const TW = 128, TH = 88, drawn = new Map();       // predefinição -> miniatura feita com a foto atual
  const Store = native
    ? { load: () => native.LoadPresets(), save: list => native.SavePresets(list) }
    : { load: async () => JSON.parse(localStorage.getItem("glitchypixel.presets") || "[]"),
        save: async list => localStorage.setItem("glitchypixel.presets", JSON.stringify(list)) };
  let loaded = false;
  async function loadPresets() {
    const all = await Store.load() || [];
    presets = all.filter(usable); unknown = all.filter(p => !usable(p)); loaded = true; renderPresets();
  }
  const usable = p => { try { return typeof p.name === "string" && !!(p.state || p.layers) && stackOf(p).every(l => E.lutsFor(l.fx)); } catch (_) { return false; } };
  const stackOf = p => p.layers || [{ ...Layers.NEW, fx: { ...clone(E.BASE), ...p.state } }];
  function presetList() {
    const all = Object.entries(BUILTIN_PRESETS).map(([name, state]) => ({ key: "b:" + name, name, state }));
    if (lastLook) all.unshift({ key: "last", name: "Da foto anterior", layers: lastLook });
    return all.concat(presets.map(p => ({ ...p, key: "u:" + p.name, user: true })));
  }
  function renderPresets() {
    $("presets").replaceChildren(...presetList().map(p => {
      const tile = el("div", "tile"), use = button("use", p.name, () => applyPreset(p)), pic = el("canvas", "pic"), strips = el("span", "strips");
      pic.width = TW; pic.height = TH; use.textContent = "";
      for (const l of stackOf(p).slice().reverse()) { const s = el("canvas", "strip"); palette(s, l.fx); strips.append(s); }
      use.append(pic, strips, el("span", "name", p.name)); use.title = p.name + (p.layers ? ` (${p.layers.length} camada${p.layers.length > 1 ? "s" : ""}, troca todas)` : "");
      tile.dataset.key = p.key; tile.append(use);
      if (p.user) {
        const del = button("del", "×", () => {
          if (del.dataset.armed) { deletePreset(p.name); return; }
          del.dataset.armed = "1"; del.textContent = "Apagar?";
          setTimeout(() => { delete del.dataset.armed; del.textContent = "×"; }, 2500);
        });
        del.setAttribute("aria-label", "Apagar " + p.name); tile.append(del);
      }
      return tile;
    }));
    markPresets(); tiles();
  }
  function markPresets() { const l = cur(), key = l && l.preset; for (const t of $("presets").children) t.classList.toggle("on", t.dataset.key === key); }
  // as miniaturas das predefinições usam a foto aberta e são feitas quando sobra tempo
  let tiling = false;
  async function tiles() {
    if (tiling || !photo || flying || dirty) return;
    tiling = true;
    const version = () => `${photo.id} ${photo.raw ? JSON.stringify(D) : ""} `;
    for (const p of presetList()) {
      const tile = $("presets").querySelector(`[data-key="${CSS.escape(p.key)}"]`), want = version() + JSON.stringify(stackOf(p));
      if (!tile || tile.dataset.done === want) continue;
      if (flying || dirty) break;             // a foto em si vem antes
      if (!drawn.has(want)) {
        const d = await work.ask({ do: "tile", layers: stackOf(p), tw: TW, th: TH }).catch(err => { console.error(err); return new Uint8ClampedArray(TW * TH * 4); });
        if (!want.startsWith(version())) break;   // a foto mudou no meio
        if (drawn.size > 200) drawn.clear();
        drawn.set(want, new ImageData(d, TW, TH));
      }
      if (tile.isConnected) { tile.querySelector(".pic").getContext("2d").putImageData(drawn.get(want), 0, 0); tile.dataset.done = want; }
    }
    tiling = false;
    if (!flying && !dirty && [...$("presets").children].some(t => !(t.dataset.done || "").startsWith(version()))) setTimeout(tiles, 0);
  }

  function applyPreset(p) {
    if (!photo) return;
    if (p.layers) {
      layers = p.layers.map(l => makeLayer(l.fx, { ...clone(l), preset: p.key })); masks = {};
      sel = layers.length ? layers[layers.length - 1].id : 0;
      say(`Camadas trocadas por “${p.name}”. Ctrl+Z desfaz.`);
    } else {
      let l = cur() || layers[layers.length - 1];
      if (!l) layers.push(l = makeLayer(cleanFx()));
      const { seed } = l.fx;
      l.fx = { ...clone(E.BASE), ...clone(p.state) };
      if (!p.user) l.fx.seed = seed;          // as de fábrica mantêm o sorteio da camada
      if (l.auto) l.name = p.name;
      l.preset = p.key; l.on = true; sel = l.id;
    }
    syncAll(); changed();
  }
  const single = () => cur() || (layers.length === 1 ? layers[0] : null);   // a camada de "Só esta camada"
  function presetForm(open) {
    $("presetForm").hidden = !open; setSaveAll(false); syncForm();
    if (open) { $("presetName").value = ""; $("presetName").focus(); }
  }
  function syncForm() { const l = single(); $("presetWhat").hidden = layers.length < 2 || !l; if (!l || layers.length < 2) setSaveAll(!l); }
  function setSaveAll(on) { saveAll = on; press($("presetWhat").children, b => (b.dataset.what === "all") === on); }
  for (const b of $("presetWhat").children) b.addEventListener("click", () => setSaveAll(b.dataset.what === "all"));
  $("btnSavePreset").addEventListener("click", () => presetForm($("presetForm").hidden));
  $("btnPresetCancel").addEventListener("click", () => presetForm(false));
  $("presetName").addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); presetForm(false); } });
  $("presetForm").addEventListener("submit", async e => {
    e.preventDefault();
    const name = $("presetName").value.trim();
    // sem saber o que há no arquivo, gravar apagaria as outras
    if (!loaded) await loadPresets().catch(err => console.error(err));
    if (!loaded) { say("Não consegui ler as suas predefinições, então não dá para salvar outra agora.", { bad: true }); return; }
    if (!name) { say("Dê um nome à predefinição antes de salvar."); $("presetName").focus(); return; }
    if (!layers.length) { say("Crie uma camada antes de salvar uma predefinição."); return; }
    const entry = saveAll ? { name, layers: layers.map(({ id, preset, ...l }) => clone(l)) } : { name, state: clone(single().fx) };
    const at = presets.findIndex(p => p.name === name), next = presets.slice(), owners = saveAll ? layers.slice() : [single()];
    if (at >= 0) next[at] = entry; else next.push(entry);
    if (!await savePresets(next)) return;
    for (const l of owners) l.preset = "u:" + name;
    presetForm(false); renderPresets(); History.later();
    say((at >= 0 ? "Predefinição atualizada: " : "Predefinição salva: ") + name);
  });
  async function deletePreset(name) {
    if (await savePresets(presets.filter(p => p.name !== name))) { renderPresets(); say("Predefinição apagada: " + name); }
  }
  async function savePresets(next) {
    try { await Store.save([...next, ...unknown]); presets = next; return true; }
    catch (err) { console.error(err); say("Não consegui gravar as predefinições. Confira se o disco está cheio.", { bad: true }); return false; }
  }

  function syncAll() { renderLayers(); syncControls(); syncBrush(); markPresets(); paint(); }

  /* ---------- telas ---------- */
  const library = native ? makeLibrary({ native, open(p) { if (body.dataset.view === "photos") settle(); if (p) openPath(p); else openDemo(); } }) : null;
  // o segundo clique de um clique duplo na grade não pode cair num controle do editor que acabou de aparecer
  let settling = 0;
  function settle() { body.classList.add("settling"); clearTimeout(settling); settling = setTimeout(() => body.classList.remove("settling"), 500); }
  function setView(v) {
    if (v === "edit" && !photo && !body.classList.contains("loading")) { say("Escolha uma foto primeiro."); return; }
    body.dataset.view = v; press([$("goPhotos"), $("goEdit")], b => (b.id === "goPhotos") === (v === "photos"));
    if (v === "photos") { body.classList.remove("bare"); library.refresh(); } else { stage.place(); curve.draw(); }
    if (library) library.reveal();
    remember();
  }
  // se o app fechar com uma foto no editor, mesmo por queda de energia, ele reabre nela
  function remember() { if (library) library.last = (body.dataset.view === "edit" && photo && photo.path) || ""; }
  function setFilm(on) { body.classList.toggle("nofilm", !on); $("btnFilm").setAttribute("aria-pressed", String(on)); if (library) { if (library.film !== on) library.film = on; library.reveal(); } }
  $("goPhotos").addEventListener("click", () => (native ? setView("photos") : pickFile()));
  $("goEdit").addEventListener("click", () => setView("edit"));
  $("btnFilm").addEventListener("click", () => setFilm(body.classList.contains("nofilm")));
  if (native) window.addEventListener("focus", () => { if (body.dataset.view === "photos") library.refresh(); });

  /* ---------- abrir foto ---------- */
  let opening = 0;       // só a última foto pedida entra na tela
  const loading = on => body.classList.toggle("loading", on);
  function start() { endTyping(); clearTimeout(stepping); if (decoding) decoding(); loading(true); return ++opening; }
  // a foto em `photo` está pronta para mexer
  function ready() {
    loading(false); stage.reset(); paint(); remember();
    $("goEdit").disabled = false; $("btnExport").disabled = exporting;
  }

  // desiste da foto que estava abrindo e volta para a de antes
  function back() {
    start(); showInfo(); say("");
    if (library) library.mark(photo);
    if (photo) ready(); else { loading(false); if (library) setView("photos"); }
  }

  // pelo caminho, dentro do app: traz junto a edição guardada. `again` é a foto
  // em que o app foi fechado
  async function openPath({ path, key, name }, again) {
    if (photo && key && photo.key === key) { if (body.classList.contains("loading")) back(); setView("edit"); return; }
    const turn = start();
    setView("edit"); $("photoInfo").textContent = name || "";
    if (key) { library.mark({ key }); broken.delete(key); }
    try {
      await leave();
      const p = await native.OpenPhoto(path);
      if (turn !== opening) return;
      if (p.type === "folder") { back(); await library.show(p.path); setView("photos"); return; }
      if (!p.type) throw new Error("tipo");
      if (Edits.waiting.has(p.key)) p.edit = Edits.waiting.get(p.key)[0];
      if (again && p.edit) p.hello = "De volta à última foto, com a edição do jeito que estava.";
      library.mark(p); placeholder(p);
      if (p.type === "image/x-canon-cr3") say("Revelando o RAW…", { stay: true });
      const res = await fetch("/api/photo?f=" + encodeURIComponent(p.path));
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      if (turn === opening) await load(turn, new File([blob], p.name, { type: p.type }), p);
    } catch (err) { if (turn === opening && key) broken.add(key); failed(turn, err, again); }
  }
  async function openFile(file) {
    if (!file) return;
    const turn = start();
    setView("edit");
    try { await leave(); await load(turn, file, { name: file.name, type: file.type }); }
    catch (err) { failed(turn, err); }
  }
  async function openDemo() {
    const turn = start(), c = makeDemoScene();
    setView("edit"); if (library) library.mark(null);
    await leave();
    if (turn === opening) await begin({ name: "Foto de exemplo", w: c.width, h: c.height, el: c });
  }
  function failed(turn, err, quiet) {
    if (turn !== opening) return;             // já pediram outra foto
    console.error(err); back();
    if (!quiet) say(err.message === "tipo" ? "Esse arquivo não abre aqui. Use CR3, JPG, PNG ou WebP." : "Não consegui ler essa foto. O arquivo pode estar incompleto.", { bad: true });
  }
  // antes de trocar de foto: guarda a edição e lembra as camadas para a próxima
  async function leave() {
    if (!photo) return;
    History.commit(); await idle(); await Edits.write();
    if (!isBlank()) { lastLook = layers.map(({ id, preset, ...l }) => clone(l)); }
  }
  // enquanto a foto grande carrega, a miniatura dela já aparece
  function placeholder(p) {
    const now = opening, img = new Image();
    img.src = `/api/thumb?f=${encodeURIComponent(p.path)}&v=${p.key}-${p.edit.length}`;
    img.decode().then(() => {
      if (now !== opening || !body.classList.contains("loading")) return;
      const k = PREVIEW_LONG / Math.max(img.width, img.height);
      view.width = Math.round(img.width * k); view.height = Math.round(img.height * k); stage.reset();
      vctx.imageSmoothingQuality = "high"; vctx.drawImage(img, 0, 0, view.width, view.height);
    }).catch(() => { /* sem miniatura, espera a foto */ });
  }

  /* Cada pedido usa um worker novo, para a memória do leitor de RAW voltar inteira. */
  let decoding = null;   // interrompe o RAW que está abrindo, quando pedem outra foto
  function rawWorker(msg, opens) {
    return new Promise((yes, no) => {
      const w = new Worker("raw/worker.js"), end = (f, v) => { w.terminate(); if (opens) decoding = null; f(v); };
      if (opens) decoding = () => end(no, new Error("cancelado"));
      w.onmessage = e => (e.data.error ? end(no, new Error(e.data.error)) : end(yes, e.data));
      w.onerror = e => end(no, new Error(e.message || "worker"));
      w.postMessage(msg);
    });
  }
  // brilho médio (0 a 255) do JPEG que a câmera fez, para a revelação partir dele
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
  async function load(turn, file, p) {
    const more = { name: p.name, path: p.path, key: p.key, folder: p.folder };
    if (/\.cr3$/i.test(file.name)) {
      const raw = await rawWorker({ file, long: PREVIEW_LONG }, true);
      raw.file = file; raw.base = R.baseExposure(raw, raw.thumb ? await thumbLuma(raw.thumb) : null); delete raw.thumb;
      if (turn === opening) await begin({ ...more, w: raw.fullW, h: raw.fullH, raw }, p.edit, p.hello);
      return;
    }
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("tipo");
    const img = new Image(), url = URL.createObjectURL(file);
    try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
    if (turn === opening) await begin({ ...more, w: img.naturalWidth, h: img.naturalHeight, el: img }, p.edit, p.hello);
  }

  // troca a foto que está sendo editada; a de antes só sai da tela quando a nova está desenhada
  async function begin(p, edit, hello = "") {
    const now = opening;
    let old = null, w, h, open, trouble = "";
    if (p.raw) { ({ w, h } = p.raw); const { lin, clip, matrix, base } = p.raw; open = { w, h, lin, clip, matrix, base }; }
    else {
      const k = Math.min(1, PREVIEW_LONG / Math.max(p.w, p.h)), c = el("canvas");
      w = c.width = Math.max(1, Math.round(p.w * k)); h = c.height = Math.max(1, Math.round(p.h * k));
      const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(p.el, 0, 0, w, h);
      open = { w, h, data: x.getImageData(0, 0, w, h).data };
    }
    if (edit) {
      try { old = await Edits.read(edit, w, h); }
      catch (err) { console.error(err); trouble = "A edição guardada desta foto está estragada, então ela abriu sem edição."; }
    }
    await idle();
    if (now !== opening) return;
    photo = { ...p, id: seen++ }; sent = {}; faces.clear(); shown = input = hist = null; pointer = null;
    px = open.data ? new ImageData(new Uint8ClampedArray(open.data), w, h) : new ImageData(w, h);
    if (old) {
      ({ layers, masks, D } = old); nextId = 1 + Math.max(0, ...layers.map(l => l.id));
      sel = layers.some(l => l.id === old.sel) || old.sel === 0 ? old.sel : (layers[layers.length - 1] || { id: 0 }).id;
    } else {
      nextId = 1; layers = [makeLayer(cleanFx())]; masks = {}; D = clone(R.NEUTRAL);
      sel = p.raw ? 0 : layers[0].id;         // um RAW começa pela revelação
    }
    work.ask({ do: "open", photo: open }).catch(err => console.error(err));
    if (tab === "mask") tab = "color";
    setErase(false); setPulling(false); presetForm(false);
    History.reset(); Edits.opened(); showInfo(); say(trouble || hello, { bad: !!trouble });
    touch(); renderPresets(); syncAll();
    await idle();
    if (now === opening) ready();
  }
  function showInfo() {
    const box = $("photoInfo");
    box.replaceChildren();
    if (photo) box.append(el("b", "", photo.name), ` ${photo.w} × ${photo.h}${photo.raw ? ", " + photo.raw.model : ""}`);
  }

  async function pickFile() {
    if (!native) { $("file").click(); return; }
    try { const p = await native.PickPhoto(); if (p) await openPath(p); }
    catch (err) { console.error(err); say("Não consegui abrir a janela de escolher foto.", { bad: true }); }
  }
  $("btnFile").addEventListener("click", pickFile);
  $("file").addEventListener("change", e => { openFile(e.target.files[0]); e.target.value = ""; });
  let over = 0;
  const files = e => e.dataTransfer && e.dataTransfer.types.includes("Files");
  window.addEventListener("dragenter", e => { if (files(e)) { over++; body.classList.add("drop"); } });
  window.addEventListener("dragleave", e => { if (files(e) && --over <= 0) { over = 0; body.classList.remove("drop"); } });
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => {
    e.preventDefault(); over = 0; body.classList.remove("drop");
    if (!native && files(e)) openFile(e.dataTransfer.files[0]);
  });
  // dentro do app, o Wails descobre o caminho do que foi solto
  if (native) window.runtime.OnFileDrop((x, y, paths) => { if (paths[0]) openPath({ path: paths[0], name: paths[0].split(/[\\/]/).pop() }); }, false);

  /* ---------- exportar em resolução total ---------- */
  let exporting = false;
  async function exportImage() {
    if (!photo || exporting || body.classList.contains("loading")) return;
    exporting = true; endTyping();
    const name = photo.name.replace(/\.[^.]+$/, "") + "-glitch.png";
    let target = { name, type: "image/png" };
    // a edição pode mudar, e até a foto, enquanto o arquivo é feito: vale a do clique
    History.commit(); await idle();
    const src = photo, dev = clone(D), guide = { data: px.data, w: px.width, h: px.height };
    const job = { do: "export", scale: 0, layers: clone(layers), masks: { ...masks }, guide, type: "" };
    if (native) {
      try { target = await native.PickExport(name); }
      catch (err) { console.error(err); say("Não consegui abrir a janela de salvar.", { bad: true }); target = null; }
      if (!target) { exporting = false; return; }
    }
    $("btnExport").disabled = true;
    const size = `${src.w} × ${src.h}`, helper = startWorker();
    say(src.raw ? `Revelando ${size} para exportar…` : `Exportando ${size}…`, { stay: true });
    try {
      let img;
      if (src.raw) {
        const { file, base, w, h, clip, matrix, lin } = src.raw;
        img = await rawWorker({ file, D: dev, preview: { base, w, h, clip, matrix, lin } });
      } else {
        const c = el("canvas"); c.width = src.w; c.height = src.h;
        const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src.el, 0, 0, src.w, src.h);
        img = { data: x.getImageData(0, 0, src.w, src.h).data, w: src.w, h: src.h };
        c.width = c.height = 0;               // devolve a memória já
      }
      Object.assign(job, img, { scale: img.w / guide.w, type: target.type });
      const blob = await helper.ask(job, [img.data.buffer], (i, of) => say(`Exportando ${size}${of > 1 ? `, camada ${i} de ${of}` : ""}…`, { stay: true }));
      if (native) {
        const res = await fetch("/api/export", { method: "POST", body: await blob.arrayBuffer() });
        if (!res.ok) throw new Error(await res.text());
      } else { const a = el("a"); a.href = URL.createObjectURL(blob); a.download = target.name; a.click(); }
      say("Salvo: " + target.name);
    } catch (err) {
      console.error(err);
      say("A exportação falhou. Confira se dá para gravar nessa pasta; se a foto for muito grande, pode ter faltado memória.", { bad: true });
    }
    helper.end(); exporting = false; $("btnExport").disabled = !photo;
  }
  $("btnExport").addEventListener("click", exportImage);

  /* ---------- atualização ---------- */
  if (native) {
    const btn = $("btnUpdate"), dlg = $("updDialog"), status = $("updStatus"), go = $("btnUpdGo"), later = $("btnUpdLater");
    let upd = null, updating = false;
    btn.hidden = false;
    function showUpdate() {
      $("updTitle").textContent = "Versão " + upd.latest;
      $("updNotes").textContent = upd.notes.replace(/^[-*] /gm, "• ").replace(/[`*]/g, "");
      status.textContent = `Você está na ${upd.current}. O app fecha e abre de novo na versão nova; as suas edições ficam guardadas.`;
      dlg.showModal();
    }
    async function check(quiet) {
      btn.disabled = true;
      if (!quiet) say("Procurando atualização…", { stay: true });
      try {
        const u = await native.CheckUpdate();
        btn.title = "Versão " + u.current;
        upd = u.available ? u : null;
        if (upd) { btn.textContent = "Atualizar para " + upd.latest; btn.classList.add("news"); }
        if (!quiet) { say(upd ? "Há uma versão nova: " + upd.latest : `Você já está na versão mais nova (${u.current}).`); if (upd) showUpdate(); }
      } catch (err) { if (!quiet) say("Não consegui procurar atualização: " + err, { bad: true }); }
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
      try {
        await leave();
        if (Edits.waiting.size) throw "a edição desta foto ainda não foi guardada";
        await native.StartUpdate();
      }
      catch (err) {
        status.textContent = `Não deu para atualizar: ${err}. Você também pode baixar pelo GitHub.`;
        updating = go.disabled = later.disabled = false;
      }
    });
    check(true);
  }

  /* ---------- atalhos ---------- */
  for (const [k, what] of Controls.KEYS) { const t = el("dt"); for (const one of k.split(" ")) t.append(el("kbd", "", one)); $("keys").append(t, el("dd", "", what)); }
  $("btnKeys").addEventListener("click", () => $("keysDialog").showModal());
  $("btnKeysClose").addEventListener("click", () => $("keysDialog").close());
  // depois do mouse, botões e controles largam o foco: Espaço, setas e letras voltam a ser atalhos
  document.addEventListener("click", e => { if (e.detail && document.activeElement?.tagName === "BUTTON" && !document.querySelector("dialog[open]")) document.activeElement.blur(); });
  window.addEventListener("pointerup", () => { if (document.activeElement?.type === "range") document.activeElement.blur(); }, true);

  let stepping = 0;                         // segurando a seta, só a foto em que ela para é aberta
  const broken = new Set();                 // as que não abriram: as setas passam por cima delas
  function step(d) {
    const p = library && library.next(d, broken);
    if (!p) return;
    if (!body.classList.contains("loading")) { openPath(p); return; }
    start(); library.mark({ key: p.key }); $("photoInfo").textContent = p.name;
    stepping = setTimeout(() => { const { view } = body.dataset; openPath(p); setView(view); }, 150);
  }
  const biggerBrush = up => { brush.size = Math.max(4, Math.min(400, up ? Math.ceil(brush.size * 1.15) : Math.floor(brush.size / 1.15))); for (const f of SYNC) f(); moveRing(); };
  window.addEventListener("keydown", e => {
    if (document.querySelector("dialog[open]")) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, t = document.activeElement || body, writing = t.matches("input[type=text], select");
    const busy = body.classList.contains("loading"), inEdit = body.dataset.view === "edit", editing = inEdit && photo && !busy;
    const run = f => { e.preventDefault(); f(); };
    if (k === "f11" && native) return run(() => window.runtime.WindowIsFullscreen().then(on => (on ? window.runtime.WindowUnfullscreen() : window.runtime.WindowFullscreen())));
    if (mod && k === "o") return run(pickFile);
    if (mod && k === "e") return run(exportImage);
    if (writing) return;                      // Ctrl+Z num texto desfaz o texto
    if (!mod && k === "g") return run(() => $("goPhotos").click());
    if (!mod && k === "e") return run(() => setView("edit"));
    if (k === "escape" && body.dataset.view === "photos" && photo) return run(() => setView("edit"));
    // também enquanto uma foto abre, para passar depressa por várias
    if (inEdit && !mod && (k === "arrowleft" || k === "arrowright") && t.type !== "range") return run(() => step(k === "arrowright" ? 1 : -1));
    if (!editing) return;
    if (mod) {
      if (k === "z") return run(e.shiftKey ? History.redo : History.undo);
      if (k === "y") return run(History.redo);
      if (k === "j") return run(duplicate);
      if (k === "n" && e.shiftKey) return run(newLayer);
      if (k === "0") return run(stage.reset);
      if (k === "=" || k === "+") return run(() => stage.zoom(1.5));
      if (k === "-") return run(() => stage.zoom(1 / 1.5));
      return;
    }
    if (k === " " && t.tagName !== "BUTTON") return run(() => stage.hand(true));
    if (k === "\\") return run(() => hold(true));
    if (k === "delete") return run(deleteLayer);
    if (k === "m") return run(() => setTab(tab === "mask" ? "color" : "mask"));
    if (k === "t") return run(() => $("btnFilm").click());
    if (k === "f") return run(() => { body.classList.toggle("bare"); stage.place(); });
    if (k === "escape") { if (body.classList.contains("bare")) return run(() => { body.classList.remove("bare"); stage.place(); }); if (pulling) setPulling(false); else if (painting()) setTab("color"); return; }
    if (k === "shift" && pointer) { pointer.shift = true; moveRing(); }
    if (painting() && k === "x") return run(() => setErase(!erase));
    if (painting() && (k === "[" || k === "]")) run(() => biggerBrush(k === "]"));
  });
  window.addEventListener("keyup", e => {
    if (e.key === " ") stage.hand(false);
    if (e.key === "\\") hold(false);
    if (e.key === "Shift" && pointer) { pointer.shift = false; moveRing(); }
  });
  window.addEventListener("blur", () => { stage.hand(false); hold(false); });

  /* ---------- início ---------- */
  (async () => {
    renderPresets(); syncAll();
    if (!native) { body.classList.add("nofilm", "web"); $("goPhotos").textContent = "Abrir foto"; $("goEdit").hidden = true; await openDemo(); }
    else {
      await library.load();
      const { last } = library;
      if (last) loading(true); else setView("photos");
      await library.start(); setFilm(library.film);
      // esquece a foto até ela abrir: se for ela que derruba o app, ele não fica preso nisso
      if (last) { library.last = ""; openPath({ path: last, name: last.split(/[\\/]/).pop() }, true); }
    }
    try { await loadPresets(); }
    catch (err) { console.error(err); say("Não consegui ler as suas predefinições.", { bad: true }); }
  })().catch(err => { console.error(err); say("Algo deu errado ao abrir o app: " + err, { bad: true }); });
})();
