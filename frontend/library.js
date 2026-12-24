"use strict";
/* glitchyPixel: as fotos. Navega pelas pastas, mostra as miniaturas que o app.go
   faz e avisa qual foi clicada. A mesma lista aparece na tela Fotos (a grade) e
   embaixo do editor (a tira). open(foto): a pessoa escolheu uma. */
function makeLibrary({ native, open }) {
  const { $, el, icon, button, press, say } = UI;
  const grid = $("grid"), film = $("film"), shelf = $("shelf");
  const S = { folder: "", recents: [], sort: "date", film: true, last: "", post: null };   // o que fica guardado em settings.json
  let folder = null, photos = [], current = "", places = [];
  const cells = new Map();                   // chave da foto -> as células dela, na grade e na tira

  let saving = Promise.resolve();            // uma gravação por vez, para a última ser a que fica
  const save = () => { saving = saving.then(() => native.SaveSettings(S)).catch(err => console.error(err)); };
  const names = new Intl.Collator("pt-BR", { numeric: true });

  /* ---------- miniaturas ----------
     Só as que estão à vista são pedidas, poucas por vez: quem rola depressa por
     mil fotos não espera pelas que já passaram. */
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
  const thumbOf = p => `/api/thumb?f=${encodeURIComponent(p.path)}&v=${p.mod}-${p.edited}`;

  // o segundo clique de um clique duplo cai no que o primeiro acabou de pôr ali: não vale
  const once = run => e => { if (e.detail < 2) run(); };
  function cell(p, tag) {
    const b = button("cell", "", once(() => open(p))), box = el("span", "thumb"), img = el("img"), dot = p.name.lastIndexOf(".");
    img.alt = ""; img.draggable = false; img.dataset.src = thumbOf(p);
    box.append(img); b.append(box); b.title = p.name;
    b.classList.toggle("edited", p.edited > 0); b.classList.toggle("current", p.key === current);
    if (p.cloud && !p.edited) { box.classList.add("cloud"); box.append(icon("cloud")); b.title += " (na nuvem: abrir vai baixar)"; }
    else watch.observe(img);
    if (tag) { const t = el("span", "name"); t.append(el("span", "", p.name.slice(0, dot)), el("i", "", p.name.slice(dot + 1).toUpperCase())); b.append(t); }
    cells.set(p.key, [...(cells.get(p.key) || []), b]);
    return b;
  }

  /* ---------- a pasta aberta ----------
     As fotos com edição vêm primeiro, da mexida por último para a mais antiga (ou
     por nome), e depois as outras. */
  const byName = (a, b) => names.compare(a.name, b.name), byDate = (a, b) => b.mod - a.mod || byName(b, a);
  const order = () => photos.sort((a, b) => (b.edited > 0) - (a.edited > 0) || (S.sort === "name" ? byName(a, b) : b.edited - a.edited || byDate(a, b)));
  // a edição de alguma foto mudou: põe as mesmas células na ordem nova. Só com a
  // grade à vista, para a tira não sair do lugar enquanto a pessoa edita
  function arrange() {
    if (!folder || !grid.offsetParent) return;
    const was = photos.slice(), focus = document.activeElement;
    order();
    if (photos.every((p, i) => p === was[i])) return;
    [grid, film].forEach((list, i) => list.replaceChildren(...photos.map(p => cells.get(p.key)[i])));
    if (grid.contains(focus)) focus.focus({ preventScroll: true });
    reveal();
  }
  function render() {
    watch.disconnect(); wanted.clear(); cells.clear();
    order();
    press($("sort").children, b => b.dataset.sort === S.sort);
    grid.replaceChildren(...photos.map(p => cell(p, true)));
    film.replaceChildren(...photos.map(p => cell(p)));

    const up = folder.parents.slice(-4).map(f => button("", f.name, () => show(f.path)));
    if (folder.parents.length > 4) up.unshift(el("span", "", "…"));
    $("path").replaceChildren(...up, el("b", "", folder.name));
    $("folders").replaceChildren(...folder.folders.map(f => {
      const b = button("", "", once(() => show(f.path))); b.append(icon("folder"), el("span", "", f.name)); b.title = f.name; return b;
    }));
    const empty = $("empty"); empty.hidden = photos.length > 0;
    if (!photos.length) empty.replaceChildren(
      el("p", "", folder.folders.length ? "Nenhuma foto solta aqui. Entre numa das pastas acima ou escolha outra." : "Nenhuma foto nesta pasta."),
      el("p", "hint", "O app abre CR3, JPG, PNG e WebP."),
      button("primary", "Escolher pasta…", pick), button("", "Usar a foto de exemplo", () => open(null)));
    renderPlaces(); reveal();
  }
  function renderPlaces() {
    const row = (name, path, picture) => {
      const b = button("", "", () => show(path)); b.append(icon(picture), el("span", "", name)); b.title = path;
      b.classList.toggle("on", !!folder && path === folder.path);
      return b;
    };
    const known = places.map(p => p.path), last = S.recents.filter(p => !known.includes(p));
    $("places").replaceChildren(...places.map(p => row(p.name, p.path, p.kind === "card" ? "card" : "picture")));
    if (last.length) $("places").append(el("h2", "", "Últimas pastas"), ...last.map(p => row(p.split(/[\\/]/).filter(Boolean).pop() || p, p, "folder")));
  }
  // deixa a foto aberta à vista
  function reveal() { for (const c of cells.get(current) || []) c.scrollIntoView({ block: "nearest", inline: "center" }); }

  let turn = 0, asked = "";                  // asked: a última pasta pedida, que pode ainda não ter chegado
  async function show(path, quiet) {
    const t = ++turn;
    let f;
    asked = path;
    try { f = await native.ListFolder(path); }
    catch (err) {
      if (t !== turn) return false;
      asked = folder ? folder.path : "";
      S.recents = S.recents.filter(p => p !== path); renderPlaces();
      if (!quiet) say("Não consegui abrir essa pasta. Ela pode ter sido movida, ou o cartão foi tirado.", { bad: true });
      return false;
    }
    if (t !== turn) return true;
    asked = f.path;
    f.folders.sort((a, b) => names.compare(a.name, b.name));
    const moved = !folder || folder.path !== f.path;
    if (!moved && JSON.stringify(f) === JSON.stringify(folder)) return true;
    folder = f; photos = f.photos.slice();
    if (moved) shelf.scrollTop = 0;
    S.folder = f.path;
    if (photos.length) S.recents = [f.path, ...S.recents.filter(p => p !== f.path)].slice(0, 6);
    render(); save();
    return true;
  }
  async function pick() {
    try { const dir = await native.PickFolder(); if (dir) await show(dir); }
    catch (err) { console.error(err); say("Não consegui abrir a janela de escolher pasta.", { bad: true }); }
  }
  // fotos novas aparecem quando a pessoa volta para o app
  async function refresh() {
    if (!folder) return;
    arrange();
    places = await native.Places(); renderPlaces(); await show(asked, true);
  }

  // setas andam pela grade, a partir da foto aberta ou da primeira à vista
  window.addEventListener("keydown", e => {
    if (!/^Arrow/.test(e.key) || !photos.length || !grid.offsetParent || document.querySelector("dialog[open]")) return;
    const list = [...grid.children], i = list.indexOf(document.activeElement);
    const across = list.findIndex(c => c.offsetTop !== list[0].offsetTop), row = across < 0 ? list.length : across;
    const to = i < 0 ? list.find(c => c.classList.contains("current")) || list.find(c => c.offsetTop >= shelf.scrollTop) || list[0]
      : list[i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[e.key]];
    e.preventDefault(); if (to) to.focus();
  });
  film.addEventListener("wheel", e => { if (!e.deltaX) film.scrollLeft += e.deltaY; }, { passive: true });
  for (const b of $("sort").children) b.addEventListener("click", () => { S.sort = b.dataset.sort; render(); save(); });
  $("btnFolder").addEventListener("click", pick);

  return {
    async load() { Object.assign(S, await native.LoadSettings()); },
    async start() {
      places = await native.Places();
      if (!(S.folder && await show(S.folder, true)) && !await show("", true)) {
        folder = { name: "", path: "", parents: [], folders: [], photos: [] }; render();
      }
    },
    show, refresh, pick, reveal,
    // a foto que está no editor, para o app reabrir nela
    get last() { return S.last; },
    set last(path) { if (S.last !== path) { S.last = path; save(); } },
    // o que a janela da legenda lembra (ver post.js)
    get post() { return S.post; },
    set post(p) { S.post = p; save(); },
    get film() { return S.film; },
    set film(on) { S.film = on; save(); },
    // a foto aberta mudou: se ela é de outra pasta, a tira passa a mostrar a dela
    async mark(p) {
      current = p ? p.key : "";
      for (const [key, list] of cells) for (const c of list) c.classList.toggle("current", key === current);
      if (p && p.folder && !cells.has(p.key)) await show(p.folder, true);
      reveal();
    },
    // a edição de uma foto foi guardada (at) ou apagada (0): troca a miniatura e o lugar dela
    edited(key, at) {
      const p = photos.find(q => q.key === key);
      if (!p) return;
      p.edited = at;
      for (const c of cells.get(key) || []) {
        const img = c.querySelector("img"); img.dataset.src = thumbOf(p); c.classList.toggle("edited", at > 0);
        if (img.hasAttribute("src")) img.src = img.dataset.src;
      }
      arrange();
    },
    // a vizinha da foto aberta, pulando as de `skip`
    next(step, skip) {
      let i = photos.findIndex(p => p.key === current);
      if (i < 0) return null;
      do i += step; while (photos[i] && skip.has(photos[i].key));
      return photos[i] || null;
    }
  };
}
