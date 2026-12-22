"use strict";
/* glitchyPixel: o palco, onde a foto aparece. Cuida de ajustar ao espaço, ampliar
   com a roda do mouse e mover, e diz ao app em que ponto da foto o mouse está.
   tool(): a ferramenta que recebe o clique, { down(x, y, e), move(x, y, e), up() },
   ou null para o clique mover a foto. hover(x, y): o mouse passou por ali, ou
   saiu, com null. changed(): a foto mudou de tamanho ou lugar na tela. */
function makeStage({ box, canvas, tool, hover, changed }) {
  const PAD = 16, MAX = 24;
  let k = 1, cx = 0.5, cy = 0.5, fit = 1;    // ampliação além do ajuste, e o ponto da foto (0 a 1) que fica no centro
  let space = false, held = null;            // held: a ferramenta em uso ou { pan: [x, y] }

  function place() {
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    fit = Math.max(0.01, Math.min((W - 2 * PAD) / canvas.width, (H - 2 * PAD) / canvas.height));
    const w = canvas.width * fit * k, h = canvas.height * fit * k;
    const keep = (c, size, room) => (size <= room ? 0.5 : Math.min(1 - (room / 2 - PAD) / size, Math.max((room / 2 - PAD) / size, c)));
    cx = keep(cx, w, W); cy = keep(cy, h, H);
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    canvas.style.transform = `translate(${W / 2 - cx * w}px, ${H / 2 - cy * h}px)`;
    canvas.classList.toggle("big", fit * k * (window.devicePixelRatio || 1) >= 2);
    box.classList.toggle("loose", k > 1);
    changed();
  }
  const at = e => { const r = canvas.getBoundingClientRect(), s = fit * k; return [(e.clientX - r.left) / s, (e.clientY - r.top) / s]; };

  // amplia deixando parado o ponto da foto que está debaixo de `e`, ou no centro
  function zoom(to, e) {
    const was = k, r = box.getBoundingClientRect();
    const dx = e ? e.clientX - r.left - r.width / 2 : 0, dy = e ? e.clientY - r.top - r.height / 2 : 0;
    k = Math.min(MAX, Math.max(1, to));
    const w = canvas.width * fit, h = canvas.height * fit;
    cx += dx / (w * was) - dx / (w * k); cy += dy / (h * was) - dy / (h * k);
    place();
  }
  function reset() { k = 1; cx = cy = 0.5; place(); }

  box.addEventListener("wheel", e => { e.preventDefault(); zoom(k * Math.pow(2, -e.deltaY / (e.ctrlKey ? 120 : 400)), e); }, { passive: false });
  box.addEventListener("dblclick", e => { if (!tool()) zoom(k > 1 ? 1 : 3, e); });

  function cursor() { box.classList.toggle("hand", space || !tool()); box.classList.toggle("holding", !!(held && held.pan)); }
  box.addEventListener("pointerdown", e => {
    if (held || e.button > 1) return;
    const t = e.button === 0 && !space ? tool() : null;
    box.setPointerCapture(e.pointerId);
    held = t || { pan: [e.clientX, e.clientY] };
    if (t) t.down(...at(e), e);
    cursor();
  });
  box.addEventListener("pointermove", e => {
    hover(...at(e), e);
    if (!held) return;
    if (!held.pan) { for (const p of e.getCoalescedEvents?.() || [e]) held.move(...at(p), p); return; }
    cx -= (e.clientX - held.pan[0]) / (canvas.width * fit * k); cy -= (e.clientY - held.pan[1]) / (canvas.height * fit * k);
    held.pan = [e.clientX, e.clientY]; place();
  });
  const release = () => { if (held && held.up) held.up(); held = null; cursor(); };
  for (const ev of ["pointerup", "pointercancel"]) box.addEventListener(ev, release);
  box.addEventListener("pointerleave", () => hover(null));
  new ResizeObserver(place).observe(box);

  return {
    place, reset, cursor,
    zoom: by => zoom(k * by),
    hand(on) { space = on; cursor(); },
    get busy() { return !!held; },
    get scale() { return fit * k; },          // px da tela por px da pré-visualização
    get zoomed() { return k; }
  };
}
