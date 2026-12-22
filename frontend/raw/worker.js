"use strict";
/* Abre o RAW fora da tela principal. Dois pedidos:
   { file, long }        versão reduzida para a pré-visualização, em 16 bits lineares
   { file, D, preview }  a foto inteira já revelada, em RGBA de 8 bits, para exportar */
importScripts("libraw.js", "../develop.js");

async function decode(file, half) {
  const wasm = await fetch("libraw.wasm");
  if (!wasm.ok) throw new Error("libraw.wasm: " + wasm.status);
  const m = await createLibRaw({ wasmBinary: await wasm.arrayBuffer() });
  const bytes = new Uint8Array(await file.arrayBuffer()), p = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, p);
  const err = m._raw_open(p, bytes.length, half ? 1 : 0);
  if (err) throw new Error(m.UTF8ToString(m._raw_error(err)));
  const f = Array.from(new Float32Array(m.HEAPU8.buffer, m._raw_info(), 16));
  const w = f[12], h = f[13], CHUNK = 64, buf = m._malloc(w * CHUNK * 6);
  // entrega a foto em faixas de linhas, sem guardar outra cópia inteira
  const strips = fn => {
    for (let y = 0; y < h; y += CHUNK) {
      const n = Math.min(CHUNK, h - y);
      m._raw_rows(y, n, buf);
      fn(new Uint16Array(m.HEAPU8.buffer, buf, w * n * 3), y, n);
    }
  };
  return { m, w, h, strips, clip: f.slice(0, 3), matrix: f.slice(3, 12), fullW: f[14], fullH: f[15] };
}

function reduce(raw, long) {
  const { w, h, fullW, fullH } = raw, k = Math.min(1, long / Math.max(fullW, fullH));
  const pw = Math.min(w, Math.max(1, Math.round(fullW * k))), ph = Math.min(h, Math.max(1, Math.round(fullH * k)));
  const sum = new Float64Array(pw * ph * 3), cnt = new Uint32Array(pw * ph), lin = new Uint16Array(pw * ph * 3);
  const col = new Uint32Array(w); for (let x = 0; x < w; x++) col[x] = Math.floor((x * pw) / w);
  raw.strips((px, y0, n) => {
    for (let y = 0, q = 0; y < n; y++) {
      const row = Math.floor(((y0 + y) * ph) / h) * pw;
      for (let x = 0; x < w; x++, q += 3) {
        const i = row + col[x], o = i * 3;
        sum[o] += px[q]; sum[o + 1] += px[q + 1]; sum[o + 2] += px[q + 2]; cnt[i]++;
      }
    }
  });
  for (let i = 0; i < cnt.length; i++) for (let c = 0; c < 3; c++) lin[i * 3 + c] = sum[i * 3 + c] / cnt[i] + 0.5;
  return { lin, w: pw, h: ph };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.preview) {
      const raw = await decode(data.file, false), out = new Uint8ClampedArray(raw.w * raw.h * 4);
      const row = Develop.renderer(data.preview, data.D, raw.w, raw.h);
      raw.strips((px, y0, n) => { for (let y = 0; y < n; y++) row(px, y * raw.w * 3, y0 + y, out, (y0 + y) * raw.w * 4); });
      self.postMessage({ data: out, w: raw.w, h: raw.h }, [out.buffer]);
      return;
    }
    const raw = await decode(data.file, true), { m, clip, matrix, fullW, fullH } = raw, small = reduce(raw, data.long);
    const len = m._raw_thumb(), at = len && m._raw_thumb_data();
    self.postMessage({ ...small, clip, matrix, fullW, fullH, model: m.UTF8ToString(m._raw_model()),
      thumb: len ? m.HEAPU8.slice(at, at + len) : null }, [small.lin.buffer]);
  } catch (e) { self.postMessage({ error: String((e && e.message) || e) }); }
};
