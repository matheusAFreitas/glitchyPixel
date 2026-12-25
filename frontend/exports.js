"use strict";
/* glitchyPixel: a tela Exportadas. Só o que saiu do app (ver exports.go), da mais
   nova para a mais antiga, e a pasta para onde as exportações vão. Um clique mostra
   a imagem grande; open(p) leva para o editor. */
function makeExports({ native, library, open }) {
  const { $, el, icon, button, say } = UI;
  const grid = $("done"), shelf = $("doneShelf"), dlg = $("seeDialog");
  const thumbs = UI.thumbs();
  const names = new Intl.Collator("pt-BR", { numeric: true }), folderOf = p => p.path.slice(0, -p.name.length).replace(/(.)[\\/]$/, "$1");
  const short = dir => dir.split(/[\\/]/).filter(Boolean).pop() || dir;
  const url = p => `/api/photo?f=${encodeURIComponent(p.path)}&v=${p.mod}`, small = p => `/api/thumb?own&f=${encodeURIComponent(p.path)}&v=${p.mod}`;
  let list = [], was = "", at = -1, img = $("seeImage");

  /* ---------- a grade ---------- */
  const once = run => e => { if (e.detail < 2) run(); };
  function cell(p, i) {
    const b = button("cell", "", once(() => see(i))), box = el("span", "thumb"), pic = el("img"), dot = p.name.lastIndexOf("."), t = el("span", "name");
    pic.alt = ""; pic.draggable = false; pic.dataset.src = small(p); b.title = p.path;
    box.append(pic);
    if (p.cloud) { box.classList.add("cloud"); box.append(icon("cloud")); } else thumbs.watch(pic);
    t.append(el("span", "", p.name.slice(0, dot)), el("i", "", p.name.slice(dot + 1).toUpperCase())); b.append(box, t);
    return b;
  }
  function renderFolder() {
    const dir = library.exportTo;
    $("doneFolder").textContent = dir || "Nenhuma: o app pergunta a cada exportação"; $("doneFolder").title = dir;
    $("btnDoneFolder").textContent = dir ? "Mudar…" : "Escolher pasta…"; $("btnDoneAsk").hidden = !dir;
  }
  let turn = 0;
  async function refresh() {
    renderFolder();
    const t = ++turn;
    let now;
    try { now = await native.Exports(library.exportTo, library.known); }
    catch (err) { console.error(err); say("Não consegui ler a lista das imagens exportadas.", { bad: true }); return; }
    if (t !== turn) return;
    now.sort((a, b) => b.mod - a.mod || names.compare(a.name, b.name));
    const text = JSON.stringify(now);
    if (text !== was) {                      // sem mudança, a grade e o foco ficam como estão
      const seen = list[at] && list[at].path;
      was = text; list = now; at = list.findIndex(p => p.path === seen);
      thumbs.reset(); grid.replaceChildren(...list.map(cell));
      if (dlg.open) { if (at < 0) dlg.close(); else place(); }
    }
    $("doneCount").textContent = list.length ? String(list.length) : ""; $("doneEmpty").hidden = list.length > 0;
  }

  /* ---------- uma imagem, grande ---------- */
  function place() {
    $("btnSeeBack").disabled = at <= 0; $("btnSeeNext").disabled = at >= list.length - 1;
    $("seePlace").textContent = `${at + 1} de ${list.length}`;
  }
  function see(i) {
    const p = list[i];
    if (!p) return;
    at = i; place();
    $("seeName").textContent = p.name; $("seeWhere").textContent = folderOf(p); $("seeWhere").title = p.path;
    // a miniatura fica no lugar até a imagem inteira chegar
    if (p.cloud) img.removeAttribute("src"); else img.src = small(p);
    if (!dlg.open) dlg.showModal();
    const full = new Image(); full.id = img.id; full.alt = ""; full.draggable = false; full.src = url(p);
    full.decode().then(() => { if (list[at] === p && dlg.open) { img.replaceWith(full); img = full; $("seeWhere").textContent = `${full.naturalWidth} × ${full.naturalHeight}, em ${folderOf(p)}`; } })
      .catch(() => { if (list[at] === p && dlg.open) $("seeWhere").textContent = "Não consegui abrir esta imagem. Ela pode ter sido movida ou apagada."; });
  }
  dlg.addEventListener("close", () => { img.removeAttribute("src"); const c = grid.children[at]; if (c) { c.scrollIntoView({ block: "nearest" }); c.focus({ preventScroll: true }); } });
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target === $("seeStage")) dlg.close(); });
  dlg.addEventListener("keydown", e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); see(at + d); }
  });
  $("btnSeeBack").addEventListener("click", () => see(at - 1));
  $("btnSeeNext").addEventListener("click", () => see(at + 1));
  $("btnSeeClose").addEventListener("click", () => dlg.close());
  $("btnSeeEdit").addEventListener("click", () => { const p = list[at]; dlg.close(); open(p); });
  $("btnSeeFolder").addEventListener("click", async () => {
    try { await native.ShowInFolder(list[at].path); }
    catch (err) { console.error(err); $("seeWhere").textContent = "Não achei esta imagem. Ela pode ter sido movida ou apagada."; }
  });

  /* ---------- a pasta padrão ---------- */
  async function choose() {
    try {
      const dir = await native.PickFolder("Pasta das exportações", library.exportTo);
      if (!dir) return;
      library.exportTo = dir; say(`As próximas exportações vão direto para "${short(dir)}".`);
    } catch (err) { console.error(err); say("Não consegui abrir a janela de escolher pasta.", { bad: true }); }
    refresh();
  }
  $("btnDoneFolder").addEventListener("click", choose);
  $("btnDoneAsk").addEventListener("click", () => { library.exportTo = ""; say("O app volta a perguntar onde salvar a cada exportação."); refresh(); });
  UI.arrows(grid, shelf);

  return { refresh, short };
}
