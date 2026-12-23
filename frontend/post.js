"use strict";
/* glitchyPixel: a janela que escreve o texto do post (as contas ficam em caption.js).
   O app só copia: quem posta é a pessoa. O estilo, as hashtags e os dados escolhidos
   valem para todas as fotos; a frase e os dados corrigidos à mão são de cada uma.
   store.get() e store.set(tudo) guardam isso; copy(texto) leva para a área de
   transferência. */
function makePost({ store, copy }) {
  const { $, el, button, press } = UI, dlg = $("postDialog"), MAX = 60;     // de quantas fotos a frase fica guardada
  const S = { style: "sup", spaced: false, hashtags: "#photography #glitchcore #glitch",
    show: { aperture: true, focal: true, shutter: false, iso: true }, posts: [] };       // posts: [foto, { phrase, facts }], da mais antiga para a mais nova
  let key = "", post = null, found = {}, timer = 0, copied = 0;

  function save() {
    clearTimeout(timer); timer = 0;
    S.posts = S.posts.filter(p => p[0] !== key);
    if (post.phrase.trim() || Object.keys(post.facts).length) S.posts.push([key, post]);
    S.posts = S.posts.slice(-MAX);
    store.set(S);
  }
  function changed() { clearTimeout(timer); timer = setTimeout(save, 400); draw(); }

  const samples = Caption.STYLES.map(([k, name]) => {
    const b = button("", "", () => { S.style = k; changed(); }), text = el("span", "sample");
    b.dataset.style = k; b.append(el("span", "hint", name), text); $("postStyles").append(b);
    return [k, text];
  });
  const rows = Caption.FACTS.map(([k, name]) => {
    const row = el("div", "row fact"), lab = el("label", "", name), inp = el("input"), sw = el("label", "switch"), on = el("input");
    inp.type = "text"; inp.id = lab.htmlFor = "post-" + k; inp.maxLength = 40; inp.autocomplete = "off"; inp.placeholder = "não consta";
    on.type = "checkbox"; on.id = `post-${k}-on`; on.setAttribute("aria-label", name + " no texto"); sw.title = "Pôr no texto"; sw.append(on);
    inp.addEventListener("input", () => {
      const v = inp.value.trim();
      if (v && v !== found[k]) post.facts[k] = v; else delete post.facts[k];
      changed();
    });
    inp.addEventListener("blur", () => { inp.value = value(k); });      // vazio volta ao que a câmera anotou
    on.addEventListener("change", () => { S.show[k] = on.checked; changed(); });
    row.append(lab, inp, sw); $("postFacts").append(row);
    return () => { on.checked = S.show[k]; row.classList.toggle("mute", !S.show[k]); if (document.activeElement !== inp) inp.value = value(k); };
  });
  const value = k => post.facts[k] || found[k];

  const text = () => Caption.build({ ...S, phrase: post.phrase, lines: Caption.FACTS.filter(([k]) => S.show[k]).map(([k]) => value(k)) });
  function draw() {
    const now = text(), first = post.phrase.trim().split("\n")[0] || "sua frase aqui";
    for (const [k, node] of samples) node.textContent = Caption.write(first, k, S.spaced);
    press($("postStyles").children, b => b.dataset.style === S.style);
    for (const f of rows) f();
    $("postText").textContent = now; $("btnPostCopy").disabled = !now;
    $("postTrouble").textContent = Caption.trouble(now, S.hashtags);
    clearTimeout(copied); $("btnPostCopy").textContent = "Copiar texto";
  }

  $("postPhrase").addEventListener("input", () => { post.phrase = $("postPhrase").value; changed(); });
  $("postTags").addEventListener("input", () => { S.hashtags = $("postTags").value; changed(); });
  $("postSpaced").addEventListener("change", () => { S.spaced = $("postSpaced").checked; changed(); });
  $("btnPostCopy").addEventListener("click", async () => {
    try { await copy(text()); $("btnPostCopy").textContent = "Copiado!"; }
    catch (err) { console.error(err); $("postTrouble").textContent = "Não consegui copiar. Tente de novo."; return; }
    clearTimeout(copied); copied = setTimeout(() => { $("btnPostCopy").textContent = "Copiar texto"; }, 2000);
  });
  $("btnPostClose").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => { if (timer) save(); });

  return {
    open(photo) {
      const old = store.get() || {};
      Object.assign(S, old, { show: { ...S.show, ...old.show } });
      key = photo.key || photo.name; found = Caption.facts(photo.info);
      const { phrase = "", facts = {} } = (S.posts.find(p => p[0] === key) || [])[1] || {};
      post = { phrase, facts: { ...facts } };
      $("postPhrase").value = phrase; $("postTags").value = S.hashtags; $("postSpaced").checked = S.spaced;
      dlg.showModal(); draw(); $("postPhrase").focus();
      $("postStyles").querySelector("[aria-pressed=true]").scrollIntoView({ block: "nearest" });
    }
  };
}
