"use strict";
/* glitchyPixel: peças da interface. Cada controle ocupa uma linha inteira do
   painel e é ligado ao estado por get() e set(v); sync() traz o estado de volta
   para ele. c.keys é o atalho, que aparece ao lado do nome. As listas de controles ficam em controls.js. */
const UI = (() => {
  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  // os desenhos estão no começo de index.html
  function icon(name) {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + name); s.append(u);
    return s;
  }
  function button(cls, label, run, picture) {
    const b = el("button", cls, picture ? undefined : label);
    b.type = "button"; b.addEventListener("click", run);
    if (picture) { b.append(icon(picture)); b.title = label; b.setAttribute("aria-label", label); }
    return b;
  }
  const press = (buttons, on) => { for (const b of buttons) b.setAttribute("aria-pressed", String(on(b))); };

  /* ---------- controles ----------
     fader: a linha é o próprio controle. Arrastar muda, dois cliques voltam ao
     padrão (c.base) e o número à direita aceita digitação. Com c.log, os valores
     pequenos ocupam mais da linha: cada passo dela multiplica, em vez de somar. */
  function fader(c, get, set) {
    const row = el("div", "row fader"), inp = el("input"), lab = el("label", "", c.label), num = el("input", "num");
    const step = c.step || 1, places = (String(step).split(".")[1] || "").length, zero = Math.max(0, c.min);
    const at = v => (c.log ? Math.log(v / c.min) / Math.log(c.max / c.min) : (v - c.min) / (c.max - c.min)) * 100, fit = v => Math.min(c.max, Math.max(c.min, +(Math.round(v / step) * step).toFixed(places)));
    const plain = v => (+v).toFixed(places).replace(".", ",");
    const text = v => (c.text && c.text(v)) || (c.min < 0 && v > 0 ? "+" : "") + plain(v) + (c.unit || "");
    inp.type = "range"; inp.id = c.k; inp.min = c.log ? 0 : c.min; inp.max = c.log ? 100 : c.max; inp.step = c.log ? "any" : step; lab.htmlFor = c.k;
    num.type = "text"; num.id = c.k + "-num"; num.inputMode = "decimal"; num.autocomplete = "off"; num.setAttribute("aria-label", c.label + ", valor");
    if (c.title) row.title = c.title;
    if (c.keys) lab.append(el("kbd", "", c.keys));
    row.append(inp, lab, num);
    function sync() {
      const v = get();
      inp.value = c.log ? at(v) : v; inp.setAttribute("aria-valuetext", text(v));
      if (document.activeElement !== num) num.value = text(v);
      row.style.setProperty("--a", Math.min(at(zero), at(v)) + "%"); row.style.setProperty("--b", Math.max(at(zero), at(v)) + "%");
      row.classList.toggle("changed", v !== c.base);
    }
    const put = v => { set(v); sync(); };
    let typed = "";                          // o texto que o campo tinha antes de alguém digitar
    const fill = () => { num.value = typed = plain(get()); };
    function read() {
      const v = parseFloat(num.value.replace(",", ".").replace(/[^\d.-]/g, ""));
      return num.value === typed || Number.isNaN(v) ? get() : fit(v);
    }
    inp.addEventListener("input", () => put(c.log ? fit(c.min * (c.max / c.min) ** (inp.value / 100)) : +inp.value));
    if (c.log) inp.addEventListener("keydown", e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); put(fit(get() + d * step)); } });
    inp.addEventListener("dblclick", () => put(c.base));
    num.addEventListener("focus", () => { fill(); num.select(); });
    num.addEventListener("click", () => num.select());
    num.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === "Escape") { if (e.key === "Escape") num.value = typed; e.stopPropagation(); num.blur(); }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); put(fit(read() + (e.key === "ArrowUp" ? step : -step))); fill(); }
    });
    num.addEventListener("blur", () => {
      const v = read();
      if (v !== get()) put(v); else sync();
    });
    return { node: row, sync };
  }

  function toggle(c, get, set) {
    const row = el("label", "row switch"), inp = el("input");
    inp.type = "checkbox"; inp.id = c.k; row.append(el("span", "", c.label), inp);
    if (c.title) row.title = c.title;
    if (c.keys) row.firstChild.append(el("kbd", "", c.keys));
    inp.addEventListener("change", () => set(inp.checked));
    return { node: row, sync: () => { inp.checked = !!get(); } };
  }

  /* options: [valor, texto] ou [valor, texto, desenho]. Onde dá para ligar mais de uma,
     get() devolve um objeto com as ligadas, ou c.on(get(), valor) diz se uma está. set()
     recebe a que foi clicada. */
  function choice(c, get, set) {
    const row = el("div", "row choice"), box = el("div", "group");
    const on = c.on || ((now, v) => (typeof now === "object" ? v in now : v === now)), sync = () => { const now = get(); press(box.children, b => on(now, b.dataset.v)); };
    box.id = c.k; box.setAttribute("role", "group"); box.setAttribute("aria-label", c.label);
    if (c.title) row.title = c.title;
    for (const [v, text, picture] of c.options) {
      const b = button("", text, () => { set(v); sync(); }, picture);
      b.dataset.v = v; box.append(b);
    }
    row.append(el("span", "", c.label), box);
    return { node: row, sync };
  }

  function select(c, get, set) {
    const row = el("label", "row pick"), s = el("select");
    s.id = c.k; row.append(el("span", "", c.label), s);
    if (c.title) row.title = c.title;
    const add = ([v, text]) => { const o = el("option", "", text); o.value = v; s.append(o); return o; };
    c.options.forEach(add);
    const old = (c.old || []).map(add);        // valores de versões antigas: só entram na lista enquanto um deles é o escolhido
    s.addEventListener("change", () => { set(s.value); s.blur(); });   // sem o foco, as teclas voltam a ser atalhos
    // aberta com o mouse e fechada sem mudar nada, ela também larga o foco na primeira tecla
    let mouse = false;
    s.addEventListener("pointerdown", () => { mouse = true; });
    s.addEventListener("blur", () => { mouse = false; });
    s.addEventListener("keydown", e => { if (mouse) { e.preventDefault(); s.blur(); } });
    return { node: row, sync: () => { s.value = get(); for (const o of old) o.hidden = o.value !== s.value; } };
  }

  /* Uma cor: as mais usadas ficam à mão, e o quadrado abre a paleta do navegador, que tem
     conta-gotas. */
  const INKS = ["#ffffff", "#000000", "#ff1f1f", "#ffe92e", "#25e6ff", "#ff2f9e"];
  function color(c, get, set) {
    const row = el("div", "row inks"), inp = el("input"), lab = el("label", "", c.label), quick = INKS.map(v => {
      const b = button("ink", "", () => { set(v); sync(); });
      b.style.setProperty("--ink", v); b.dataset.v = v; b.title = v; b.setAttribute("aria-label", `${c.label}: ${v}`);
      return b;
    });
    inp.type = "color"; inp.id = lab.htmlFor = c.k; inp.title = "Escolher outra cor";
    row.append(lab, ...quick, inp);
    const sync = () => { inp.value = get(); press(quick, b => b.dataset.v === get()); };
    inp.addEventListener("input", () => { set(inp.value); sync(); });
    return { node: row, sync };
  }

  const KINDS = { fader, toggle, choice, select, color };
  const control = (c, get, set) => KINDS[c.t || "fader"](c, get, set);

  /* ---------- faixa com as cores que as curvas produzem, do escuro ao claro ----------
     Com `split`, uma linha para cada canal. */
  function palette(canvas, fx, split) {
    const w = canvas.width = 256, h = canvas.height = split ? 3 : 1, u = Engine.lutsFor(fx).u;
    const x = canvas.getContext("2d"), img = x.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
      const k = Math.round(Engine.snap(fx, i / (w - 1)) * (Engine.LUTN - 1)), show = c => !split || c === y;
      img.data.set([show(0) * u.r[k], show(1) * u.g[k], show(2) * u.b[k], 255], (y * w + i) * 4);
    }
    x.putImageData(img, 0, 0);
  }

  /* ---------- miniaturas ----------
     Só as que estão à vista são pedidas, poucas por vez: quem rola depressa por
     mil fotos não espera pelas que já passaram. O endereço vem em data-src. */
  function thumbs() {
    const wanted = new Set(); let loading = 0;
    const watch = new IntersectionObserver(list => {
      for (const e of list) if (e.isIntersecting) wanted.add(e.target); else wanted.delete(e.target);
      fill();
    }, { scrollMargin: "300px" });
    function fill() {
      for (const img of wanted) {
        if (loading >= 6) return;
        wanted.delete(img); watch.unobserve(img); loading++;
        const done = ok => { img.onload = img.onerror = null; loading--; img.parentNode.classList.toggle("broken", !ok); fill(); };
        img.onload = () => done(true); img.onerror = () => done(false);
        img.src = img.dataset.src;
      }
    }
    return { watch: img => watch.observe(img), reset() { watch.disconnect(); wanted.clear(); } };
  }

  // as setas andam pela grade que está à vista, a partir da célula que `first` escolhe ou da primeira à vista
  function arrows(grid, shelf, first = () => false) {
    window.addEventListener("keydown", e => {
      const list = [...grid.children];
      if (!/^Arrow/.test(e.key) || !list.length || !grid.offsetParent || document.querySelector("dialog[open]")) return;
      const i = list.indexOf(document.activeElement);
      const across = list.findIndex(c => c.offsetTop !== list[0].offsetTop), row = across < 0 ? list.length : across;
      const to = i < 0 ? list.find(first) || list.find(c => c.offsetTop >= shelf.scrollTop) || list[0]
        : list[i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[e.key]];
      e.preventDefault(); if (to) to.focus();
    });
  }

  /* ---------- aviso ----------
     say(texto) some sozinho; say(texto, { stay: true }) fica até o próximo. */
  let timer = 0;
  function say(text, { stay = false, bad = false } = {}) {
    const box = $("info");
    clearTimeout(timer);
    box.textContent = text; box.classList.toggle("bad", bad); box.classList.toggle("on", !!text);
    if (text && !stay) timer = setTimeout(() => box.classList.remove("on"), bad ? 9000 : 4500);
  }

  return { $, el, icon, button, press, clone, control, palette, thumbs, arrows, say };
})();
