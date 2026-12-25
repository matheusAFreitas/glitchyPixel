"use strict";
/* glitchyPixel: o palco, onde a foto aparece. Cuida de ajustar ao espaço, ampliar
   com a roda do mouse e mover, e diz ao app em que ponto da foto o mouse está.
   main e twin: os quadros { node, canvas } do resultado e da foto original. O
   segundo só aparece com split(true), ao lado do primeiro e no mesmo lugar da foto.
   tool(): a ferramenta que recebe o clique, { down(x, y, e), move(x, y, e), up() },
   ou null para o clique mover a foto. hover(x, y): o mouse passou por ali, ou
   saiu, com null. clicked(x, y): um clique sem ferramenta, que não moveu a foto.
   wheel(e): a roda girou; true se o app já usou o giro, e a foto não amplia.
   changed(): a foto mudou de tamanho ou lugar na tela. */
function makeStage({ box, main, twin, tool, hover, clicked, wheel, changed }) {
  const PAD = 16, MAX = 24;
  let k = 1, cx = 0.5, cy = 0.5, fit = 1;    // ampliação além do ajuste, e o ponto da foto (0 a 1) que fica no centro
  let panes = [main], ox = 0, oy = 0;        // os quadros na tela, da esquerda para a direita, e onde o corte começa na foto
  let space = false, held = null;            // held: a ferramenta em uso ou { pan: [x, y] }, e o quadro em que o clique foi

  function place() {
    const W = box.clientWidth / panes.length, H = box.clientHeight, { canvas } = main;
    if (!W || !H) return;
    fit = Math.max(0.01, Math.min((W - 2 * PAD) / canvas.width, (H - 2 * PAD) / canvas.height));
    const w = canvas.width * fit * k, h = canvas.height * fit * k;
    const keep = (c, size, room) => (size <= room ? 0.5 : Math.min(1 - (room / 2 - PAD) / size, Math.max((room / 2 - PAD) / size, c)));
    cx = keep(cx, w, W); cy = keep(cy, h, H);
    panes.forEach((p, i) => {
      p.x = i * W + W / 2 - cx * w; p.y = H / 2 - cy * h;
      p.node.style.left = i * W + "px"; p.node.style.width = W + "px";
      p.canvas.style.width = w + "px"; p.canvas.style.height = h + "px";
      p.canvas.style.transform = `translate(${p.x - i * W}px, ${p.y}px)`;
      // o canto da foto que está à vista, para o nome do quadro
      p.node.style.setProperty("--x", Math.max(0, p.x - i * W) + "px"); p.node.style.setProperty("--y", Math.max(0, p.y) + "px");
      p.canvas.classList.toggle("big", fit * k * (window.devicePixelRatio || 1) >= 2);
    });
    box.classList.toggle("loose", k > 1);
    changed();
  }
  const under = e => panes.findLast(p => e.clientX >= p.node.getBoundingClientRect().left) || panes[0];
  const at = (e, pane = under(e)) => { const r = box.getBoundingClientRect(), s = fit * k; return [(e.clientX - r.left - pane.x) / s + ox, (e.clientY - r.top - pane.y) / s + oy]; };

  // amplia deixando parado o ponto da foto que está debaixo de `e`, ou no centro
  function zoom(to, e) {
    const was = k, r = e && under(e).node.getBoundingClientRect();
    const dx = e ? e.clientX - r.left - r.width / 2 : 0, dy = e ? e.clientY - r.top - r.height / 2 : 0;
    k = Math.min(MAX, Math.max(1, to));
    const w = main.canvas.width * fit, h = main.canvas.height * fit;
    cx += dx / (w * was) - dx / (w * k); cy += dy / (h * was) - dy / (h * k);
    place();
  }
  function reset() { k = 1; cx = cy = 0.5; place(); }

  box.addEventListener("wheel", e => { e.preventDefault(); if (!wheel(e)) zoom(k * Math.pow(2, -e.deltaY / (e.ctrlKey ? 120 : 400)), e); }, { passive: false });
  box.addEventListener("dblclick", e => { if (!tool()) zoom(k > 1 ? 1 : 3, e); });

  function cursor() { box.classList.toggle("hand", space || !tool()); box.classList.toggle("holding", !!(held && held.pan)); }
  box.addEventListener("pointerdown", e => {
    if (held || e.button > 1) return;
    const t = e.button === 0 && !space ? tool() : null, pane = under(e);
    box.setPointerCapture(e.pointerId);
    held = t ? { t, pane } : { pan: [e.clientX, e.clientY], pane, from: e.button === 0 && !space && [e.clientX, e.clientY], at: at(e, pane) };
    if (t) t.down(...at(e, pane), e);
    cursor();
  });
  const release = () => { const was = held; held = null; if (was && was.t && was.t.up) was.t.up(); if (was && was.from) clicked(...was.at); cursor(); };
  box.addEventListener("pointermove", e => {
    if (held && !e.buttons) release();      // o botão foi solto quando a janela não estava ouvindo
    hover(...at(e, held ? held.pane : undefined), e);
    if (!held) return;
    if (held.from && Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) > 3) held.from = null;
    if (held.t) { for (const p of e.getCoalescedEvents?.() || [e]) held.t.move(...at(p, held.pane), p); return; }
    cx -= (e.clientX - held.pan[0]) / (main.canvas.width * fit * k); cy -= (e.clientY - held.pan[1]) / (main.canvas.height * fit * k);
    held.pan = [e.clientX, e.clientY]; place();
  });
  for (const ev of ["pointerup", "pointercancel"]) box.addEventListener(ev, release);
  box.addEventListener("pointerleave", () => hover(null));
  new ResizeObserver(place).observe(box);

  return {
    place, reset, cursor,
    zoom: by => zoom(k * by),
    hand(on) { space = on; cursor(); },
    split(on) { if (twin.node.hidden !== on) return; panes = on ? [twin, main] : [main]; twin.node.hidden = !on; place(); },
    // o canvas mostra a foto a partir deste ponto dela; as posições ditas ao app são sempre da foto
    origin(x, y) { ox = x; oy = y; },
    // onde um ponto da foto está na tela, em cada quadro, e entre que laterais o quadro fica
    spots(x, y) { const s = fit * k, W = box.clientWidth / panes.length; return panes.map((p, i) => ({ x: p.x + (x - ox) * s, y: p.y + (y - oy) * s, left: i * W, right: (i + 1) * W })); },
    get busy() { return !!held; },
    get scale() { return fit * k; },          // px da tela por px da pré-visualização
    get zoomed() { return k; }
  };
}
