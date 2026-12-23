"use strict";
/* Faz as contas das camadas fora da tela, para os controles não travarem
   enquanto a imagem é refeita. Recebe { n, job } e responde { n, result },
   { n, error } ou, no meio de uma exportação, { n, step }. */
importScripts("develop.js", "engine.js", "contour.js", "mask.js", "lettering.js", "layers.js");

const handle = Layers.server();
self.onmessage = async ({ data: { n, job } }) => {
  try {
    const [result, transfer] = await handle(job, (i, of) => self.postMessage({ n, step: [i, of] }));
    self.postMessage({ n, result }, transfer);
  } catch (e) { self.postMessage({ n, error: String((e && e.message) || e) }); }
};
