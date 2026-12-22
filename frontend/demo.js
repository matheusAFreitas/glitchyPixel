"use strict";
/* Cena de exemplo desenhada no próprio app, para ele não abrir vazio:
   céu de fim de tarde, torres de transmissão, fios e galhos. */
function makeDemoScene() {
  const W = 1200, H = 800, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d"), rnd = Engine.mulberry32(11);
  let g = x.createLinearGradient(0, 0, 0, H);
  [[0, "#161c4a"], [0.35, "#252864"], [0.6, "#5b356e"], [0.78, "#c9603f"], [0.9, "#f2a24a"], [1, "#f7d08a"]].forEach(([p, col]) => g.addColorStop(p, col));
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  g = x.createRadialGradient(W * 0.28, H * 0.86, 0, W * 0.28, H * 0.86, 560);
  g.addColorStop(0, "rgba(255,240,200,.95)"); g.addColorStop(0.3, "rgba(255,180,100,.4)"); g.addColorStop(1, "rgba(255,160,90,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const cx = rnd() * W, cy = H * (0.14 + rnd() * 0.5), rx = 70 + rnd() * 190, a = 0.05 + rnd() * 0.12;
    x.save(); x.translate(cx, cy); x.scale(1, 0.3);
    g = x.createRadialGradient(0, 0, 0, 0, 0, rx);
    const col = cy / H > 0.42 ? "255,190,150" : "135,120,185";
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, 7); x.fill(); x.restore();
  }
  const ink = "#050508"; x.fillStyle = ink; x.strokeStyle = ink; x.lineCap = "round";
  x.beginPath(); x.moveTo(0, H);
  for (let i = 0; i <= W; i += 20) x.lineTo(i, H * 0.86 - Math.sin(i / 190) * 18 - Math.sin(i / 57 + 1) * 7 - i * 0.03);
  x.lineTo(W, H); x.fill();

  function pylon(cx, base, hg) {
    const ends = [], leg = t => hg * (0.16 - 0.12 * t);
    x.lineWidth = Math.max(1, hg / 130); x.beginPath();
    for (const sgn of [-1, 1]) { x.moveTo(cx + sgn * leg(0), base); x.lineTo(cx + sgn * leg(1), base - hg); }
    for (let k = 0; k < 9; k++) {
      const t0 = k / 9, t1 = (k + 1) / 9, s0 = k % 2 ? 1 : -1;
      x.moveTo(cx + s0 * leg(t0), base - hg * t0); x.lineTo(cx - s0 * leg(t1), base - hg * t1);
      x.moveTo(cx - leg(t1), base - hg * t1); x.lineTo(cx + leg(t1), base - hg * t1);
    }
    for (const [t, wd] of [[0.62, 0.36], [0.78, 0.3], [0.93, 0.22]]) {
      const yy = base - hg * t;
      x.moveTo(cx - hg * wd, yy); x.lineTo(cx + hg * wd, yy);
      x.moveTo(cx - hg * wd, yy); x.lineTo(cx - leg(t), yy - hg * 0.05);
      x.moveTo(cx + hg * wd, yy); x.lineTo(cx + leg(t), yy - hg * 0.05);
      ends.push([cx - hg * wd, yy + hg * 0.03], [cx + hg * wd, yy + hg * 0.03]);
    }
    x.stroke();
    return ends;
  }
  const A = pylon(250, H * 0.86, 330), B = pylon(690, H * 0.83, 470), C = pylon(1090, H * 0.8, 250);
  x.lineWidth = 1.3; x.beginPath();
  const wire = (p, q, sag) => { x.moveTo(p[0], p[1]); x.quadraticCurveTo((p[0] + q[0]) / 2, Math.max(p[1], q[1]) + sag, q[0], q[1]); };
  for (let k = 0; k < 6; k++) { wire(A[k], B[k], 60); wire(B[k], C[k], 45); wire([-40, A[k][1] + 30], A[k], 30); wire(C[k], [W + 40, C[k][1] + 20], 20); }
  x.stroke();

  function branch(px, py, ang, len, wid, depth) {
    const qx = px + Math.cos(ang) * len, qy = py + Math.sin(ang) * len;
    x.lineWidth = wid; x.beginPath(); x.moveTo(px, py); x.lineTo(qx, qy); x.stroke();
    if (depth <= 0 || wid < 0.5) return;
    const n = rnd() < 0.25 ? 3 : 2;
    for (let k = 0; k < n; k++) branch(qx, qy, ang + (rnd() - 0.5) * 1.15, len * (0.66 + rnd() * 0.14), wid * 0.68, depth - 1);
  }
  for (const [sx, ang, len] of [[1230, 2.5, 170], [1010, 2.1, 120], [1190, 2.9, 130]]) branch(sx, -20, ang, len, 9, 8);
  return c;
}
