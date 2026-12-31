"use strict";
/* glitchyPixel: o editor. Guarda o que está sendo editado (camadas, máscaras e a
   revelação da foto), pede a imagem pronta ao worker.js e liga os painéis.
   window.go só existe dentro do app (funções de app.go, library.go e exports.go). Num
   navegador comum dá para editar e baixar o resultado, sem pastas nem edições
   guardadas. */
(() => {
  const E = Engine, R = Develop, M = Mask, { $, el, icon, button, press, clone, control, palette, say } = UI;
  const PREVIEW_LONG = 1200;   // lado maior da pré-visualização; os px dos controles valem nesta escala
  const native = window.go ? window.go.main.App : null;
  const body = document.body;

  /* ---------- o que está sendo editado ---------- */
  let photo = null;      // { name, path, key, copy, w, h, el }, ou com `raw` no lugar de `el`
  let layers = [];       // de baixo para cima (ver layers.js); aqui também têm name, auto (nome dado pelo app) e preset
  let masks = {};        // chave (ver layers.js) -> { v, data }. Cada traço cria outro objeto, e o desfazer guarda os antigos
  let D = clone(R.NEUTRAL);
  let crop = null;       // o corte da foto (ver crop.js), ou null
  let sel = 0;           // id da camada escolhida; 0 é a foto
  let nextId = 1, maskV = 0, seen = 1;

  const SEEDS = Controls.EFFECTS.map(e => e.seed).filter(Boolean);
  const cur = () => layers.find(l => l.id === sel) || null;
  const words = () => ({ ...Lettering.BASE, ...cur()?.text }), wordy = () => !!cur()?.text;      // o texto da camada escolhida, e se ela é um
  const textsOf = stack => stack.filter(l => l.text).map(l => ({ ...Lettering.BASE, ...l.text }));
  const random = () => Math.floor(Math.random() * 1e6);
  // `extra` marca a camada de enfeites que veio com uma predefinição, e que sai quando outra entra no lugar
  function makeLayer(fx, more) {
    const id = nextId++;
    return { name: "Camada " + id, auto: true, preset: "", ...Layers.NEW, ...more, id, fx: { ...clone(E.BASE), ...clone(fx) } };
  }
  // uma camada nova deixa a foto como está: a curva reta lê cada canal, porque a que lê o brilho daria preto e branco
  const cleanFx = () => ({ ...clone(E.BASE), ...BUILTIN_PRESETS["Limpo"], seed: random() });
  const bare = fx => JSON.stringify({ ...clone(E.BASE), ...fx, ...Object.fromEntries(SEEDS.map(k => [k, null])), seed: 0 }), clean = bare(cleanFx());
  // nada foi feito nesta foto ainda
  const isBlank = () => !crop && JSON.stringify(D) === JSON.stringify(R.NEUTRAL) && !Object.keys(masks).length && layers.every(l => !l.text && l.mode === "normal" && bare(l.fx) === clean);
  // uma camada de uma versão anterior, com os nomes de agora
  const renamed = l => {
    const now = n => RENAMED_PRESETS[n] || n;
    return { ...l, name: l.auto ? now(l.name) : l.name, preset: l.preset.startsWith("b:") ? "b:" + now(l.preset.slice(2)) : l.preset };
  };
  // uma camada sem o que só serve nesta foto: o contorno desenhado à mão
  const portable = ({ id, preset, ...l }) => ({ ...clone(l), fx: { ...clone(l.fx), smearLine: Layers.unhanded(l.fx.smearLine) } });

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
  const view = $("view"), before = $("before"), [vctx, bctx] = [view, before].map(c => c.getContext("2d"));
  let px = null, shown = null;       // ImageData: a foto na pré-visualização e o resultado
  let input = null, hist = null, line = null;     // o que a camada escolhida recebe, o histograma disso e os contornos que ela usa
  let dirty = false, flying = false, sent = {}, waiters = [];
  const faces = new Map();           // id da camada -> miniatura

  function touch() { if (photo) { dirty = true; frame(); } }
  async function frame() {
    if (flying || !dirty || !photo) return;
    flying = true; dirty = false;
    const now = photo, send = {}, has = {};
    for (const [key, m] of Object.entries(masks)) { has[key] = m.v; send[key] = sent[key] === m.v ? { v: m.v } : m; }
    sent = has;
    try {
      const r = await work.ask({ do: "frame", dev: D, layers: framed(), masks: send, sel, thumb: 48 });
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
    hist = r.hist; line = r.line;
    for (const [id, data] of r.thumbs) { faces.set(id, new ImageData(data, 48, 48)); drawFace(id); }
    if (r.photo) drawFace(0);
    paint(); curve.draw(); syncEdge();
  }
  // o pedaço da pré-visualização que o corte deixa
  function part(c = crop) {
    const { width: w, height: h } = shown;
    return c ? Crop.scale(c, photo.w, photo.h, w, h) : { x: 0, y: 0, w, h };
  }
  // as camadas, com a parte da foto que o vidro do CRT e os cantos da lente emolduram: a que o corte deixa. Enquanto a pessoa corta, é a foto inteira
  function framed(stack = layers) {
    if (!crop || draft) return stack;
    const crtArea = [crop.x / photo.w, crop.y / photo.h, (crop.x + crop.w) / photo.w, (crop.y + crop.h) / photo.h];
    return stack.map(l => (l.fx.crtOn || l.fx.lensOn ? { ...l, fx: { ...l.fx, crtArea } } : l));
  }
  function paint() {
    if (!shown || body.classList.contains("loading")) return;
    // enquanto a pessoa corta, a foto aparece inteira e com o glitch
    const { x, y, w, h } = part(draft ? null : crop), seen = trial && trial.img, how = draft || (seen && compare === "photo") ? "" : compare, resized = view.width !== w || view.height !== h;
    if (resized) for (const c of [view, before]) { c.width = w; c.height = h; }
    stage.origin(x, y); stage.split(how === "side");
    if (resized) stage.reset();
    const lit = tab === "color" && cur() && input && !draft && !seen ? curve.lit() : null;
    vctx.putImageData(seen || dress(how === "photo" ? px : shown, lit), -x, -y);
    if (how === "side") bctx.putImageData(dress(px, lit), -x, -y);
    $("tag").hidden = !how && !seen; $("tag").textContent = seen ? "Testando: " + trial.name : how === "photo" ? "Original" : "Editado";
    drawMarks();
  }
  // a imagem com só os pontos que lit() escolhe acesos
  function dress(img, lit) {
    if (!lit) return img;
    const t = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), d = t.data;
    for (let o = 0; o < d.length; o += 4) if (!lit(input[o], input[o + 1], input[o + 2])) { d[o] = d[o] * 0.2 + 48; d[o + 1] = d[o + 1] * 0.2 + 48; d[o + 2] = d[o + 2] * 0.2 + 48; }
    return t;
  }
  function settled() { Edits.finish(); tiles(); }

  /* ---------- testar sem mexer na edição ----------
     Com Shift, segurar o botão do mouse num efeito, numa predefinição ou num estilo de texto
     mostra só ele, em cima da foto original. Soltar um dos dois devolve a edição, que não
     muda em nada: a imagem do teste é feita à parte e nem entra no desfazer. */
  let trial = null;      // { name, img }, com img só depois que a imagem chega
  async function startTrial(name, make) {
    const mine = trial = { name, img: null };
    try {
      const stack = await make();
      if (trial !== mine) return;
      const d = await work.ask({ do: "trial", layers: framed(stack) });
      if (trial !== mine) return;
      mine.img = new ImageData(d, px.width, px.height); paint();
    } catch (err) { console.error(err); if (trial === mine) say("Não consegui testar este efeito.", { bad: true }); }
  }
  function endTrial() { if (!trial) return; const { img } = trial; trial = null; if (img) paint(); }
  // find(alvo do clique) devolve [nome, função que faz as camadas], ou nada
  function tryOn(host, find) {
    let eat = false;        // o clique que termina o teste não pode ligar o efeito
    host.addEventListener("pointerdown", e => {
      const found = e.shiftKey && !e.button && photo && shown && !body.classList.contains("loading") && find(e.target);
      eat = !!found;
      if (found) startTrial(...found);
    });
    host.addEventListener("mousedown", e => { if (eat) e.preventDefault(); });      // o foco fica onde estava
    host.addEventListener("click", e => { if (eat) { e.preventDefault(); e.stopPropagation(); } }, true);
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, () => { if (eat) setTimeout(() => { eat = false; }); });
  }
  for (const ev of ["pointerup", "pointercancel", "blur"]) window.addEventListener(ev, endTrial);
  window.addEventListener("keyup", e => { if (e.key === "Shift") endTrial(); });

  /* ---------- desfazer e refazer ----------
     Toda mudança chama changed(), que agenda um passo. Um arrasto vira um passo
     só (nada é gravado com o botão do mouse apertado), assim como as setas num
     mesmo controle. Qualquer outro clique ou tecla fecha o passo anterior antes de
     começar o dele. */
  const History = (() => {
    const MAX = 300, MAX_MASKS = 120;      // cada máscara ocupa até 1,4 MB
    let steps = [], pos = -1, timer = 0, down = false, last = null, hand = null;   // hand: o controle que o teclado está mexendo
    const now = () => ({ s: JSON.stringify([layers, D, crop]), m: { ...masks }, sel });
    const same = (a, b) => a.s === b.s && Object.keys({ ...a.m, ...b.m }).every(id => a.m[id] === b.m[id]);
    function commit() {
      clearTimeout(timer); timer = 0;
      if (!photo) return;
      const n = now();
      if (pos >= 0 && same(steps[pos], n)) { buttons(); return; }
      steps.length = pos + 1; steps.push(n);
      while (steps.length > MAX || new Set(steps.flatMap(p => Object.values(p.m))).size > MAX_MASKS) steps.shift();
      pos = steps.length - 1; buttons(); Edits.save();
    }
    function later() { clearTimeout(timer); timer = down ? 0 : setTimeout(commit, 500); buttons(); }
    function buttons() {
      $("btnUndo").disabled = pos <= 0 && (pos < 0 || same(steps[pos], now()));
      $("btnRedo").disabled = pos >= steps.length - 1;
    }
    function go(d) {
      if (down || draft || !photo || body.classList.contains("loading")) return;
      commit();
      const from = steps[pos], to = steps[pos + d];
      if (!to) return;
      pos += d; [layers, D, crop] = JSON.parse(to.s); masks = { ...to.m }; reveal();
      // mostra a camada que o passo mudou
      sel = [d < 0 ? from.sel : to.sel, to.sel].find(id => id === 0 || layers.some(l => l.id === id)) ?? 0;
      syncAll(); touch(); buttons(); Edits.save();
    }
    window.addEventListener("pointerdown", e => {
      // o número que está sendo digitado vale para a camada de agora, não para a que este clique vai escolher
      if (document.activeElement !== e.target) endTyping(".num, .seed input");
      // o segundo clique num controle deslizante volta ao padrão: não fecha o passo que o primeiro abriu
      const twice = last && last.target === e.target && e.target.type === "range" && e.timeStamp - last.timeStamp < 500;
      if (!twice && timer) commit();
      last = e; hand = null; down = e.target.tagName !== "SELECT";   // a lista aberta pelo Windows engole o pointerup
    }, true);
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, () => { down = false; if (pos >= 0) later(); }, true);
    window.addEventListener("keydown", e => {
      if (timer && !(e.target === hand && (e.target.tagName === "TEXTAREA" || /^(Arrow|Page|Home|End)/.test(e.key)))) commit();
      hand = e.target;
    }, true);
    // o mouse saiu da janela, talvez para fechar: grava já, sem esperar o meio segundo
    document.documentElement.addEventListener("pointerleave", () => { if (timer) commit(); });
    return { commit, later, reset() { steps = []; pos = -1; commit(); }, undo: () => go(-1), redo: () => go(1) };
  })();
  $("btnUndo").addEventListener("click", () => (build ? unpoint() : History.undo()));
  $("btnRedo").addEventListener("click", History.redo);
  function changed() { reveal(); touch(); History.later(); }
  // com "Original" ligado, a mudança não apareceria: a tela volta para o glitch. Só o contorno pode ser desenhado no original, onde a borda aparece inteira
  function reveal() { if (compare === "photo" && !drawing) setCompare(""); }
  function endTyping(which = "input[type=text], textarea") { const a = document.activeElement; if (a && a.matches(which)) a.blur(); }

  /* ---------- edição guardada de cada foto ----------
     Cada passo do histórico vai para o disco na hora, sem esperar a imagem dele: uma
     queda de energia leva no máximo a mudança que ainda não virou passo. A miniatura
     do resultado vai atrás, quando a tela alcança a edição. A foto em si nunca é
     alterada. O que o disco recusar espera aqui e é tentado de novo, mesmo que a
     pessoa troque de foto. */
  const Edits = (() => {
    let saved = "", step = null, due = false;       // o último passo da foto aberta e se falta a miniatura dele
    let queue = Promise.resolve(), drawing = queue, retry = 0, failed = false;
    const waiting = new Map();             // foto -> o passo mais novo dela que ainda não chegou ao disco
    const packs = new WeakMap();           // máscara -> ela comprimida, para não comprimir de novo a cada passo
    const state = () => JSON.stringify([layers, D, crop, Object.entries(masks).map(([id, m]) => [id, m.v])]);
    const base64 = blob => new Promise((yes, no) => { const f = new FileReader(); f.onload = () => yes(f.result.slice(f.result.indexOf(",") + 1)); f.onerror = no; f.readAsDataURL(blob); });
    const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));
    function pack(m) {
      if (!packs.has(m)) packs.set(m, through(m.data, new CompressionStream("deflate")).blob().then(base64));
      return packs.get(m);
    }
    const take = () => ({ key: photo.key, w: px.width, h: px.height, all: Object.entries(masks),
      doc: isBlank() ? null : { v: 1, layers: clone(layers), dev: { ...D }, crop, sel, masks: {} } });
    // o passo como ele vai para o disco; stale: a miniatura guardada ainda não é a dele
    async function text({ doc, all, w, h }, thumb) {
      if (!doc) return "";
      for (const [key, m] of all) if (doc.layers.some(l => l.id === Layers.ownerOf(key))) doc.masks[key] = { w, h, z: await pack(m) };
      return JSON.stringify(thumb ? doc : { ...doc, stale: true });
    }

    function save() {
      const id = state();
      if (!native || !photo || !photo.key || id === saved) return;
      saved = id; step = take(); due = !!step.doc; put(step);
      if (!flying && !dirty) finish();
    }
    // a tela alcançou a edição: falta a miniatura, que espera o fim de um corte. Termina quando tudo chegou ao disco
    function finish() {
      if (due && shown && !draft && state() === saved) {
        const s = step; due = false;
        drawing = work.ask({ do: "small", long: 400, ...part() }).then(base64).catch(err => { console.error(err); return ""; })
          .then(thumb => { if (s === step) { s.thumb = thumb; put(s); } });      // se já há outro passo, ele traz a sua
      }
      return drawing.then(() => queue);
    }
    function put(s) { waiting.set(s.key, s); write(); }
    function write() { queue = queue.then(flush).catch(err => console.error(err)); }
    async function flush() {
      clearTimeout(retry);
      let refused = 0;
      for (const [key, s] of waiting) {
        if (refused === 2) break;            // o problema não é de um arquivo só: não adianta insistir agora
        const { thumb } = s;
        try {
          const at = await native.SaveEdit(key, await text(s, thumb), thumb || "");
          if (waiting.get(key) === s && s.thumb === thumb) waiting.delete(key);      // senão, chegou coisa mais nova enquanto gravava
          if (!s.doc || thumb !== undefined) library.edited(key, at);
        } catch (err) { console.error(err); refused++; }
      }
      if (refused) {
        say("Não consegui guardar a edição. Vou continuar tentando; confira se o disco está cheio.", { bad: true });
        retry = setTimeout(write, 5000);
      } else if (failed) say("Pronto, a edição foi guardada.");
      failed = refused > 0;
    }

    // traz de volta o que text() escreveu; w e h são os da pré-visualização
    async function read(text, w, h) {
      const doc = JSON.parse(text), found = {};
      for (const [key, m] of Object.entries(doc.masks || {})) {
        const z = Uint8Array.from(atob(m.z), c => c.charCodeAt(0));
        const data = new Uint8ClampedArray(await through(z, new DecompressionStream("deflate")).arrayBuffer());
        if (data.length !== m.w * m.h) continue;
        found[key] = { v: ++maskV, data: m.w === w && m.h === h ? data : data.constructor.from({ length: w * h },
          (_, p) => data[(((((p / w) | 0) + 0.5) * m.h / h) | 0) * m.w + (((p % w) + 0.5) * m.w / w | 0)]) };
      }
      return { layers: doc.layers.map(l => renamed({ ...Layers.NEW, hold: !found[l.id], name: "Camada", auto: false, preset: "", ...l, fx: Layers.renewed({ ...clone(E.BASE), ...l.fx }) })),
        masks: found, D: { ...R.NEUTRAL, ...doc.dev }, crop: doc.crop, sel: doc.sel, stale: doc.stale };
    }
    // a edição da tela passou a ser de outra cópia: grava de novo, agora no lugar dela
    function again() { saved = ""; save(); }
    return { read, text, save, again, finish, waiting, opened(stale) { saved = state(); step = take(); due = !!stale; } };
  })();

  /* ---------- palco ---------- */
  let tab = "color", home = tab, pulling = false, pointer = null, wheeled = 0;      // home: a última aba de uma camada de glitch
  const stage = makeStage({
    box: $("stage"), main: { node: $("paneAfter"), canvas: view }, twin: { node: $("paneBefore"), canvas: before },
    tool: () => (!photo || !shown ? null : draft ? cropTool : painting() ? { wand: wandTool, brush: brushTool, shape: shapeTool }[tool] : hot && textSeen() ? textTool : drawing ? lineTool : pulling && tab === "color" && cur() ? pullTool : grip && gripsNow().length ? gripTool : null),
    hover(x, y, e) {
      pointer = x === null ? null : { x, y, shift: e.shiftKey }; if (!stroke) drawMarks();
      if (draft) cropTool.hover(x, y); else if (tab === "text") textTool.hover(x, y); else { if (tab === "color") curve.draw(); gripTool.hover(x, y); if (forming()) shapeTool.hover(x, y); }
      markHue();
    },
    clicked(x, y) { const l = !draft && compare !== "photo" && shown && textAt(x, y); if (l) { select(l.id); setTab("text"); textTool.hover(x, y); } },
    // Shift e a roda mudam o tamanho do pincel e da linha, ou a tolerância da varinha
    wheel(e) {
      if (!e.shiftKey || draft || !painting()) return false;
      wheeled += e.deltaY || e.deltaX; if (Math.abs(wheeled) >= 50) { biggerTool(wheeled < 0); wheeled = 0; }
      return true;
    },
    changed() { $("btnFit").textContent = stage.zoomed === 1 ? "Ajustar" : stage.zoomed.toFixed(1).replace(".", ",") + "×"; drawMarks(); }
  });
  // o ponto está na parte da foto que aparece, e o mouse, em cima dela
  function inPhoto(x, y) { const a = part(); return x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h; }
  const onPhoto = () => !!pointer && !!shown && inPhoto(pointer.x, pointer.y);
  // a cor que a camada escolhida recebe no ponto debaixo dele
  function pixel() {
    if (!input || !onPhoto()) return null;
    const o = (Math.floor(pointer.y) * shown.width + Math.floor(pointer.x)) * 4;
    return [input[o], input[o + 1], input[o + 2]];
  }
  $("btnFit").addEventListener("click", stage.reset);
  $("btnZoomIn").addEventListener("click", () => stage.zoom(1.5));
  $("btnZoomOut").addEventListener("click", () => stage.zoom(1 / 1.5));

  let compare = "";      // "photo": só o original; "side": ele ao lado do glitch
  function setCompare(how) {
    compare = how; paint();
    $("btnOriginal").setAttribute("aria-pressed", String(how === "photo")); $("btnSide").setAttribute("aria-pressed", String(how === "side"));
  }
  $("btnOriginal").addEventListener("click", () => setCompare(compare === "photo" ? "" : "photo"));
  $("btnSide").addEventListener("click", () => setCompare(compare === "side" ? "" : "side"));

  /* ---------- marcas por cima da foto ----------
     A moldura do corte, as listras da máscara e o círculo do pincel, a linha do
     contorno, a forma que está sendo feita ou o que dá para agarrar, em cada quadro. */
  const box = $("stage"), marks = $("marks"), g = marks.getContext("2d");
  let marked = false;
  function drawMarks() {
    const area = painting() && brush.maskShow && masks[where()], round = painting() && tool === "brush" && !!pointer && !box.classList.contains("hand"), form = forming() && !!(build || live());
    const what = !shown || body.classList.contains("loading") ? null : draft ? frameMark : trial && trial.img ? null : textSeen() && (pointer || textTool.was) ? textMark
      : area || round || form ? () => { if (area) stripes(area); if (round) ringMark(); if (form) shapeMark(); } : lineSeen() ? lineMark : gripsNow().length && (gripTool.from || onPhoto()) ? gripMark : null;
    if (!what && !marked) return;
    const d = window.devicePixelRatio || 1, w = Math.round(box.clientWidth * d), h = Math.round(box.clientHeight * d);
    if (marks.width !== w || marks.height !== h) { marks.width = w; marks.height = h; }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    if (what) what();
    marked = !!what;
  }
  // preto por fora e claro por dentro, para aparecer em cima de qualquer cor
  function outline(color, width = 1.5) {
    g.lineJoin = "round"; g.strokeStyle = "#000"; g.lineWidth = width + 2; g.stroke();
    g.strokeStyle = color; g.lineWidth = width; g.stroke();
  }
  /* A área protegida, com listras claras e escuras, que aparecem em cima de qualquer
     cor e deixam a foto à mostra entre elas. Desenhadas aqui, e não na imagem, elas
     seguem o pincel sem esperar o efeito. */
  const veil = { v: 0, shape: el("canvas"), tile: el("canvas") };
  function stripes(m) {
    const { width: w, height: h } = shown, d = window.devicePixelRatio || 1, n = Math.round(20 * d), { shape, tile } = veil;
    if (veil.v !== m.v || shape.width !== w || shape.height !== h) {
      const img = new ImageData(w, h), dots = new Uint32Array(img.data.buffer);
      for (let p = 0; p < dots.length; p++) dots[p] = (255 - m.data[p]) << 24;      // preto, tão opaco quanto o ponto é protegido
      shape.width = w; shape.height = h; shape.getContext("2d").putImageData(img, 0, 0); veil.v = m.v;
    }
    if (tile.width !== n) {
      tile.width = tile.height = n;
      const t = tile.getContext("2d"); t.lineWidth = n * 0.175;
      for (const [at, color] of [[0.125, "#fff"], [0.375, "#000"]]) {
        t.beginPath(); for (let k = at * n; k < 3 * n; k += n) { t.moveTo(k + n, -n); t.lineTo(k - 2 * n, 2 * n); }
        t.strokeStyle = color; t.stroke();
      }
    }
    const c = part(), s = stage.scale, from = stage.spots(c.x, c.y).pop(), to = stage.spots(c.x + c.w, c.y + c.h).pop();      // no lado a lado, só na editada
    const hatch = g.createPattern(tile, "repeat"); hatch.setTransform(new DOMMatrix([1 / d, 0, 0, 1 / d, from.x, from.y]));      // contadas do canto da foto, para andarem com ela
    g.save(); g.beginPath(); g.rect(from.left, 0, from.right - from.left, box.clientHeight); g.clip();
    g.beginPath(); g.rect(from.x, from.y, to.x - from.x, to.y - from.y); g.clip();
    g.drawImage(shape, from.x - c.x * s, from.y - c.y * s, w * s, h * s);
    g.globalCompositeOperation = "source-in"; g.globalAlpha = 0.7; g.fillStyle = hatch; g.fillRect(from.left, 0, from.right - from.left, box.clientHeight);
    g.restore();
  }
  function ringMark() {
    const r = Math.max(2, brush.size * stage.scale / 2);
    for (const s of stage.spots(pointer.x, pointer.y)) {
      g.save(); g.beginPath(); g.rect(s.left, 0, s.right - s.left, box.clientHeight); g.clip();
      g.beginPath(); g.arc(s.x, s.y, r, 0, 7);
      // um pincel miúdo sumiria na foto: quatro riscos em volta mostram onde ele está
      if (r < 6) for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { g.moveTo(s.x + dx * (r + 4), s.y + dy * (r + 4)); g.lineTo(s.x + dx * (r + 10), s.y + dy * (r + 10)); }
      outline(erase !== pointer.shift ? "#ff4fa0" : "#fff"); g.restore();
    }
  }

  /* ---------- curva ---------- */
  const NO_LUTS = E.lutsFor(E.BASE);
  let luts = NO_LUTS;
  const curve = makeCurve({
    get: () => ({ fx: cur() && cur().fx, of: sel, luts, hist, pixel: pullTool.hand ? pullTool.from : pixel(), input: input && shown && { data: input, w: shown.width, area: part() } }),
    changed() { editedFx(); },
    pointed: paint, picked: () => syncWays()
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
  // um pedaço ao acaso para o trecho marcado: quanto mais estreito, menos pontos
  function randomPiece([a, b]) {
    const n = Math.floor(Math.random() * (1 + Math.min(4, (b - a) * 12))), y = () => (Math.random() < 0.6 ? (Math.random() < 0.5 ? 0 : 1) : Math.random());
    return [[0, y()], ...Array.from({ length: n }, () => 0.1 + Math.random() * 0.8).sort((p, q) => p - q).map(t => [t, y()]), [1, y()]];
  }
  // os três botões valem para a curva inteira ou só para o trecho marcado na faixa
  function reshape(channels, whole, piece) {
    const { curves } = cur().fx, r = curve.range();
    for (const c of channels) curves[c] = r ? piece(Span.cut(curves[c], r, wayOf(c)), r) : whole(curves[c]);
    editedFx();
  }
  $("btnRandCurves").addEventListener("click", () => reshape(["r", "g", "b"], randomCurve, (pts, r) => Span.fill(pts, r, randomPiece(r))));
  $("btnFlip").addEventListener("click", () => reshape([curve.channel], pts => Span.flip(pts, [0, 1]), Span.flip));
  $("btnLine").addEventListener("click", () => reshape([curve.channel], () => [[0, 0], [1, 1]], (pts, r) => Span.fill(pts, r, Span.line(r))));

  /* ---------- painéis de ajuste ---------- */
  const SYNC = [], WHEN = [];               // funções que levam o estado para cada controle, e os que só aparecem às vezes
  // mark: o começo do id, para dois painéis poderem ter a mesma chave
  function place(host, list, get, set, mark = "", syncs = SYNC) {
    for (const c of list) { const k = control({ ...c, k: mark + c.k }, () => get()[c.k], v => set(c.k, v)); $(host).append(k.node); syncs.push(k.sync); if (c.when) WHEN.push([k.node, () => c.when(get())]); }
  }
  const fx = () => (cur() ? cur().fx : E.BASE);
  const showRows = () => { for (const [row, when] of WHEN) row.hidden = !when(); };
  const SPARE = { sortSkip: E.HUES, bitsSkip: "rgb" };      // onde se escolhe que cores ficam de fora, e a lista de cada um
  function setFx(k, v) {
    const f = cur().fx, was = { ...f };
    if (v === "edge" && f.smearFrom !== v) f.smearLoose ||= Controls.LOOSE;
    f[k] = k === "smearDir" ? E.turn(f, v) : k in SPARE ? E.spare(f[k], v, SPARE[k]) : v; f.smearLine = Layers.sought(was, f); editedFx();
  }
  /* Cada curva tem o seu traçado: a linha "Traçado" mostra e muda o do canal escolhido,
     e o desenho no botão de cada canal é o dele. */
  const wayOf = c => E.wayOf(fx(), c);
  function setWay(v, all) {
    const ways = Object.fromEntries(["r", "g", "b"].map(c => [c, all || c === curve.channel ? v : wayOf(c)]));
    setFx("interp", Object.values(ways).every(w => w === v) ? v : ways); syncWays();
  }
  place("curveControls", Controls.CURVE, () => ({ ...fx(), interp: wayOf(curve.channel) }), (k, v) => (k === "interp" ? setWay(v) : setFx(k, v)));
  const btnWays = button("", "Nas três", () => setWay(wayOf(curve.channel), true));
  btnWays.id = "btnWays"; btnWays.title = "Usar este traçado nas três curvas"; $("interp").before(btnWays);
  function syncWays() {
    const now = wayOf(curve.channel), tabs = [...$("channels").children], names = Object.fromEntries(Controls.CURVE.find(c => c.k === "interp").options);
    for (const b of tabs) { const w = wayOf(b.dataset.ch); b.querySelector("use").setAttribute("href", "#i-" + w); b.title = "Traçado: " + names[w]; }
    press($("interp").children, b => b.dataset.v === now); $("interp").dataset.ch = curve.channel;
    btnWays.hidden = tabs.every(b => wayOf(b.dataset.ch) === now);
  }
  SYNC.push(syncWays);
  place("colorControls", Controls.COLOR, fx, setFx);
  const developed = () => { touch(); History.later(); };       // aparece também no original, então não sai dele
  place("developControls", Controls.DEVELOP, () => D, (k, v) => { D[k] = v; developed(); });
  place("layerControls", Controls.LAYER, () => cur() || Layers.NEW, (k, v) => { cur()[k] = v; changed(); });
  $("btnDevReset").addEventListener("click", () => { D = clone(R.NEUTRAL); syncControls(); developed(); });

  for (const e of Controls.EFFECTS) {
    const box = el("section", "effect"), inside = el("div", "inside");
    const head = control({ k: e.toggle, t: "toggle", label: e.title }, () => fx()[e.toggle], v => { setFx(e.toggle, v); syncControls(); });
    head.node.title = "Shift e segurar o clique: testar só este efeito na foto original"; head.node.dataset.fx = e.toggle;
    inside.id = e.toggle + "-controls"; box.append(head.node, inside); $("effects").append(box);
    inside.append(moveRow(e)); place(inside.id, e.controls, fx, setFx);
    if (e.seed) { const row = seedRow(e.seed, () => E.seedOf(fx(), e.seed), v => setFx(e.seed, v), "Só este efeito muda"); inside.append(row); if (e.rolls) WHEN.push([row, () => e.rolls(fx())]); }
    SYNC.push(() => { head.sync(); box.classList.toggle("on", fx()[e.toggle]); });
  }
  // só este efeito, com os ajustes que ele tem nesta camada, e as cores da foto
  tryOn($("effects"), at => {
    const e = Controls.EFFECTS.find(one => one.toggle === at.closest("[data-fx]")?.dataset.fx);
    return e && cur() && [e.title, () => {
      const f = fx(), own = Object.fromEntries([...e.controls.map(c => c.k), "seed", "smearLine", ...(e.seed ? [e.seed] : [])].map(k => [k, f[k]]));
      return [{ ...Layers.NEW, fx: clone({ ...cleanFx(), ...own, [e.toggle]: true }) }];
    }];
  });
  // o que passa um efeito para uma camada só dele, onde a máscara vale só para ele
  function moveRow(e) {
    const b = button("wide", "Passar para outra camada", () => moveOut(e));
    b.id = e.toggle + "-move"; b.prepend(icon("layers"));
    b.title = "Uma camada nova, só com este efeito e os ajustes dele. A máscara dela vale só para ele.";
    SYNC.push(() => { b.disabled = alone(e); b.lastChild.textContent = b.disabled ? "Já está sozinho nesta camada" : "Passar para outra camada"; });
    return b;
  }
  // um sorteio: o mesmo número faz sempre o mesmo desenho
  function seedRow(k, get, set, hint) {
    const row = el("div", "row seed"), lab = el("label", "", "Sorteio"), inp = el("input"), roll = button("", "Sortear", () => put(random()));
    const sync = () => { inp.value = get(); }, put = v => { set(Math.max(0, Math.min(999999, Math.floor(v) || 0))); sync(); };
    inp.type = "text"; inp.id = lab.htmlFor = k; inp.inputMode = "numeric"; inp.maxLength = 6; inp.autocomplete = "off"; inp.title = "O mesmo número faz sempre o mesmo desenho";
    roll.id = k + "-roll"; roll.title = hint; roll.prepend(icon("dice"));
    inp.addEventListener("change", () => put(+inp.value.replace(/\D/g, "")));
    inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
    row.append(lab, inp, roll); SYNC.push(sync);
    return row;
  }
  const rolls = () => Controls.EFFECTS.some(e => e.seed && fx()[e.toggle] && (!e.rolls || e.rolls(fx()))) || fx().noise > 0;
  $("btnSeeds").addEventListener("click", () => {
    const f = cur().fx;
    // os desligados guardam o número que tinham
    for (const e of Controls.EFFECTS) if (e.seed) f[e.seed] = f[e.toggle] ? random() : E.seedOf(f, e.seed);
    f.seed = random(); syncControls(); editedFx();
  });

  /* ---------- cores que o pixel sorting e o erro de bits afetam ----------
     Uma cor apagada fica inteira. Dois cliques deixam só ela acesa, e outros dois
     acendem todas de novo. */
  for (const [k, list] of Object.entries(SPARE)) $(k).addEventListener("dblclick", e => {
    const c = e.target.closest("button")?.dataset.v, rest = list.replace(c, "");
    if (c) { cur().fx[k] = fx()[k] === rest ? "" : rest; syncControls(); editedFx(); }
  });
  // a cor da foto debaixo do mouse, como as curvas a deixam: a mais comum em 7 × 7 pontos
  function hueAt(x, y) {
    const { width: w, height: h } = shown, around = [-3, -2, -1, 0, 1, 2, 3], count = new Array(E.HUES.length).fill(0);
    const at = around.flatMap(j => around.flatMap(i => { const o = (Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))) * 4; return [input[o], input[o + 1], input[o + 2], 255]; }));
    const out = E.colorsOf(Uint8ClampedArray.from(at), fx(), luts.u);
    for (let o = 0; o < out.length; o += 4) count[E.hueOf(out[o], out[o + 1], out[o + 2])]++;
    return E.HUES[count.indexOf(Math.max(...count))];
  }
  function markHue() {
    const hue = tab === "fx" && cur() && fx().sortOn && input && onPhoto() ? hueAt(Math.floor(pointer.x), Math.floor(pointer.y)) : "";
    for (const b of $("sortSkip").children) b.classList.toggle("under", b.dataset.v === hue);
  }

  /* ---------- contorno do arrasto ----------
     Com "Começa em: Contorno", os riscos nascem na borda do que está na foto, e cada
     direção ligada tem o seu contorno. O app acha essas bordas sozinho (contour.js) e a
     pessoa conserta o que ele errar, desenhando por cima da foto. */
  $("smearFrom").closest(".row").after($("edgeTools"));
  let drawing = "", peek = false, flash = 0;      // drawing: de que direção é o contorno que está sendo desenhado
  const dirs = () => E.dirsOf(fx()).map(([dir]) => dir), toWhere = dir => Controls.DIRS.find(d => d[0] === dir)[1].toLowerCase();
  const edged = () => !!cur() && fx().smearOn && fx().smearFrom === "edge";
  const own = dir => (fx().smearLine || {})[dir];
  const lineOf = dir => (Array.isArray(own(dir)) ? own(dir) : (line && line[dir]) || null);      // o desenhado ou o que o app achou
  // por onde os riscos dela começam agora, em n pontos: sem contorno, eles partem da reta
  function startOf(dir, n) {
    const at = lineOf(dir), k = fx().smearStart / 100;
    return Array.from({ length: n }, (_, i) => (at ? at[Math.floor((i + 0.5) / n * at.length)] : dir === "up" || dir === "left" ? 1 - k : k));
  }
  const lineSeen = () => tab === "fx" && edged() && (!!drawing || ((peek || flash) && dirs().some(lineOf)));
  const pens = Controls.DIRS.map(([dir, , picture]) => {
    const b = button("", "", () => setDrawing(drawing === dir ? "" : dir));
    b.dataset.draw = dir; b.append(icon("pen"), el("span"), icon(picture)); $("btnFind").before(b);
    return b;
  });
  function setDrawing(dir) { drawing = dir; press(pens, b => b.dataset.draw === dir); box.classList.toggle("drawing", !!dir); stage.cursor(); drawMarks(); }
  function syncEdge() {
    const on = edged(), now = dirs(), many = now.length > 1;
    $("edgeTools").hidden = !on; $("btnFind").disabled = now.every(dir => own(dir) === "auto");
    for (const b of pens) {
      const dir = b.dataset.draw;
      b.hidden = !now.includes(dir); b.children[1].textContent = many ? "Desenhar" : "Desenhar na foto"; b.children[2].toggleAttribute("hidden", !many);
      b.title = `Desenhe por cima da foto por onde os riscos ${many ? toWhere(dir) + " " : ""}devem começar. A linha gruda na borda mais próxima.`;
      b.setAttribute("aria-label", many ? "Desenhar o contorno dos riscos " + toWhere(dir) : "Desenhar na foto");
    }
    /* A direção em que não há contorno parte da reta. No contorno, quem espalha o início é
       a imprecisão, e o outro controle só escolhe a cor. Enquanto a imagem de uma direção
       recém-ligada não chega, o painel conta com o contorno dela. */
    const lost = now.filter(dir => !lineOf(dir) && line && dir in line).length, flat = !on || lost > 0, found = on && lost < now.length;
    const row = k => $(k).closest(".row"), name = row("smearJitter").querySelector("label"), called = found ? "Variação de cor" : "Início irregular";
    row("smearStart").hidden = !flat; row("smearLoose").hidden = !found;
    if (name.textContent !== called) {
      name.textContent = called; $("smearJitter-num").setAttribute("aria-label", called + ", valor");
      row("smearJitter").title = found ? "De onde cada risco tira a cor: da beira do contorno ou de mais longe" : "";
    }
    if (drawing && !(on && tab === "fx" && now.includes(drawing))) setDrawing("");
  }
  function setLines(lines) { cur().fx.smearLine = lines; editedFx(); syncEdge(); drawMarks(); }
  const setLine = (dir, at) => setLines({ ...fx().smearLine, [dir]: Array.from(at, v => +v.toFixed(4)) });
  // mostra por um instante o que o app achou
  async function showEdge() {
    await idle();
    if (!edged()) return;
    clearTimeout(flash); flash = setTimeout(() => { flash = 0; drawMarks(); }, 2500); drawMarks();
    const now = dirs(), lost = now.filter(dir => !lineOf(dir));
    say(!lost.length ? (now.length > 1 ? "Contornos achados." : "Contorno achado.") + " Se algum pedaço ficou errado, desenhe por cima da foto."
      : now.length > 1 ? `Não achei um contorno para os riscos ${lost.map(toWhere).join(" nem ")}. Desenhe na foto por onde eles devem começar.`
      : "Não achei um contorno nesta foto. Desenhe nela por onde os riscos devem começar.");
  }
  $("smearFrom").addEventListener("click", () => { syncControls(); if (edged()) showEdge(); });
  $("smearDir").addEventListener("click", () => { syncEdge(); if (edged()) showEdge(); });
  $("btnFind").addEventListener("click", () => { setLines(Object.fromEntries(dirs().map(dir => [dir, "auto"]))); showEdge(); });
  for (const [ev, on] of [["pointerenter", true], ["pointerleave", false]]) $("edgeTools").addEventListener(ev, () => { peek = on; drawMarks(); });
  const lineTool = {
    stroke: null, dir: "",
    down(x, y) {
      const { width: w, height: h } = shown;
      this.dir = drawing; this.stroke = Contour.stroke(startOf(drawing, E.upright(drawing) ? w : h), w, h, drawing);
      this.move(x, y);
    },
    move(x, y) { this.stroke.to(x, y); setLine(this.dir, this.stroke.line); },
    up() { setLine(this.dir, this.stroke.snap(px.data, 10 / stage.scale)); this.stroke = null; }
  };
  function lineMark() {
    const { width: w, height: h } = shown, s = stage.scale, c = part(), ends = stage.spots(c.x + c.w, c.y + c.h);
    // a que está sendo desenhada vai por último, por cima das outras
    const lines = dirs().filter(dir => dir === drawing || lineOf(dir)).sort((a, b) => (a === drawing) - (b === drawing)).map(dir => [dir, lineOf(dir) || startOf(dir, 1)]);
    stage.spots(c.x, c.y).forEach((p, k) => {
      const x0 = p.x - c.x * s, y0 = p.y - c.y * s;       // onde a foto inteira começaria
      g.save(); g.beginPath(); g.rect(Math.max(p.left, p.x), p.y, Math.min(p.right, ends[k].x) - Math.max(p.left, p.x), ends[k].y - p.y); g.clip();
      for (const [dir, at] of lines) {
        g.globalAlpha = drawing && dir !== drawing ? 0.4 : 1; g.beginPath();
        trace(at, dir, x0, y0, w * s, h * s); outline("#ffe14d", 2);
      }
      g.restore();
    });
  }

  /* ---------- o que dá para agarrar na foto ----------
     Na aba Efeitos, a faixa da fita VHS, as linhas em que os riscos do arrasto começam, a
     onda, a ponta do eco e o centro da lente são arrastados na própria foto (grips.js). Com o
     mouse na foto, as linhas mostram só as pontas; com ele em cima de uma, ela aparece inteira. */
  let grip = null;                          // a peça que está debaixo do mouse ou na mão
  function gripsNow() {
    if (!(tab === "fx" && cur()?.on && shown && !draft && !drawing && compare !== "photo")) return [];
    const { width: w, height: h } = shown, a = part();
    return Grips.all(fx(), lineOf, w, h, [a.x / w, a.y / h, (a.x + a.w) / w, (a.y + a.h) / h]);
  }
  const isGrip = p => !!grip && p.k === grip.k && p.dir === grip.dir;
  const gripTool = {
    from: null, moving: false,
    hover(x, y) {
      if (this.from) return;
      const was = grip;
      grip = onPhoto() ? Grips.near(gripsNow(), x, y, shown.width, shown.height, 7 / stage.scale) : null;
      box.dataset.grip = !grip ? (tab !== "mask" && !drawing && !pulling && x !== null && compare !== "photo" && textAt(x, y) ? "pick" : "") : grip.k === "band" || grip.k === "wave" || grip.spot ? "move" : grip.dir && !E.upright(grip.dir) ? "ew" : "ns";
      if (was !== grip) { stage.cursor(); drawMarks(); }
    },
    down(x, y) { this.hover(x, y); this.from = grip && [x, y]; this.moving = false; },      // um Ctrl+Z pode ter mexido na peça com o mouse parado
    move(x, y) {
      if (!this.from) return;
      const dx = x - this.from[0], dy = y - this.from[1], a = part(), h = shown.height;
      if (!this.moving && Math.hypot(dx, dy) * stage.scale < 3) return;      // um clique que tremeu não muda nada
      this.moving = true;
      const { line: at, ...more } = Grips.drag(grip, dx / shown.width, dy / h, [a.y / h, (a.y + a.h) / h]);
      if (at) return setLine(grip.dir, at);
      Object.assign(cur().fx, more); syncControls(); editedFx();
    },
    up() { this.from = null; drawMarks(); }
  };
  function gripMark() {
    const { width: w, height: h } = shown, s = stage.scale, c = part(), ends = stage.spots(c.x + c.w, c.y + c.h), TIP = 16;
    stage.spots(c.x, c.y).forEach((p, k) => {
      const x0 = p.x - c.x * s, y0 = p.y - c.y * s, x1 = Math.max(p.left, p.x), x2 = Math.min(p.right, ends[k].x), y1 = p.y, y2 = ends[k].y;
      for (const one of gripsNow().filter(q => q.k !== "top" && q.k !== "bottom")) {
        if (one.spot) { spotMark(one, isGrip(one), x0, y0, w * s, h * s); continue; }
        const whole = isGrip(one) || (one.of && !!grip && !!grip.of), lying = !one.dir || E.upright(one.dir);
        g.save(); g.beginPath();
        if (whole) g.rect(x1, y1, x2 - x1, y2 - y1); else if (lying) { g.rect(x1, y1, TIP, y2 - y1); g.rect(x2 - TIP, y1, TIP, y2 - y1); } else { g.rect(x1, y1, x2 - x1, TIP); g.rect(x1, y2 - TIP, x2 - x1, TIP); }
        g.clip(); g.beginPath();
        if (one.of) g.rect(x1 + 1, y0 + one.at[0] * h * s, x2 - x1 - 2, (one.at[1] - one.at[0]) * h * s);
        else trace(one.at, one.dir, x0, y0, w * s, h * s);
        outline("#ffe14d", whole ? 2 : 1.5); g.restore();
      }
    });
  }
  // um anel no ponto que se agarra; no eco, com o caminho das cópias até ele
  function spotMark({ spot, path }, whole, x0, y0, w, h) {
    const at = ([x, y]) => [x0 + x * w, y0 + y * h], [x, y] = at(spot);
    if (path) { g.beginPath(); for (const p of [[0.5, 0.5], ...path]) g.lineTo(...at(p)); outline("#ffe14d", whole ? 1.5 : 1); }
    g.beginPath(); g.arc(x, y, whole ? 9 : 7, 0, 7); g.fillStyle = "#0008"; g.fill(); outline("#ffe14d", whole ? 2.5 : 1.5);
    g.beginPath(); g.arc(x, y, 1, 0, 7); outline("#ffe14d", 1);
  }
  // uma linha de posições sobre a foto inteira, que começa em (x0, y0) e tem w × h na tela
  function trace(at, dir, x0, y0, w, h) {
    const pts = at.length === 1 ? [[0, at[0]], [1, at[0]]] : Array.from(at, (v, i) => [(i + 0.5) / at.length, v]);
    for (const [u, v] of pts) if (E.upright(dir)) g.lineTo(x0 + u * w, y0 + v * h); else g.lineTo(x0 + v * w, y0 + u * h);
  }

  function syncControls() {
    const l = cur();
    luts = l ? E.lutsFor(l.fx) : NO_LUTS;
    for (const f of SYNC) f();
    showRows(); syncEdge(); $("btnSeeds").disabled = !rolls();
    const n = Controls.EFFECTS.filter(e => fx()[e.toggle]).length;
    $("fxCount").textContent = n || ""; $("maskDot").textContent = keysOf(sel).length ? "●" : "";
    $("btnDuplicate").disabled = $("btnDelete").disabled = !l;
    $("layerControls").hidden = !l; syncForm();
    $("over").closest(".row").hidden = wordy(); $("over").closest(".row").classList.toggle("off", !!l && layers.slice(0, layers.indexOf(l)).every(o => o.text));     // embaixo de todas, as duas opções dão no mesmo
    $("hold").closest(".row").classList.toggle("off", !fx().sortOn);
    // cada tipo de camada tem as suas abas; quem volta para uma de glitch volta para a aba em que estava
    const tabs = !l ? ["photo", "info"] : l.text ? ["text", "mask", "info"] : ["color", "fx", "mask", "info"];
    if (l && !tabs.includes(tab)) { tab = l.text ? "text" : home; hot = null; }
    if (tab === "color" || tab === "fx") home = tab;
    for (const b of $("tabs").children) b.hidden = !tabs.includes(b.dataset.tab);
    syncText();
    $("tab-photo").hidden = $("tab-info").hidden = !photo; $("develop").hidden = !(photo && photo.raw); $("noDevelop").hidden = !$("develop").hidden;
    $("noLayer").textContent = layers.length ? "Para mexer no glitch, escolha uma camada à esquerda." : "Esta foto está sem camadas. Escolha uma predefinição ou crie uma camada no +.";
    body.dataset.tab = draft ? "crop" : l || tab === "info" ? tab : "photo";
    press($("tabs").children, b => b.dataset.tab === body.dataset.tab);
    curve.draw();
  }
  // o glitch da camada escolhida mudou
  function editedFx() {
    const l = cur();
    luts = E.lutsFor(l.fx);
    if (l.preset) { l.preset = ""; markPresets(); }
    const strip = document.querySelector(`#layers [data-id="${l.id}"] .strip`);
    if (strip) palette(strip, l.fx);
    const n = Controls.EFFECTS.filter(e => l.fx[e.toggle]).length; $("fxCount").textContent = n || ""; $("btnSeeds").disabled = !rolls();
    showRows(); curve.draw(); changed();
  }
  function setTab(t) {
    if (!cur() && t !== "photo" && t !== "info") return;
    if (t === "text" && !wordy()) return;
    if (t === "mask" && tab !== t) cameFrom = tab;
    tab = t; if (t !== "color" && pulling) setPulling(false);
    setAim(""); paint();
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
      if (l.text) text.append(name, el("span", "hint", "Texto")); else { palette(strip, l.fx); text.append(name, strip); }
      row.append(eye, canvas("face", 48), text);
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
    sel = id; markLayer(); syncControls(); syncBrush(); syncShelf(); touch();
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
    const copy = { ...clone(l), id: nextId++, name: l.name.replace(/ \(cópia\)$/, "") + " (cópia)", auto: false, extra: false };
    masks = { ...masks, ...Object.fromEntries(keysOf(l.id).map(key => [key.replace(/^\d+/, copy.id), masks[key]])) };
    if (l.text) Object.assign(copy.text, { x: l.text.x + 24 / px.width, y: l.text.y + 24 / px.height, place: null });      // um pouco ao lado, para dar para ver que são dois
    insert(copy);
  }
  /* Passa um efeito, como ele está, para uma camada nova. Ela fica em cima da escolhida ou,
     se ele era o primeiro a agir ali, embaixo: assim a foto não muda. Só muda se havia
     efeitos antes e depois dele, porque agora ele vem por último. A área onde ele pegava
     vira a máscara da camada nova. */
  const ownKeys = e => [e.toggle, ...e.controls.map(c => c.k), ...(e.seed ? [e.seed] : []), ...(e.toggle === "smearOn" ? ["smearLine"] : [])];
  const EFFECT_KEYS = new Set(["seed", ...Controls.EFFECTS.flatMap(ownKeys)]);
  const colorOf = f => JSON.stringify(Object.keys(E.BASE).filter(k => !EFFECT_KEYS.has(k)).map(k => f[k])), plainColor = colorOf(cleanFx());
  const othersOn = e => Controls.EFFECTS.filter(o => o !== e && fx()[o.toggle]);
  const alone = e => !othersOn(e).length && colorOf(fx()) === plainColor;      // a camada já é só dele
  function moveOut(e) {
    const l = cur(), at = Controls.EFFECTS.indexOf(e), others = othersOn(e).map(o => Controls.EFFECTS.indexOf(o)), own = Layers.limitKey(l.id, e.toggle);
    const first = others.length > 0 && others.every(i => i > at) && l.over === "below" && colorOf(l.fx) === plainColor;
    const now = makeLayer({ ...cleanFx(), ...Object.fromEntries(ownKeys(e).map(k => [k, l.fx[k]])), seed: l.fx.seed }, { name: e.title, auto: false, on: l.on, opacity: l.opacity, hold: l.hold });
    if (e.seed) now.fx[e.seed] = E.seedOf(l.fx, e.seed);
    const { [own]: area, ...rest } = masks, whole = masks[l.id];
    const mask = area && whole ? { v: ++maskV, data: area.data.map((v, i) => v * whole.data[i] / 255) } : area || whole;
    masks = mask ? { ...rest, [now.id]: mask } : rest;
    l.fx[e.toggle] = false;
    layers.splice(layers.indexOf(l) + !first, 0, now); sel = now.id; syncAll(); changed();
    say(`“${e.title}” agora tem a sua camada. Na aba Máscara, você escolhe onde ela pega.`);
  }
  function deleteLayer() {
    const l = cur(); if (!l) return;
    const at = layers.indexOf(l), gone = keysOf(l.id);
    layers.splice(at, 1); masks = Object.fromEntries(Object.entries(masks).filter(([key]) => !gone.includes(key))); sel = layers.length ? layers[Math.max(0, at - 1)].id : 0;
    syncAll(); changed(); say(`“${l.name}” apagada. Ctrl+Z desfaz.`);
  }
  $("btnNew").addEventListener("click", newLayer);
  $("btnDuplicate").addEventListener("click", duplicate);
  $("btnDelete").addEventListener("click", deleteLayer);

  /* ---------- máscara ----------
     Diz onde o glitch da camada entra. Numa edição feita entre a 1.10.0 e a 1.11.2, um efeito
     pode ter uma área só dele: ela continua valendo, e "Vale para" aparece para mexer nela ou
     tirá-la, mas não dá para criar outra. A varinha escolhe um pedaço da foto num clique
     (wand.js), o pincel pinta, e as formas desenham linhas e figuras (shape.js). São ferramentas,
     não edição: os ajustes delas ficam fora do desfazer. */
  const brush = { kind: "line" }; for (const c of [...Controls.SHOW, ...Controls.WAND, ...Controls.BRUSH, ...Controls.SHAPE]) brush[c.k] = c.base;
  let tool = "brush", erase = false;        // erase: false protege a foto; true põe o glitch
  let aim = { id: 0, on: "" };              // o efeito escolhido em "Vale para", e de que camada
  let stroke = null, soon = 0, last = null; // last: o último clique da varinha, que se refaz quando um ajuste dela muda
  let cameFrom = "color";                   // a aba para onde o Esc volta
  const painting = () => tab === "mask" && !!cur();
  const limited = on => !!fx()[on] && !!masks[Layers.limitKey(sel, on)];      // o efeito tem uma área só dele
  const aimed = () => (aim.id === sel && limited(aim.on) ? aim.on : "");
  const where = () => (aimed() ? Layers.limitKey(sel, aim.on) : String(sel));      // a chave da máscara que está sendo feita
  const keysOf = id => Object.keys(masks).filter(key => Layers.ownerOf(key) === id);
  place("aimControls", Controls.AIM, () => ({ aim: aimed() }), (k, v) => setAim(v));
  place("wandControls", Controls.WAND, () => brush, (k, v) => { brush[k] = v; repick(); });
  place("brushControls", Controls.BRUSH, () => brush, (k, v) => { brush[k] = v; syncBrush(); });
  place("shapeControls", Controls.SHAPE, () => ({ ...brush, ...live() }), setShape);
  place("showControls", Controls.SHOW, () => brush, (k, v) => { brush[k] = v; syncBrush(); });
  place("maskControls", Controls.MASK, () => cur() || Layers.NEW, (k, v) => { cur()[k] = v; changed(); });

  function setMask(data, key = where()) {
    const { [key]: old, ...rest } = masks;
    masks = data ? { ...rest, [key]: { v: ++maskV, data } } : rest;
    if (!painting() || !brush.maskShow) reveal();      // as listras aparecem também em cima do original
    renderLayers(); syncControls(); syncBrush(); touch(); History.later();
  }
  function setErase(on) { erase = on; syncBrush(); }
  function setTool(t) { tool = t; syncBrush(); }
  function setAim(on) {
    aim = { id: sel, on };
    if (!masks[where()]) erase = false;
    syncControls(); syncBrush();
  }
  function syncBrush() {
    if (build && (!forming() || build.key !== where())) finish(false);      // a pessoa foi fazer outra coisa: os pontos que ela já pôs valem
    const on = aimed(), m = masks[where()], wand = tool === "wand", shaping = tool === "shape", kind = (live() || brush).kind, names = Object.fromEntries(Controls.AIM[0].options);
    press($("maskTool").children, b => b.dataset.tool === tool); press($("maskWay").children, b => (b.dataset.way === "reveal") === erase);
    $("wandControls").hidden = !wand; $("brushControls").hidden = tool !== "brush"; $("shapeKind").hidden = !shaping; $("shapeControls").hidden = !shaping || kind === "pour";
    press($("shapeKind").children, b => b.dataset.kind === kind); showRows();
    // na lista ficam só os efeitos que têm uma área só deles, e sem nenhum ela nem aparece
    const own = [...$("aim").children].filter(o => { o.hidden = !!o.value && !limited(o.value); return o.value && !o.hidden; });
    const text = wordy(), who = on ? `“${names[on]}”` : text ? "o texto" : "o glitch desta camada", free = text ? "na frente do texto" : on ? "livre de " + who : "livre desta camada";
    $("btnProtect").firstChild.textContent = text ? "Esconder o texto" : "Proteger"; $("btnReveal").firstChild.textContent = text ? "Mostrar" : "Pôr glitch"; $("btnMaskAll").textContent = text ? "Esconder tudo" : "Proteger tudo";
    $("aimControls").hidden = text || !own.length; $("maskControls").hidden = text || !!on;
    $("maskHint").textContent = (shaping ? shapeHint(kind, who, free, text) : wand && fresh() ? "Pegou coisa demais? Baixe a tolerância, que o clique se refaz. Faltou um pedaço? Clique nele também."
      : (erase ? `${wand ? "Clique no pedaço da foto" : "Pinte na foto"} onde ${who} deve ${text ? "aparecer" : "entrar"}.${m ? "" : " Ele sai do resto."}`
        : `${wand ? "Clique no pedaço da foto que" : "Pinte na foto o que"} deve ficar ${free}${text ? ", como uma árvore ou um prédio" : ""}.`) + (m && brush.maskShow ? ` O que está listrado já está ${text ? "na frente dele" : "protegido"}.` : ""))
      + (cur() && !cur().on ? " A camada está escondida: clique no olho dela para ver o resultado." : "");
    $("tol").closest(".row").classList.toggle("off", !brush.edges);
    $("btnMaskInvert").disabled = $("btnMaskClear").disabled = !m;
    box.classList.toggle("painting", painting() && tool === "brush"); box.classList.toggle("picking", painting() && tool !== "brush");
    stage.cursor(); drawMarks();
  }
  const brushTool = {
    key: "",
    down(x, y, e) {
      if (!brush.maskShow) reveal();
      this.key = where();
      stroke = M.stroke(masks[this.key] && masks[this.key].data, px.data, px.width, px.height,
        { value: erase !== e.shiftKey ? 255 : 0, size: brush.size, soft: brush.soft, tol: brush.edges ? brush.tol : null });
      this.move(x, y);
    },
    move(x, y) { stroke.to(x, y); masks = { ...masks, [this.key]: { v: ++maskV, data: stroke.mask } }; touch(); soon ||= requestAnimationFrame(() => { soon = 0; drawMarks(); }); },
    up() { stroke = null; renderLayers(); syncControls(); syncBrush(); History.later(); }
  };
  const wandTool = {
    down(x, y, e) {
      if (!inPhoto(x, y)) return;
      const m = masks[where()];
      last = { x, y, key: where(), from: m && m.data, value: erase !== e.shiftKey ? 255 : 0, data: null }; pick();
    },
    move() { /* é só o clique */ }
  };
  function pick() {
    const piece = Wand.pick(wandSees(), px.width, px.height, last.x, last.y, { tol: brush.wandTol, near: brush.wandNear });
    setMask(last.data = M.add(last.from, piece, last.value));
  }
  // a máscara ainda é a que o último clique deixou
  const fresh = () => !!last && last.key === where() && masks[last.key]?.data === last.data;
  let again = 0;
  function repick() { syncBrush(); if (fresh()) again ||= requestAnimationFrame(() => { again = 0; if (fresh()) pick(); }); }
  // as cores que ela compara: as da foto, ou as que as curvas da camada pintam, sem o ruído
  let tinted = null;
  function wandSees() {
    if (brush.wandLook === "photo" || !input) return px.data;
    const key = JSON.stringify(fx());
    if (!tinted || tinted.input !== input || tinted.key !== key) tinted = { input, key, data: E.colorsOf(input, fx(), luts.u) };
    return tinted.data;
  }

  /* As formas. A última que foi desenhada continua na mão: dá para puxar os cantos, mover,
     engrossar e preencher, e a máscara se refaz a partir do que havia antes dela. Ela é
     achada pela máscara que deixou, então o Ctrl+Z também a traz de volta, e um traço do
     pincel por cima a solta. `build` são os pontos ligados que ainda não terminaram. */
  const shapes = new WeakMap();             // máscara -> a forma que a deixou assim, com `from`, a máscara de antes, e `value`
  let build = null, redo = 0, due = null;
  const forming = () => painting() && tool === "shape" && !draft;
  const live = () => (forming() && !build && shapes.get(masks[where()]?.data)) || null;
  const newShape = (kind, pts, key = where()) => {
    const from = masks[key]?.data;
    if (from) shapes.delete(from);          // só a última fica na mão
    return { kind, pts, closed: false, from, value: erase ? 255 : 0, shapeSize: brush.shapeSize, shapeSoft: brush.shapeSoft, shapeFill: brush.shapeFill };
  };
  function shaped(s) { const data = M.add(s.from, Shape.draw(s, px.width, px.height), s.value); shapes.set(data, s); return data; }
  // durante um arrasto, no máximo uma vez por quadro
  function soonShape(s, then) { due = s; redo ||= requestAnimationFrame(() => { redo = 0; then(due); }); }
  function stopShape() { cancelAnimationFrame(redo); redo = 0; }
  function letGo() { const s = live(); if (s) shapes.delete(masks[where()].data); syncControls(); syncBrush(); }
  function setKind(k) { if (build) finish(false); letGo(); brush.kind = k; syncControls(); syncBrush(); }
  function setShape(k, v) {
    brush[k] = v;
    const key = where(), now = redo ? due : live();
    if (now) soonShape({ ...now, [k]: v }, s => { if (live() && where() === key) setMask(shaped(s)); });
    drawMarks();
  }
  function finish(closed) {
    const { key, pts } = build; build = null;
    if (pts.length > 1 && layers.some(l => l.id === Layers.ownerOf(key))) setMask(shaped({ ...newShape("poly", pts, key), closed }), key); else { syncBrush(); drawMarks(); }
  }
  function unpoint() { build.pts.pop(); if (!build.pts.length) build = null; syncBrush(); }
  // tira a forma que está na mão, ou o último ponto
  function dropShape() { if (build) unpoint(); else setMask(live().from || null); }
  function pour(x, y, value) {
    const m = masks[where()];
    if (!inPhoto(x, y)) return;
    if (!m) { say("O balde enche o que um contorno fecha. Desenhe um primeiro."); return; }
    const data = Shape.pour(m.data, px.width, px.height, x, y, value);
    if (data) setMask(data); else say(value ? "Este pedaço já tem glitch. Aperte X para proteger." : "Este pedaço já está protegido. Aperte X para pôr glitch.");
  }
  const shapeTool = {
    was: null, held: null, from: null, moved: false,      // was: a forma como estava quando o botão desceu
    hover(x, y) {
      if (this.was) return;
      const s = live(), on = !!s && x !== null && Shape.grab(s, x, y, 8 / stage.scale) !== null;
      box.dataset.grip = on ? "move" : "";
    },
    down(x, y, e) {
      if (!brush.maskShow) reveal();
      const s = live(), near = 8 / stage.scale, far = ([a, b]) => Math.hypot(a - x, b - y);
      this.from = [x, y]; this.moved = false; this.was = null;
      if ((s || brush).kind === "pour") { pour(x, y, erase !== e.shiftKey ? 255 : 0); return; }
      if (build) {
        const { pts } = build;
        if (pts.length > 2 && far(pts[0]) <= near) { finish(true); return; }
        if (far(pts.at(-1)) <= near / 2) { finish(false); return; }
        pts.push(e.shiftKey ? Shape.snap("line", pts.at(-1), [x, y]) : [x, y]); syncBrush(); return;
      }
      this.held = s && Shape.grab(s, x, y, near);
      if (s && this.held !== null) { this.was = s; return; }
      letGo();
      if (brush.kind === "poly") { build = { key: where(), pts: [[x, y]] }; syncBrush(); return; }
      this.held = null; this.was = newShape(brush.kind, [[x, y], [x, y]]);
    },
    move(x, y, e) {
      const [ax, ay] = this.from;
      if (!this.moved && Math.hypot(x - ax, y - ay) * stage.scale < 3) return;      // um clique que tremeu não é um arrasto
      if (build) { this.moved = true; const { pts } = build, before = pts.at(-2); pts[pts.length - 1] = e.shiftKey && before ? Shape.snap("line", before, [x, y]) : [x, y]; drawMarks(); return; }
      if (!this.was) return;
      this.moved = true; const { was, held } = this, key = where();
      soonShape(held === null ? { ...was, pts: [was.pts[0], e.shiftKey ? Shape.snap(was.kind, was.pts[0], [x, y]) : [x, y]] } : Shape.drag(was, held, x - ax, y - ay, e.shiftKey),
        s => { masks = { ...masks, [key]: { v: ++maskV, data: shaped(s) } }; touch(); drawMarks(); });
    },
    up() {
      stopShape(); const went = this.was && this.moved; this.was = null;
      if (went) setMask(shaped(due)); else drawMarks();
    }
  };
  function shapeHint(kind, who, free, text) {
    if (build) return build.pts.length < 2 ? "Clique onde fica o próximo ponto." : `${build.pts.length > 2 ? "Clique no primeiro ponto para fechar, ou" : "Continue clicando, ou"} aperte Enter para terminar assim. Backspace tira o último ponto.`;
    if (kind === "pour") return `Clique dentro de um contorno fechado para ${erase ? `${who} ${text ? "aparecer" : "entrar"} ali` : `deixar tudo ali ${free}`}.`;
    if (live()) return "Puxe os pontos para ajustar, ou o meio para mover. Enter solta a forma, e Delete apaga.";
    const what = { line: "Arraste na foto para fazer uma linha", rect: "Arraste na foto para fazer um retângulo", oval: "Arraste na foto para fazer uma elipse", poly: "Clique na foto para pôr cada ponto, e eles se ligam" }[kind];
    return `${what}. ${erase ? `Ali ${who} ${text ? "aparece" : "entra"}` : `O que ela cobrir fica ${free}`}. ${kind === "rect" ? "Shift faz um quadrado." : kind === "oval" ? "Shift faz um círculo." : "Shift deixa a linha reta."}`;
  }
  function shapeMark() {
    const s = stage.scale, c = part(), ends = stage.spots(c.x + c.w, c.y + c.h), one = live();
    const last = build && build.pts.at(-1), tip = build && pointer && !stage.busy ? (pointer.shift ? Shape.snap("line", last, [pointer.x, pointer.y]) : [pointer.x, pointer.y]) : null;
    const pts = one ? Shape.path(one) : tip ? [...build.pts, tip] : build.pts, ink = (one ? one.value : erase) ? "#ff4fa0" : "#fff";
    stage.spots(c.x, c.y).forEach((p, k) => {
      const at = ([x, y]) => [p.x + (x - c.x) * s, p.y + (y - c.y) * s];
      g.save(); g.beginPath(); g.rect(p.left, 0, p.right - p.left, box.clientHeight); g.clip();
      g.beginPath(); for (const q of pts) g.lineTo(...at(q)); if (one && Shape.shut(one)) g.closePath();
      // enquanto os pontos não terminam, a grossura do traço aparece por baixo
      if (build) { g.lineCap = g.lineJoin = "round"; g.globalAlpha = 0.35; g.strokeStyle = ink; g.lineWidth = Math.max(1, brush.shapeSize * s); g.stroke(); g.globalAlpha = 1; }
      outline(ink, 1.2);
      (one ? Shape.corners(one) : build.pts).forEach((q, i) => {
        const [x, y] = at(q), r = build && !i && build.pts.length > 2 ? 6 : 4;      // o primeiro ponto, maior, é o que fecha
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = "#000"; g.fill(); outline(ink, 1.5);
      });
      const m = one && Shape.middle(one);
      if (m && m.size * s > 32) { const [x, y] = at(m.at); g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y); g.moveTo(x, y - 6); g.lineTo(x, y + 6); outline(ink, 1.5); }
      g.restore();
    });
  }
  for (const b of $("shapeKind").children) b.addEventListener("click", () => setKind(b.dataset.kind));

  for (const b of $("maskTool").children) b.addEventListener("click", () => setTool(b.dataset.tool));
  for (const b of $("maskWay").children) b.addEventListener("click", () => setErase(b.dataset.way === "reveal"));
  $("btnMaskAll").addEventListener("click", () => { setMask(new Uint8ClampedArray(px.width * px.height)); setErase(true); });
  $("btnMaskInvert").addEventListener("click", () => setMask(M.invert(masks[where()].data)));
  $("btnMaskClear").addEventListener("click", () => { setMask(null); setErase(false); });

  /* ---------- predefinições ----------
     "b:" de fábrica, "u:" da pessoa e "last" para as camadas da foto anterior.
     Uma com `state` vale para a camada escolhida; uma com `layers` troca todas.
     Com um texto escolhido, a lista é a dos estilos de texto, que têm `text` e, se não for a
     normal, a mistura em `mode`: "s:" de fábrica (styles.js) e "v:" da pessoa. */
  let presets = [], unknown = [], lastLook = null, saveAll = false, asked = "";   // unknown: as que esta versão não entende, que ficam no arquivo como estão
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
  const usable = p => { try { return typeof p.name === "string" && (p.text ? typeof p.text.say === "string" && p.text.font in Lettering.FONTS : !!(p.state || p.layers) && stackOf(p).every(l => E.lutsFor(l.fx))); } catch (_) { return false; } };
  // as camadas de uma predefinição. `extra` é a dos enfeites, que as estéticas trazem à parte
  const stackOf = p => p.layers || [p.state, p.extra && { ...cleanFx(), seed: 0, ...p.extra }].filter(Boolean).map(fx => ({ ...Layers.NEW, fx: { ...clone(E.BASE), ...fx } }));
  function presetList() {
    const all = Object.entries(BUILTIN_PRESETS).map(([name, state]) => ({ key: "b:" + name, name, state, extra: PRESET_EXTRAS[name] })), at = all.findIndex(p => p.name === FIRST_AESTHETIC);
    const last = lastLook ? [{ key: "last", name: "Da foto anterior", layers: lastLook }] : [], mine = presets.filter(p => !p.text).map(p => ({ ...p, key: "u:" + p.name, user: true }));
    // `group` abre um grupo, com esse título em cima
    return [[last, ""], [mine, "Suas"], [all.slice(0, at), "Glitch"], [all.slice(at), "Estéticas"]].flatMap(([list, group]) => list.map((p, i) => (i ? p : { ...p, group })));
  }
  const styleList = () => Object.entries(TEXT_STYLES).map(([name, { mode, text }]) => ({ key: "s:" + name, name, mode, text: { ...text, say: phrasesOf(name)[0] } }))
    .concat(presets.filter(p => p.text).map(p => ({ ...p, key: "v:" + p.name, user: true })));
  let shelf = "glitch", rolled = { glitch: 0, text: 0 };       // a lista que está à mostra, e até onde cada uma foi rolada
  const shelfList = () => (shelf === "text" ? styleList() : presetList());
  // troca a lista quando a pessoa escolhe uma camada do outro tipo
  function syncShelf() {
    const now = wordy() ? "text" : "glitch";
    if (now === shelf) { markPresets(); return; }
    rolled[shelf] = $("presets").scrollTop; shelf = now; presetForm(false);
    const text = now === "text";
    $("presetsTitle").textContent = text ? "Estilos" : "Predefinições"; $("btnInvent").lastChild.textContent = text ? "Aleatório" : "Aleatória";
    $("btnInvent").title = text ? "Inventar um estilo para este texto, sem salvar (R)" : "Inventar um visual para esta foto, sem salvar (R)";
    $("presetName").placeholder = text ? "Nome do estilo" : "Nome da predefinição"; $("presetName").setAttribute("aria-label", $("presetName").placeholder);
    renderPresets(); $("presets").scrollTop = rolled[now];
  }
  function renderPresets() {
    $("presets").replaceChildren(...shelfList().flatMap(p => {
      const tile = el("div", "tile"), use = button("use", p.name, () => (p.text ? applyStyle(p) : applyPreset(p))), pic = el("canvas", "pic"), strips = el("span", "strips"), k = p.text ? 2 : 1;      // letras precisam de mais pontos
      pic.width = TW * k; pic.height = TH * k; use.textContent = "";
      if (!p.text) for (const l of stackOf(p).slice(0, p.layers ? undefined : 1).reverse()) { const s = el("canvas", "strip"); palette(s, l.fx); strips.append(s); }
      use.append(pic, strips, el("span", "name", p.name)); use.title = p.name + "\nShift e segurar o clique: testar na foto original" + (p.extra ? " (os enfeites vêm numa camada só deles)" : "") + (p.layers ? ` (${p.layers.length} camada${p.layers.length > 1 ? "s" : ""}, troca todas)` : "");
      tile.dataset.key = p.key; tile.append(use);
      if (p.user) {
        const del = button("del", "×", () => {
          if (del.dataset.armed) { deletePreset(p); return; }
          del.dataset.armed = "1"; del.textContent = "Apagar?";
          setTimeout(() => { delete del.dataset.armed; del.textContent = "×"; }, 2500);
        });
        del.setAttribute("aria-label", "Apagar " + p.name); tile.append(del);
      }
      return p.group ? [el("h3", "", p.group), tile] : [tile];
    }));
    markPresets(); tiles();
  }
  function markPresets() { const l = cur(), key = l && l.preset; for (const t of $("presets").querySelectorAll(".tile")) t.classList.toggle("on", t.dataset.key === key); }
  // as miniaturas das predefinições usam a foto aberta e são feitas quando sobra tempo
  let tiling = false;
  async function tiles() {
    if (tiling || !photo || flying || dirty) return;
    tiling = true;
    const version = () => `${photo.id} ${photo.raw ? JSON.stringify(D) : ""} `;
    for (const p of shelfList()) {
      const tile = $("presets").querySelector(`[data-key="${CSS.escape(p.key)}"]`), want = version() + JSON.stringify(p.text ? [p.text, p.mode] : stackOf(p));
      if (!tile || tile.dataset.done === want) continue;
      if (flying || dirty) break;             // a foto em si vem antes
      if (!drawn.has(want)) {
        const k = p.text ? 2 : 1, tw = TW * k, th = TH * k;
        const d = await work.ask(p.text ? { do: "look", text: p.text, mode: p.mode, tw, th } : { do: "tile", layers: stackOf(p), tw, th }).catch(err => { console.error(err); return new Uint8ClampedArray(tw * th * 4); });
        if (!want.startsWith(version())) break;   // a foto mudou no meio
        if (drawn.size > 200) drawn.clear();
        drawn.set(want, new ImageData(d, tw, th));
      }
      if (tile.isConnected) { tile.querySelector(".pic").getContext("2d").putImageData(drawn.get(want), 0, 0); tile.dataset.done = want; }
    }
    tiling = false;
    if (!flying && !dirty && [...$("presets").querySelectorAll(".tile")].some(t => !(t.dataset.done || "").startsWith(version()))) setTimeout(tiles, 0);
  }

  // a camada que uma predefinição muda. Com a dos enfeites escolhida, é a de baixo, a dona deles
  function presetHost() {
    const l = cur() || layers.findLast(o => !o.text);
    return l && l.extra ? layers.slice(0, layers.indexOf(l)).findLast(o => !o.text && !o.extra) || l : l;
  }
  // os ajustes de uma predefinição, com o que continua sendo desta foto e da camada que tinha `was`
  function presetFx(p, was) {
    const f = { ...clone(E.BASE), ...clone(p.state) };
    for (const [dir, at] of Object.entries(was.smearLine || {})) if (Array.isArray(at)) f.smearLine = { ...f.smearLine, [dir]: at };      // o contorno desenhado é da foto
    if (p.key.startsWith("b:")) for (const k of ["seed", ...SEEDS]) f[k] = was[k];      // as de fábrica mantêm os sorteios da camada
    return f;
  }
  const extraFx = (p, f) => ({ ...cleanFx(), ...p.extra, seed: f.seed });
  // as camadas de uma pilha guardada; um texto no tamanho automático se ajeita nesta foto
  async function settledStack(p) {
    await Lettering.load(textsOf(p.layers));
    return p.layers.map(l => (l.text ? { ...clone(l), text: TextBox.settle(l.text, px.width, px.height, part()) } : clone(l)));
  }
  // o texto escolhido com outro estilo; `under` é o que fica atrás dele
  async function styled(p, was, under) {
    await Lettering.load([was, p.text]);
    const T = TextBox.dress(was, p.text, px.width, px.height, part());
    return p.mode ? T : Lettering.suit(T, under(), px.width, px.height);
  }
  tryOn($("presets"), at => {
    const key = at.closest(".use")?.parentNode.dataset.key, p = key && shelfList().find(o => o.key === key);
    return p && [p.name, async () => {
      if (p.text) return [{ ...Layers.NEW, mode: p.mode || "normal", fx: clone(E.BASE), text: await styled(p, clone(cur().text), () => px.data) }];
      if (p.layers) return (await settledStack(p)).map(l => ({ ...Layers.NEW, ...l, fx: { ...clone(E.BASE), ...l.fx } }));
      const f = presetFx(p, presetHost()?.fx || cleanFx());
      return [f, p.extra && extraFx(p, f)].filter(Boolean).map(one => ({ ...Layers.NEW, fx: { ...clone(E.BASE), ...clone(one) } }));
    }];
  });

  function applyPreset(p) {
    if (!photo) return;
    curve.free();
    if (p.layers) { applyStack(p); return; }
    let l = presetHost();
    if (!l) layers.unshift(l = makeLayer(cleanFx()));      // embaixo dos textos, para eles continuarem inteiros
    l.fx = presetFx(p, l.fx);
    if (l.auto) l.name = p.name;
    l.preset = p.key; l.on = true; l.extra = false; sel = l.id;
    // saem os enfeites da predefinição anterior e entram os desta, logo em cima
    const at = layers.indexOf(l) + 1;
    let end = at; while (layers[end] && layers[end].extra) end++;
    for (const old of layers.splice(at, end - at)) masks = Object.fromEntries(Object.entries(masks).filter(([key]) => Layers.ownerOf(key) !== old.id));
    if (p.extra) layers.splice(at, 0, makeLayer(extraFx(p, l.fx), { name: "Enfeites", auto: false, preset: p.key, extra: true }));
    syncAll(); changed();
  }
  // uma pilha inteira no lugar da que está na foto; um texto que estava no tamanho automático se ajeita nesta
  async function applyStack(p) {
    const now = photo;
    const stack = await settledStack(p);
    if (photo !== now || draft || body.classList.contains("loading")) return;
    layers = stack.map(l => makeLayer(l.fx, renamed({ ...l, preset: p.key }))); masks = {};
    sel = layers.length ? layers[layers.length - 1].id : 0;
    say(`Camadas trocadas por “${p.name}”. Ctrl+Z desfaz.`);
    syncAll(); changed();
  }
  /* Um visual inventado para o pedaço da foto que aparece (ver random.js). Não entra na
     lista: quem gostar salva, e o Ctrl+Z volta ao anterior. */
  let explained = false;
  function invent() {
    if (!photo || !shown) return;
    if (wordy()) { const p = Random.text(); applyStyle({ key: "", ...p, text: { ...p.text, say: words().say } }); return; }
    const a = part(), s = Math.min(1, 160 / Math.max(a.w, a.h)), w = Math.max(1, Math.round(a.w * s)), h = Math.max(1, Math.round(a.h * s));
    applyPreset({ key: "", name: "Aleatória", state: Random.preset({ ...Layers.crop(cur() && input || px.data, px.width, px.height, w, h, a), w, h }) });
    if (!explained) say("Gostou? Clique em Salvar. O Ctrl+Z volta ao anterior.");
    explained = true;
  }
  $("btnInvent").addEventListener("click", invent);

  const single = () => cur() || (layers.length === 1 && !layers[0].text ? layers[0] : null);   // a camada de "Só esta camada"
  function presetForm(open) {
    $("presetForm").hidden = !open; asked = ""; syncForm();
    if (open) { $("presetName").value = ""; $("presetName").focus(); }
  }
  // o que salvar: todas as camadas, a não ser que a pessoa peça só uma. Com um texto escolhido, a lista é a dos estilos, e o normal é salvar o dele
  function syncForm() {
    const l = single(), choice = !!l && layers.length > 1;
    saveAll = !l || (choice && (asked ? asked === "all" : !l.text));
    $("presetWhat").hidden = !choice;
    for (const b of $("presetWhat").children) if (b.dataset.what === "one") b.textContent = l && l.text ? "Só o estilo" : "Só esta camada";
    press($("presetWhat").children, b => (b.dataset.what === "all") === saveAll);
  }
  for (const b of $("presetWhat").children) b.addEventListener("click", () => { asked = b.dataset.what; syncForm(); });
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
    const entry = saveAll ? { name, layers: layers.map(portable) } : single().text ? styleOf(name, single()) : { name, state: portable(single()).fx };
    const at = presets.findIndex(p => p.name === name && !p.text === !entry.text), next = presets.slice(), owners = saveAll ? layers.slice() : [single()];
    if (at >= 0) next[at] = entry; else next.push(entry);
    if (!await savePresets(next)) return;
    for (const l of owners) l.preset = (entry.text ? "v:" : "u:") + name;
    presetForm(false); renderPresets(); History.later();
    say(entry.text ? (at >= 0 ? "Estilo atualizado: " : "Estilo salvo: ") + name : (at >= 0 ? "Predefinição atualizada: " : "Predefinição salva: ") + name);
  });
  async function deletePreset({ name, text }) {
    if (await savePresets(presets.filter(p => p.name !== name || !p.text !== !text))) { renderPresets(); say((text ? "Estilo apagado: " : "Predefinição apagada: ") + name); }
  }
  async function savePresets(next) {
    try { await Store.save([...next, ...unknown]); presets = next; return true; }
    catch (err) { console.error(err); say("Não consegui gravar as predefinições. Confira se o disco está cheio.", { bad: true }); return false; }
  }

  function syncAll() {
    renderLayers(); syncControls(); syncBrush(); syncShelf(); syncCrop(); paint();
    const T = textsOf(layers);
    if (!T.every(Lettering.loaded)) Lettering.load(T).then(drawMarks);      // o quadro de um texto só aparece com a fonte dele
  }

  /* ---------- textos ----------
     Um texto é uma camada que só escreve por cima das de baixo (ver lettering.js). Embaixo
     das outras, o glitch delas pega nele também. O lugar, o giro e o tamanho se mexem na
     própria foto, na aba Texto (ver textbox.js). */
  const REACH = 11, ARM = 26, PAD = 8;       // em px da tela: até onde uma alça pega, a distância da que gira e a folga do quadro
  let hot = null, lastStyle = "", greeted = false;       // hot: { l, piece }, o texto debaixo do mouse e por onde ele seria pego
  const phrase = $("say");
  const frameOf = l => TextBox.of({ ...Lettering.BASE, ...l.text }, px.width, px.height, PAD / stage.scale);
  // o texto que está à vista neste ponto da foto
  const textAt = (x, y) => layers.findLast(l => { const q = l.text && l.on && l.opacity > 0 && frameOf(l); return !!q && TextBox.has(q, x, y); });
  const textSeen = () => tab === "text" && wordy() && !!shown && !draft && compare !== "photo";
  // o nome da camada enquanto a pessoa não dá outro
  const titleOf = T => (T.say.split("\n").find(row => row.trim()) || "Texto").trim().slice(0, 40);
  // as frases que combinam com um estilo; a data da câmera é a da foto
  function phrasesOf(name) {
    const { say, date } = TEXT_STYLES[name], [, y, m, d] = /^\d\d(\d\d):(\d\d):(\d\d)/.exec(photo?.info?.taken || "") || [];
    return date && y ? [`${y} ${m} ${d}`, ...say] : say;
  }

  /* O texto da camada escolhida mudou. mine: só mudou o que é da pessoa, como as palavras e o
     lugar, e o estilo continua o mesmo. */
  function setText(more, mine) {
    const l = cur(), T = { ...l.text, ...more }, ready = Lettering.loaded(T), w = px.width, h = px.height, now = ready ? TextBox.settle(T, w, h, part()) : T;
    l.text = ready && "say" in more && !T.place ? TextBox.keep(l.text, now, w, h) : now;
    if (!mine && l.preset) { l.preset = ""; markPresets(); }
    if (l.auto) { l.name = titleOf(T); const n = list.querySelector(`[data-id="${l.id}"] .name`); if (n) n.textContent = l.name; }
    syncText(); showRows(); changed();
    if (!ready) Lettering.load([T]).then(() => { if (cur() === l) setText({}, true); });      // só com a fonte dá para medir
  }
  // o que muda num controle; o tamanho, a quebra e o giro que a pessoa escolhe deixam de ser automáticos
  function setPart(k, v) {
    const own = { size: { want: 0 }, wrap: { want: 0 }, spin: { place: null }, align: {} }[k];
    setText({ [k]: v, ...own, ...(k === "back" && { title: TEXT_STYLES.Erro.text.title }) }, !!own);
  }
  const textSyncs = [];
  // embaixo de alguma camada de glitch, ele também se estraga
  const hurt = control({ k: "t-hurt", t: "toggle", label: "O glitch pega no texto", title: "O texto vai para baixo das outras camadas, e o glitch delas estraga ele junto com a foto. Dá no mesmo arrastar a camada na lista." },
    () => wordy() && layers.slice(layers.indexOf(cur())).some(l => !l.text),
    on => moveLayer(cur(), on ? layers.filter(l => l !== cur()).findIndex(l => !l.text) : layers.length - 1));
  $("textControls").append(hurt.node);
  for (const [i, { title, open, busy, seed, controls }] of Controls.TEXT.entries()) {
    const box = el("section", "effect"), inside = el("div", "inside"), dot = el("i", "", "●"), head = button("fold", "", () => { const on = box.classList.toggle("on"); head.setAttribute("aria-expanded", String(on)); });
    head.append(icon("fold"), el("span", "", title), dot); head.setAttribute("aria-expanded", String(!!open)); box.classList.toggle("on", !!open);
    inside.id = "text-" + i; box.append(head, inside); $("textControls").append(box);
    place(inside.id, controls, words, setPart, "t-", textSyncs);
    if (seed) { const row = seedRow("t-seed", () => words().seed, v => setText({ seed: v }), "As letras se estragam de outro jeito"); inside.append(row); }
    textSyncs.push(() => { dot.hidden = !busy || !busy(words()); });
  }
  function syncText() {
    if (!wordy()) return;
    const { say: now } = words();
    if (phrase.value !== now) phrase.value = phrase.was = now;
    hurt.sync(); hurt.node.hidden = layers.every(l => l.text);
    for (const f of textSyncs) f();
  }

  // um texto novo, por cima de tudo, com o último estilo usado e a frase dele pronta para ser trocada
  async function newText() {
    if (!photo || !shown || body.classList.contains("loading")) return;
    closeCrop(true); body.classList.remove("bare");
    const now = photo, all = styleList(), p = all.find(s => s.key === lastStyle) || all[0];
    await Lettering.load([p.text]);
    if (photo !== now || draft || body.classList.contains("loading")) return;
    const T = TextBox.dress(null, p.text, px.width, px.height, part());
    const l = makeLayer(cleanFx(), { preset: p.key, mode: p.mode || "normal", text: p.mode ? T : Lettering.suit(T, shown.data, px.width, px.height) });
    l.name = titleOf(T); layers.push(l); sel = l.id; tab = "text"; syncAll(); changed(); phrase.focus(); phrase.select();
    if (!greeted) say("Escreva o que quiser. Na foto, arraste o texto ou puxe um canto dele.");
    greeted = true;
  }
  async function applyStyle(p) {
    const l = cur(), was = l.text, T = await styled(p, was, () => input || shown.data);
    if (cur() !== l || l.text !== was) return;
    l.text = T; l.mode = p.mode || "normal"; l.preset = p.key; l.on = true;
    if (l.auto) l.name = titleOf(l.text);
    if (p.key) lastStyle = p.key; else if (!explained) { say("Gostou? Clique em Salvar. O Ctrl+Z volta ao anterior."); explained = true; }
    syncAll(); changed();
  }
  // o estilo de um texto, para guardar: o lugar e o tamanho contam a partir da foto que aparece
  function styleOf(name, { text: T, mode }) {
    const a = part(), { typed, want, x, y, ...look } = T;
    return { name, ...(mode !== "normal" && { mode }), text: { ...look, place: TextBox.placeOf(T, px.width, px.height, a), size: want || +(T.size * PREVIEW_LONG / Math.max(a.w, a.h)).toFixed(1) } };
  }
  function editWords() { setTab("text"); phrase.focus(); phrase.setSelectionRange(phrase.value.length, phrase.value.length); }

  phrase.addEventListener("focus", () => { phrase.was = phrase.value; });
  phrase.addEventListener("input", () => setText({ say: phrase.value, typed: true }, true));
  phrase.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); phrase.blur(); } });
  $("btnText").addEventListener("click", newText);
  $("btnPhrase").addEventListener("click", () => {
    const T = words(), name = cur().preset.slice(2), own = T.back === "window" ? phrasesOf("Erro") : T.font === "digits" ? phrasesOf("Câmera") : cur().preset.startsWith("s:") ? phrasesOf(name) : [];
    const free = T.back !== "window" && T.font !== "digits", all = (own.length > 1 && (!free || Math.random() < 0.6) ? own : TEXT_PHRASES).filter(s => s !== T.say);
    setText({ say: all[Math.floor(Math.random() * all.length)], typed: true }, true);
  });
  $("btnMiddle").addEventListener("click", () => setText({ place: [0.5, 0.5], spin: 0 }, true));
  box.addEventListener("dblclick", () => { if (textSeen() && hot && hot.piece.k === "move") editWords(); });

  const textTool = {
    was: null, from: null, piece: null, moving: false, mids: [],        // was: o texto no começo do arrasto
    // uma alça ou o meio do texto escolhido; fora dele, outro texto que esteja à vista
    at(x, y) {
      const l = cur(), q = l.on && frameOf(l), piece = q && TextBox.grab(q, x, y, REACH / stage.scale, ARM / stage.scale), other = piece ? null : textAt(x, y);
      return piece ? { l, piece } : other ? { l: other, piece: { k: "move" } } : null;
    },
    hover(x, y) {
      if (this.was) return;
      const had = hot;
      hot = x !== null && textSeen() ? this.at(x, y) : null;
      box.dataset.grip = hot ? TextBox.cursor(frameOf(hot.l), hot.piece) : "";
      if (!had !== !hot || (had && had.l !== hot.l)) { stage.cursor(); drawMarks(); }
    },
    down(x, y) {
      this.hover(x, y);
      if (!hot) return;
      select(hot.l.id); this.was = words(); this.from = [x, y]; this.piece = hot.piece; this.moving = false;
    },
    move(x, y) {
      if (!this.was || (!this.moving && Math.hypot(x - this.from[0], y - this.from[1]) * stage.scale < 3)) return;      // um clique que tremeu não muda nada
      const { k } = this.piece, { set, mids = [] } = TextBox.drag(this.was, this.piece, this.from, [x, y], px.width, px.height, part(), 7 / stage.scale);
      this.moving = true; this.mids = mids;
      setText({ ...set, place: null, ...((k === "size" || k === "wrap") && { want: 0 }) }, true); drawMarks();
    },
    up() { this.was = null; this.mids = []; drawMarks(); }
  };
  // o quadro do texto escolhido, com as alças, e o do que está debaixo do mouse; no lado a lado, só na editada
  function textMark() {
    const a = part(), s = stage.scale, spot = (x, y) => { const p = stage.spots(x, y).pop(); return [p.x, p.y]; }, { left, right } = stage.spots(a.x, a.y).pop(), [midX, midY] = textTool.mids;
    const ring = l => { const q = frameOf(l), [x0, y0, x1, y1] = q.box; g.beginPath(); for (const [u, v] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) g.lineTo(...spot(...TextBox.out(q, u, v))); g.closePath(); return q; };
    g.save(); g.beginPath(); g.rect(left, 0, right - left, box.clientHeight); g.clip(); g.beginPath();
    if (midX) { g.moveTo(...spot(a.x + a.w / 2, a.y)); g.lineTo(...spot(a.x + a.w / 2, a.y + a.h)); }
    if (midY) { g.moveTo(...spot(a.x, a.y + a.h / 2)); g.lineTo(...spot(a.x + a.w, a.y + a.h / 2)); }
    outline("#ff4fa0", 1);
    if (hot && hot.l !== cur() && layers.includes(hot.l)) { ring(hot.l); outline("#fff", 1); }
    if (cur().on && frameOf(cur())) {
      const q = ring(cur()), dots = TextBox.handles(q, ARM / s), [turn] = dots;
      g.moveTo(...spot(...TextBox.out(q, turn.at[0], q.box[1]))); g.lineTo(...spot(...TextBox.out(q, ...turn.at))); outline("#fff", 1.5);
      for (const { k, at } of dots) {
        g.save(); g.translate(...spot(...TextBox.out(q, ...at))); g.rotate(q.turn); g.beginPath();
        if (k === "turn") g.arc(0, 0, 6, 0, 7); else if (k === "size") g.rect(-5, -5, 10, 10); else g.rect(-3, -8, 6, 16);
        g.strokeStyle = "#000"; g.lineWidth = 3; g.stroke(); g.fillStyle = k === "turn" ? "#ff4fa0" : "#fff"; g.fill(); g.restore();
      }
    }
    g.restore();
  }

  /* ---------- corte ----------
     Durante o corte a foto aparece inteira, e o que está sendo arrastado é `draft`. Ele
     vira edição no Pronto, e também quando a pessoa sai por outro caminho, como abrir
     outra foto. Só o Cancelar joga fora. */
  let draft = null, kept = 1;                // kept: a parte da foto que a pessoa deixou no corte (ver Crop.area)
  function setDraft(c) { draft = c; syncCrop(); drawMarks(); }
  function openCrop() {
    if (!photo || draft || body.classList.contains("loading")) return;
    endTyping(); if (build) finish(false); body.classList.remove("bare");
    draft = crop || Crop.all(photo.w, photo.h); kept = Crop.area(draft, photo.w, photo.h);
    syncControls(); syncCrop(); paint(); stage.cursor(); touch();
  }
  function closeCrop(keep) {
    if (!draft) return;
    const c = keep ? (Crop.cuts(draft, photo.w, photo.h) ? draft : null) : crop, same = JSON.stringify(c) === JSON.stringify(crop);
    draft = null; crop = c; delete box.dataset.grip;
    if (!same) for (const l of layers) if (l.text && Lettering.loaded(l.text)) l.text = TextBox.settle(l.text, px.width, px.height, part());      // o que ninguém arrastou se ajeita no corte
    syncControls(); syncCrop(); paint(); stage.cursor(); touch();
    if (!same) History.commit();
  }
  for (const ratio of Crop.RATIOS) {
    const b = button("", { free: "Livre", orig: "Da foto" }[ratio] || ratio, () => { setDraft(Crop.reshape(draft, ratio, photo.w, photo.h, kept)); });
    b.dataset.ratio = ratio; b.prepend(el("i")); $("ratios").append(b);
  }
  function syncCrop() {
    showInfo(); $("btnCrop").setAttribute("aria-pressed", String(!!draft)); $("btnCrop").classList.toggle("done", !!crop);
    if (!draft) return;
    for (const b of $("ratios").children) {
      const s = Crop.shape(b.dataset.ratio, photo.w, photo.h) || 1, i = b.firstChild, w = Math.min(1, s) * 18, h = Math.min(1, 1 / s) * 18;
      i.style.width = w + "px"; i.style.height = h + "px"; i.style.marginBlock = (18 - h) / 2 + "px";
    }
    press($("ratios").children, b => b.dataset.ratio === draft.ratio);
    $("btnCropReset").disabled = !Crop.cuts(draft, photo.w, photo.h);
    $("cropSize").textContent = `A foto sai com ${draft.w} × ${draft.h}`;
  }
  $("btnCrop").addEventListener("click", () => (draft ? closeCrop(true) : openCrop()));
  $("btnCropDone").addEventListener("click", () => closeCrop(true));
  $("btnCropCancel").addEventListener("click", () => closeCrop(false));
  $("btnCropReset").addEventListener("click", () => { kept = 1; setDraft(Crop.all(photo.w, photo.h)); });
  // da pré-visualização para a foto inteira
  const whole = (x, y) => [x * photo.w / shown.width, y * photo.h / shown.height];
  const cropTool = {
    was: null, from: null, grip: null,
    at(x, y) { return Crop.grab(draft, ...whole(x, y), whole(14 / stage.scale, 0)[0]); },
    down(x, y) { this.was = draft; this.from = [x, y]; this.grip = this.at(x, y); },
    move(x, y) {
      if (!this.grip) return;
      const c = Crop.drag(this.was, this.grip, ...whole(x - this.from[0], y - this.from[1]), photo.w, photo.h);
      if (this.grip.some(Boolean)) kept = Crop.area(c, photo.w, photo.h);
      setDraft(c);
    },
    up() { this.grip = null; },
    hover(x, y) {
      const grip = this.grip || (x === null ? null : this.at(x, y));
      box.dataset.grip = !grip ? "" : !grip[0] && !grip[1] ? "move" : !grip[1] ? "ew" : !grip[0] ? "ns" : grip[0] === grip[1] ? "nwse" : "nesw";
    }
  };
  function frameMark() {
    const [k, q] = [shown.width / photo.w, shown.height / photo.h], [a] = stage.spots(draft.x * k, draft.y * q), [b] = stage.spots((draft.x + draft.w) * k, (draft.y + draft.h) * q);
    const { x, y } = a, w = b.x - x, h = b.y - y, arm = Math.min(18, w / 3, h / 3);
    g.beginPath(); g.rect(0, 0, box.clientWidth, box.clientHeight); g.rect(x, y, w, h); g.fillStyle = "#0a0a0ab3"; g.fill("evenodd");
    g.beginPath();                           // os terços
    for (const i of [1, 2]) { g.moveTo(x + w * i / 3, y); g.lineTo(x + w * i / 3, b.y); g.moveTo(x, y + h * i / 3); g.lineTo(b.x, y + h * i / 3); }
    g.strokeStyle = "#ffffff4d"; g.lineWidth = 1; g.stroke();
    g.beginPath(); g.rect(x, y, w, h); outline("#fff", 1);
    g.beginPath();                           // onde pegar: os cantos e o meio de cada lado
    for (const [cx, dx] of [[x, 1], [b.x, -1]]) for (const [cy, dy] of [[y, 1], [b.y, -1]]) { g.moveTo(cx + dx * arm, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * arm); }
    for (const cx of [x, b.x]) { g.moveTo(cx, y + h / 2 - arm / 2); g.lineTo(cx, y + h / 2 + arm / 2); }
    for (const cy of [y, b.y]) { g.moveTo(x + w / 2 - arm / 2, cy); g.lineTo(x + w / 2 + arm / 2, cy); }
    outline("#fff", 3);
  }

  /* ---------- telas ---------- */
  const library = native ? makeLibrary({ native, clone: clonePhoto, remove: removeClone, open(p) { if (body.dataset.view === "photos") settle(); if (p) openPath(p); else openDemo(); } }) : null;
  const exported = native ? makeExports({ native, library, open(p) { settle(); openPath(p); } }) : null;
  // o segundo clique de um clique duplo na grade não pode cair num controle do editor que acabou de aparecer
  let settling = 0;
  function settle() { body.classList.add("settling"); clearTimeout(settling); settling = setTimeout(() => body.classList.remove("settling"), 500); }
  function setView(v) {
    if (v === "edit" && !photo && !body.classList.contains("loading")) { say("Escolha uma foto primeiro."); return; }
    if (v !== "edit") { closeCrop(true); body.classList.remove("bare"); }
    body.dataset.view = v; press([$("goPhotos"), $("goEdit"), $("goDone")], b => b.id === { photos: "goPhotos", edit: "goEdit", exports: "goDone" }[v]);
    if (v === "photos") library.refresh(); else if (v === "exports") exported.refresh(); else { stage.place(); curve.draw(); exportable(); }
    if (library) library.reveal();
    remember();
  }
  // se o app fechar com uma foto no editor, mesmo por queda de energia, ele reabre nela
  function remember() { if (library) library.last = body.dataset.view === "edit" ? photo : null; }
  function setFilm(on) { body.classList.toggle("nofilm", !on); $("btnFilm").setAttribute("aria-pressed", String(on)); if (library) { if (library.film !== on) library.film = on; library.reveal(); } }
  $("goPhotos").addEventListener("click", () => (native ? setView("photos") : pickFile()));
  $("goEdit").addEventListener("click", () => setView("edit"));
  $("goDone").addEventListener("click", () => setView("exports"));
  $("btnFilm").addEventListener("click", () => setFilm(body.classList.contains("nofilm")));
  if (native) window.addEventListener("focus", () => { if (body.dataset.view === "photos") library.refresh(); if (body.dataset.view === "exports") exported.refresh(); });

  /* ---------- abrir foto ---------- */
  let opening = 0;       // só a última foto pedida entra na tela
  const loading = on => body.classList.toggle("loading", on);
  function start() { endTyping(); closeCrop(true); if (build) { finish(false); History.commit(); } clearTimeout(stepping); if (decoding) decoding(); loading(true); return ++opening; }
  // a foto em `photo` está pronta para mexer
  function ready() {
    loading(false); stage.reset(); paint(); remember();
    $("goEdit").disabled = false; exportable(); $("btnPost").disabled = false; $("btnClone").disabled = !photo.key;
  }

  // desiste da foto que estava abrindo e volta para a de antes
  function back() {
    start(); showInfo(); say("");
    if (library) library.mark(photo);
    if (photo) ready(); else { loading(false); if (library) setView("photos"); }
  }

  // pelo caminho, dentro do app: traz junto a edição guardada. `again` é a foto
  // em que o app foi fechado
  async function openPath({ path, key, name, copy = 0 }, again) {
    if (photo && key && photo.key === key) { if (body.classList.contains("loading")) back(); setView("edit"); return; }
    const turn = start();
    setView("edit"); $("photoInfo").textContent = (name || "") + (copy ? ` cópia ${copy}` : "");
    if (key) { library.mark({ key }); broken.delete(key); }
    try {
      await leave();
      const p = await native.OpenPhoto(path, copy);
      if (Edits.waiting.has(p.key)) p.edit = await Edits.text(Edits.waiting.get(p.key));
      if (turn !== opening) return;
      if (p.type === "folder") { back(); await library.show(p.path); setView("photos"); return; }
      if (!p.type) throw new Error("tipo");
      if (again && p.edit) p.hello = "De volta à última foto, com a edição do jeito que estava.";
      library.mark(p); placeholder(p);
      // outra cópia da foto que já está aberta: o arquivo é o mesmo e não precisa ser lido de novo
      if (photo && photo.key && photo.path === p.path && originOf(photo) === originOf(p)) { await begin({ ...photo, key: p.key, copy: p.copy }, p.edit, p.hello); return; }
      if (p.type === "image/x-canon-cr3") say("Revelando o RAW…", { stay: true });
      const res = await fetch("/api/photo?f=" + encodeURIComponent(p.path));
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      if (turn === opening) await load(turn, new File([blob], p.name, { type: p.type }), p);
    } catch (err) { if (turn === opening && key) broken.add(key); failed(turn, err, again); }
  }

  /* ---------- cópias da foto ----------
     A mesma foto mais de uma vez na lista, cada uma com a sua edição (ver clones.go). */
  const originOf = p => p.key.slice(0, 32);
  let cloning = false;
  // faz uma cópia de p, com a edição dela ou, com `clean`, sem nenhuma
  async function clonePhoto(p, clean) {
    if (cloning) return null;
    cloning = true;
    try {
      if (photo) { History.commit(); await idle(); await Edits.finish(); }
      const made = await native.ClonePhoto(p.key, !!clean);
      library.cloned(p.key, made);
      say(`Cópia ${made.copy} de ${p.name} criada${clean ? ", sem edição" : ""}. O que você mudar nela não mexe na outra.`);
      return made;
    } catch (err) { console.error(err); say("Não consegui clonar a foto. Confira se o disco está cheio.", { bad: true }); return null; }
    finally { cloning = false; }
  }
  // no editor, a cópia toma o lugar da foto na tela, e a de antes fica guardada como estava
  async function cloneOpen(clean) {
    if (!native || !photo || !photo.key || body.classList.contains("loading")) return;
    endTyping(); closeCrop(true); if (build) finish(false);
    const now = photo, made = await clonePhoto(now, clean);
    if (!made || photo !== now || body.classList.contains("loading")) return;
    if (clean) { const { path, name } = now; await openPath({ path, name, ...made }); return; }
    photo.key = made.key; photo.copy = made.copy;
    Edits.again(); library.mark(photo); showInfo(); remember();
  }
  async function removeClone(p) {
    try {
      if (photo) { History.commit(); await idle(); await Edits.finish(); }
      await native.DeleteClone(p.key);
    } catch (err) { console.error(err); say("Não consegui apagar a cópia.", { bad: true }); return; }
    Edits.waiting.delete(p.key); library.removed(p.key); say(`Cópia ${p.copy} de ${p.name} apagada.`);
    if (photo && photo.key === p.key) { photo = null; $("goEdit").disabled = $("btnPost").disabled = $("btnClone").disabled = true; exportable(); showInfo(); }
  }
  $("btnClone").hidden = !native;
  $("btnClone").addEventListener("click", e => { if (e.detail < 2) cloneOpen(e.shiftKey); });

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
    History.commit(); await idle(); await Edits.finish();
    if (!isBlank()) lastLook = layers.map(portable);
  }
  // enquanto a foto grande carrega, a miniatura dela já aparece
  function placeholder(p) {
    const now = opening, img = new Image();
    img.src = `/api/thumb?f=${encodeURIComponent(p.path)}&v=${p.key}-${p.edit.length}${p.copy ? "&copy=" + p.copy : ""}`;
    img.decode().then(() => {
      if (now !== opening || !body.classList.contains("loading")) return;
      const k = PREVIEW_LONG / Math.max(img.width, img.height);
      for (const c of [view, before]) { c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); }
      stage.reset();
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
    const more = { name: p.name, path: p.path, key: p.key, copy: p.copy, folder: p.folder, info: p.info || { size: file.size }, exif: p.exif || "" };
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
    photo = { ...p, id: seen++ }; sent = {}; faces.clear(); shown = input = hist = line = null; pointer = null;
    px = open.data ? new ImageData(new Uint8ClampedArray(open.data), w, h) : new ImageData(w, h);
    if (old) {
      ({ layers, masks, D } = old); crop = Crop.check(old.crop, p.w, p.h); nextId = 1 + Math.max(0, ...layers.map(l => l.id));
      sel = layers.some(l => l.id === old.sel) || old.sel === 0 ? old.sel : (layers[layers.length - 1] || { id: 0 }).id;
    } else {
      nextId = 1; layers = [makeLayer(cleanFx())]; masks = {}; D = clone(R.NEUTRAL); crop = null;
      sel = p.raw ? 0 : layers[0].id;         // um RAW começa pela revelação
    }
    work.ask({ do: "open", photo: open }).catch(err => console.error(err));
    if (tab === "mask") tab = "color";
    if (compare === "photo") setCompare("");
    last = tinted = null; setErase(false); setPulling(false); setDrawing(""); presetForm(false); curve.free();
    Edits.opened(old && old.stale); History.reset(); showInfo(); say(trouble || hello, { bad: !!trouble });
    touch(); renderPresets(); syncAll();
    await idle();
    if (now === opening) ready();
  }
  // o nome e o tamanho no topo, e o que a câmera anotou na aba Info
  function showInfo() {
    const box = $("photoInfo");
    box.replaceChildren();
    if (!photo) return;
    const { w, h } = crop || photo;
    box.append(el("b", "", photo.name), photo.copy ? ` cópia ${photo.copy} · ` : " ", `${w} × ${h}${photo.raw ? ", " + photo.raw.model : ""}`);
    box.title = crop ? `Cortada. A foto inteira tem ${photo.w} × ${photo.h}.` : "";
    const { camera, lens, focal, shutter, aperture, iso, taken, size } = photo.info || {}, day = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(taken || "");
    const number = (v, places) => v.toLocaleString("pt-BR", { maximumFractionDigits: places });
    $("infoCamera").textContent = camera || ""; $("infoCamera").hidden = !camera;
    $("infoLens").textContent = lens || ""; $("infoLens").hidden = !lens;
    $("infoNone").hidden = !!(camera || shutter);
    $("infoList").replaceChildren(...[
      ["Distância focal", focal && number(focal, 1) + " mm"],
      ["Velocidade", shutter && (shutter < 0.3 ? "1/" + Math.round(1 / shutter) : number(shutter, 1)) + " s"],
      ["Abertura", aperture && "f/" + +aperture.toFixed(1)],
      ["ISO", iso],
      ["Tirada em", day && `${day[3]}/${day[2]}/${day[1]}, ${day[4]}`],
      ["Tamanho", `${photo.w} × ${photo.h}`],
      ["Com o corte", crop && `${crop.w} × ${crop.h}`],
      ["Arquivo", [/\.\w+$/.test(photo.name) && photo.name.split(".").pop().toUpperCase(), size && (size < 1e6 ? Math.ceil(size / 1024) + " KB" : number(size / 1048576, 1) + " MB")].filter(Boolean).join(", ")]
    ].filter(r => r[1]).flatMap(([name, value]) => [el("dt", "", name), el("dd", "", value)]));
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
  // com uma pasta padrão, Exportar vai direto para ela, e o botão ao lado abre a janela de salvar
  function exportable() {
    const dir = library ? library.exportTo : "";
    $("btnExport").disabled = $("btnExportAs").disabled = !photo || exporting; $("btnExportAs").hidden = !dir;
    $("btnExport").title = dir ? `Salvar em ${dir} (Ctrl+E)` : "Salvar a foto com glitch (Ctrl+E)";
  }
  async function exportImage(ask) {
    if (!photo || exporting || body.classList.contains("loading")) return;
    exporting = true; endTyping(); closeCrop(true); if (build) finish(false);
    const name = photo.name.replace(/\.[^.]+$/, "") + (photo.copy ? "-copia" + photo.copy : "") + "-glitch.png";
    let target = { name, type: "image/png" };
    // a edição pode mudar, e até a foto, enquanto o arquivo é feito: vale a do clique
    History.commit(); await idle();
    const src = photo, dev = clone(D), cut = crop, guide = { data: px.data, w: px.width, h: px.height };
    const traced = work.ask({ do: "ready", layers: framed() }), job = { do: "export", masks: { ...masks }, guide };
    const dir = library ? library.exportTo : "";
    let direct = !!dir && !ask;
    if (direct) {
      try { target = await native.ExportTo(dir, name); }
      catch (err) { console.error(err); direct = false; say("Não achei a pasta padrão das exportações. Escolha onde salvar esta.", { bad: true }); }
    }
    if (native && !direct) {
      try { target = await native.PickExport(dir, name); }
      catch (err) { console.error(err); say("Não consegui abrir a janela de salvar.", { bad: true }); target = null; }
      if (!target) { exporting = false; return; }
    }
    exportable();
    const { w: outW, h: outH } = cut || src, size = `${outW} × ${outH}`, helper = startWorker();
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
      Object.assign(job, img, { layers: await traced, scale: img.w / guide.w, crop: cut && Crop.scale(cut, src.w, src.h, img.w, img.h), type: target.type });
      const blob = await helper.ask(job, [img.data.buffer], (i, of) => say(`Exportando ${size}${of > 1 ? `, camada ${i} de ${of}` : ""}…`, { stay: true }));
      if (native) {
        const res = await fetch("/api/export", { method: "POST", headers: { "X-Exif": src.exif || "" }, body: await blob.arrayBuffer() });
        if (!res.ok) throw new Error(await res.text());
      } else { const a = el("a"); a.href = URL.createObjectURL(blob); a.download = target.name; a.click(); }
      say(direct ? `Salvo em "${exported.short(dir)}": ${target.name}` : "Salvo: " + target.name);
      if (body.dataset.view === "exports") exported.refresh();
    } catch (err) {
      console.error(err);
      say("A exportação falhou. Confira se dá para gravar nessa pasta; se a foto for muito grande, pode ter faltado memória.", { bad: true });
    }
    helper.end(); exporting = false; exportable();
  }
  $("btnExport").addEventListener("click", () => exportImage(false));
  $("btnExportAs").addEventListener("click", () => exportImage(true));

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

  /* ---------- texto do post ---------- */
  const post = makePost({
    store: native ? { get: () => library.post, set: s => { library.post = s; } }
      : { get: () => JSON.parse(localStorage.getItem("glitchypixel.post")), set: s => localStorage.setItem("glitchypixel.post", JSON.stringify(s)) },
    async copy(text) {
      if (!native) await navigator.clipboard.writeText(text);
      else if (!await window.runtime.ClipboardSetText(text)) throw new Error("área de transferência");
    }
  });
  function openPost() { if (photo && !body.classList.contains("loading")) { closeCrop(true); post.open(photo); } }
  $("btnPost").addEventListener("click", openPost);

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
    start(); library.mark({ key: p.key }); $("photoInfo").textContent = p.name + (p.copy ? ` cópia ${p.copy}` : "");
    stepping = setTimeout(() => { const { view } = body.dataset; openPath(p); setView(view); }, 150);
  }
  // o ajuste principal de cada ferramenta da máscara, pelas teclas [ e ] ou por Shift e a roda, e a borda macia, por Shift com as mesmas teclas
  function nudge(k, to) {
    const c = [...Controls.WAND, ...Controls.BRUSH, ...Controls.SHAPE].find(one => one.k === k), v = Math.max(c.min, Math.min(c.max, to(tool === "shape" ? (live() || brush)[k] : brush[k])));
    if (tool === "shape") setShape(k, v); else brush[k] = v;
    if (tool === "wand") repick();
    for (const f of SYNC) f(); drawMarks();
  }
  const biggerTool = up => { if (tool !== "shape" || brush.kind !== "pour") nudge({ wand: "wandTol", brush: "size", shape: "shapeSize" }[tool], v => (up ? Math.ceil(v * 1.15) : Math.floor(v / 1.15))); };
  const softerTool = up => { if (tool !== "wand" && (tool !== "shape" || brush.kind !== "pour")) nudge(tool === "shape" ? "shapeSoft" : "soft", v => v + (up ? 10 : -10)); };
  window.addEventListener("keydown", e => {
    if (document.querySelector("dialog[open]")) return;
    // no meio de um arrasto na foto os atalhos esperam: trocar de foto ou apagar a camada levaria o arrasto junto
    if ((stage.busy || trial) && e.key !== "Shift") return e.preventDefault();
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, t = document.activeElement || body, writing = t.matches("input[type=text], select") || (t === phrase && !(mod && /^[zy]$/.test(k) && phrase.value === phrase.was));      // sem nada digitado, o Ctrl+Z é o do app
    const busy = body.classList.contains("loading"), inEdit = body.dataset.view === "edit", editing = inEdit && photo && !busy;
    const run = f => { e.preventDefault(); f(); };
    if (k === "f11" && native) return run(() => window.runtime.WindowIsFullscreen().then(on => (on ? window.runtime.WindowUnfullscreen() : window.runtime.WindowFullscreen())));
    if (mod && k === "o") return run(pickFile);
    if (mod && k === "e") return run(() => exportImage(e.shiftKey));
    if (writing) return;                      // Ctrl+Z num texto desfaz o texto
    if (!mod && k === "g") return run(() => $("goPhotos").click());
    if (!mod && k === "e") return run(() => { if (!e.shiftKey) setView("edit"); else if (native) setView("exports"); });
    if (k === "escape" && !inEdit && photo) return run(() => setView("edit"));
    // também enquanto uma foto abre, para passar depressa por várias
    if (inEdit && !mod && !draft && (k === "arrowleft" || k === "arrowright") && t.type !== "range") return run(() => step(k === "arrowright" ? 1 : -1));
    if (!editing) return;
    if (draft) {
      if ((k === "enter" && t.tagName !== "BUTTON") || (k === "c" && !mod)) return run(() => closeCrop(true));
      if (k === "escape") return run(() => closeCrop(false));
      if (mod ? !/^[0=+-]$/.test(k) : k !== " ") return;
    }
    if (mod) {
      if (k === "z" && build && !e.shiftKey) return run(unpoint);
      if (k === "z") return run(e.shiftKey ? History.redo : History.undo);
      if (k === "y") return run(History.redo);
      if (k === "j") return run(duplicate);
      if (k === "d") return run(() => { if (!e.repeat) cloneOpen(e.shiftKey); });
      if (k === "n" && e.shiftKey) return run(newLayer);
      if (k === "0") return run(stage.reset);
      if (k === "=" || k === "+") return run(() => stage.zoom(1.5));
      if (k === "-") return run(() => stage.zoom(1 / 1.5));
      return;
    }
    if (k === " " && t.tagName !== "BUTTON") return run(() => stage.hand(true));
    if (k === "\\" || k === "y") return run(() => { if (!e.repeat) $(k === "y" ? "btnSide" : "btnOriginal").click(); });
    if (k === "c") return run(openCrop);
    if (k === "l") return run(openPost);
    if (k === "a") return run(newText);
    if (k === "enter" && t === body && textSeen()) return run(editWords);
    if (build || live()) {                  // com uma forma na mão, estas teclas são dela, e não da camada
      if (k === "enter" && t.tagName !== "BUTTON") return run(() => (build ? finish(false) : letGo()));
      if (k === "delete" || k === "backspace") return run(dropShape);
      if (k === "escape") return run(() => { build = null; letGo(); });
    }
    if (k === "delete") return run(deleteLayer);
    if (k === "r") return run(() => { if (!e.repeat) invent(); });
    if (k === "m") return run(() => setTab(tab === "mask" ? cameFrom : "mask"));
    if (k === "w" || k === "b") return run(() => { setTool(k === "w" ? "wand" : "brush"); if (tab !== "mask") setTab("mask"); });
    // a tecla das formas, apertada de novo, passa para a próxima
    if (k === "u") return run(() => { const all = [...$("shapeKind").children].map(b => b.dataset.kind); if (forming()) setKind(all[(all.indexOf(brush.kind) + 1) % all.length]); else { setTool("shape"); if (tab !== "mask") setTab("mask"); } });
    if (k === "i") return run(() => setTab(tab === "info" ? "photo" : "info"));
    if (k === "t") return run(() => $("btnFilm").click());
    if (k === "f") return run(() => { body.classList.toggle("bare"); stage.place(); });
    if (k === "escape") { if (body.classList.contains("bare")) return run(() => { body.classList.remove("bare"); stage.place(); }); if (tab === "color" && curve.free()) return; if (pulling) setPulling(false); else if (drawing) setDrawing(""); else if (painting()) setTab(cameFrom); else if (compare) setCompare(""); return; }
    if (k === "shift" && pointer) { pointer.shift = true; drawMarks(); }
    if (painting() && k === "x") return run(() => setErase(!erase));
    if (painting() && k === "o") return run(() => $("maskShow").click());
    if (forming() && k === "p" && !$("shapeFill").closest(".row").hidden && !$("shapeControls").hidden) return run(() => $("shapeFill").click());
    if (painting() && (k === "[" || k === "]")) return run(() => biggerTool(k === "]"));
    if (painting() && (k === "{" || k === "}")) run(() => softerTool(k === "}"));
  });
  window.addEventListener("keyup", e => {
    if (e.key === " ") stage.hand(false);
    if (e.key === "Shift" && pointer) { pointer.shift = false; drawMarks(); }
  });
  window.addEventListener("blur", () => stage.hand(false));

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
      if (last) { library.last = null; openPath({ ...last, name: last.path.split(/[\\/]/).pop() }, true); }
    }
    try { await loadPresets(); }
    catch (err) { console.error(err); say("Não consegui ler as suas predefinições.", { bad: true }); }
  })().catch(err => { console.error(err); say("Algo deu errado ao abrir o app: " + err, { bad: true }); });
})();
