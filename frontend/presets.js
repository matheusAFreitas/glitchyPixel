"use strict";
/* Predefinições que vêm com o app, em dois grupos: os glitches e as estéticas da internet,
   com a cara dos edits de cada uma. Cada predefinição só lista o que difere de Engine.BASE.
   Os pontos das curvas são pares [brilho de entrada, saída], de 0 a 1. */
const BUILTIN_PRESETS = {
  "Térmico": {
    contrast: 10, noise: 14, syncOn: true, lineProb: 6, lineShift: 50, lineBand: 3, chan: 2,
    curves: {
      r: [[0, 0], [0.42, 0], [0.5, 1], [1, 1]],
      g: [[0, 0], [0.22, 0], [0.3, 1], [0.62, 1], [0.7, 0.1], [0.9, 0.2], [1, 0.9]],
      b: [[0, 0], [0.06, 0], [0.12, 1], [0.22, 1], [0.3, 0], [0.62, 0], [0.7, 1], [1, 1]]
    }
  },
  "Neon": {
    contrast: 25, noise: 8,
    curves: {
      r: [[0, 0], [0.5, 0], [0.56, 1], [1, 1]],
      g: [[0, 0], [0.1, 0], [0.13, 0.9], [0.16, 0], [1, 0]],
      b: [[0, 0], [0.16, 0], [0.2, 1], [1, 1]]
    }
  },
  "Ácido": {
    noise: 42, noiseColor: true,
    curves: {
      r: [[0, 0], [0.3, 0.1], [0.42, 0.6], [0.7, 0.75], [0.85, 1], [1, 1]],
      g: [[0, 0], [0.06, 0], [0.12, 1], [0.3, 1], [0.42, 0], [0.7, 0], [0.85, 0.55], [1, 0.4]],
      b: [[0, 0], [0.3, 0.05], [0.42, 0.7], [0.7, 0.6], [0.85, 0.15], [1, 0.4]]
    }
  },
  "Chuva": {
    contrast: 15, noise: 10, smearOn: true, smearDensity: 60, smearStart: 58, smearJitter: 35, smearBand: 2,
    curves: {
      r: [[0, 0], [0.15, 0], [0.3, 1], [0.55, 0.2], [0.75, 1], [1, 1]],
      g: [[0, 0], [0.35, 0], [0.5, 0.9], [0.62, 0], [0.8, 0], [0.9, 1], [1, 1]],
      b: [[0, 0], [0.08, 0], [0.2, 1], [0.45, 1], [0.55, 0.2], [0.7, 1], [1, 1]]
    }
  },
  "Derretido": {
    contrast: 20, noise: 6,
    sortOn: true, sortDir: "down", sortLo: 30, sortHi: 95, sortMax: 260,
    moshOn: true, moshAmt: 70, moshBlock: 16, moshTurb: 5,
    blocksOn: true, blocksDensity: 4, blocksSize: 28, blocksShift: 160,
    curves: {
      r: [[0, 0], [0.2, 0.9], [0.4, 0.1], [0.65, 1], [1, 1]],
      g: [[0, 0], [0.3, 0], [0.5, 0.8], [0.7, 0.1], [1, 0.9]],
      b: [[0, 0.15], [0.15, 0.2], [0.35, 1], [0.6, 0.3], [0.85, 1], [1, 0.8]]
    }
  },
  "Fita velha": {
    src: "chan", contrast: 12, noise: 16, grain: 2,
    vhsOn: true, vhsBleed: 14, vhsTrackPos: 84, vhsTrackH: 9, vhsTrackShift: 55, vhsDrop: 18,
    interOn: true, interLine: 1, interShift: 3, interDark: 30,
    syncOn: true, lineProb: 4, lineShift: 30, lineBand: 2, chan: 3,
    curves: {
      r: [[0, 0.06], [0.5, 0.56], [1, 0.96]],
      g: [[0, 0.03], [0.5, 0.48], [1, 0.9]],
      b: [[0, 0.1], [0.5, 0.52], [1, 0.84]]
    }
  },
  // o medidor de exposição do Expert RAW
  "Cor falsa": { src: "chan", falseOn: true },
  // a câmera de brinquedo do ACE, com os fios mexidos por ele
  "Circuit bending": { src: "chan", bendOn: true },
  // medidas nos vídeos dela: o defeito puro, e com um efeito de cor da própria câmera por cima
  "Gambiarra": { src: "chan", bendOn: true, bendRings: 8, bendDark: 100, bendSize: 3, bendNoise: 35, bendLines: 0 },
  "Gambiarra verde": { src: "chan", bendOn: true, bendWire: "cut", bendRings: 8, bendSize: 3, bendNoise: 25, bendLines: 0 },
  "Preto e branco": {},
  "Limpo": { src: "chan" },

  /* ---------- estéticas ---------- */
  "Y2K": {
    src: "chan", contrast: 42, exposure: 0.15,
    curves: { r: [[0, 0], [1, 0.9]], g: [[0, 0.01], [1, 0.94]], b: [[0, 0.06], [1, 1]] },
    washOn: true, washTop: "#a9c4ff", washEnd: "#2f6bff", washForce: 78,
    lensOn: true, lensBend: 70, lensDark: 0,
    hazeOn: true, hazeForce: 60, hazeFrom: 45, hazeSize: 20, hazeTint: 35, hazeInk: "#b8d4ff"
  },
  "Frutiger Aero": {
    src: "chan", contrast: 30, sat: 35,
    skyOn: true, skyTop: "#0b52d6", skyEnd: "#a9e2ff", skyClouds: 60, skySun: "sun", skyX: 22, skyY: 10,
    waterOn: true, waterAt: 74, waterInk: "#0aa0e8", waterForce: 85, waterLight: 50, waterWave: 50
  },
  "Frutiger Metro": {
    src: "chan", contrast: 42, exposure: 0.1, sat: 35,
    skyOn: true, skyTop: "#00a6f0", skyEnd: "#c4f000", skyClouds: 0, skySun: "none",
    washOn: true, washWay: "over", washTop: "#ff3d9a", washEnd: "#ffb400", washAngle: 90, washForce: 45
  },
  "Dreamcore": {
    src: "chan", exposure: 0.05, contrast: 14, sat: 30,
    skyOn: true, skyTop: "#7f8dff", skyEnd: "#ffc4e6", skyClouds: 85, skySun: "none",
    washOn: true, washTop: "#8f8bff", washEnd: "#ff7fc8", washForce: 58,
    lensOn: true, lensBend: 0, lensDark: 40, lensInk: "white",
    hazeOn: true, hazeForce: 40, hazeFrom: 25, hazeSize: 46, hazeTint: 40, hazeInk: "#ffc4ea",
    lowOn: true, lowSize: 2, lowWay: "soft", lowCrush: 10
  },
  "Weirdcore": {
    src: "chan", contrast: 45, sat: 55, noise: 8,
    skyOn: true, skyTop: "#3f7fc4", skyEnd: "#cfe2ea", skyClouds: 70, skySun: "none",
    washOn: true, washWay: "over", washTop: "#8f9aa8", washEnd: "#8c9a4c", washForce: 50,
    lowOn: true, lowSize: 4, lowWay: "hard", lowCrush: 50
  },
  "Liminal Space": {
    src: "chan", contrast: -8, exposure: 0.1, sat: -25, noise: 9,
    washOn: true, washTop: "#d9d27a", washEnd: "#7f8f5a", washForce: 55,
    lensOn: true, lensBend: 30, lensDark: 55,
    hazeOn: true, hazeForce: 45, hazeFrom: 55, hazeSize: 30, hazeTint: 40, hazeInk: "#fff6b0",
    lowOn: true, lowSize: 3, lowWay: "soft", lowCrush: 26
  },
  "Digicam": {
    src: "chan", contrast: 34, exposure: 0.2, sat: 28, noise: 12, noiseColor: true,
    curves: { r: [[0, 0.02], [0.5, 0.5], [1, 1]], g: [[0, 0.03], [0.5, 0.52], [1, 1]], b: [[0, 0.1], [0.5, 0.56], [1, 0.96]] },
    lensOn: true, lensBend: 0, lensDark: 45,
    hazeOn: true, hazeForce: 40, hazeFrom: 70, hazeSize: 14,
    lowOn: true, lowSize: 2, lowWay: "soft", lowCrush: 20
  },
  "Vaporwave": {
    contrast: 25, mix: 80,
    curves: { r: [[0, 0.16], [0.35, 0.5], [0.65, 0.95], [1, 1]], g: [[0, 0.04], [0.4, 0.22], [0.75, 0.66], [1, 0.95]], b: [[0, 0.36], [0.4, 0.75], [0.7, 0.86], [1, 1]] },
    skyOn: true, skyTop: "#3fc6ee", skyEnd: "#ff8fd2", skyClouds: 28, skySun: "lines", skyX: 50, skyY: 24,
    waterOn: true, waterAt: 72, waterInk: "#22c3c9", waterForce: 75, waterLight: 45, waterWave: 35,
    hazeOn: true, hazeForce: 35, hazeFrom: 55, hazeSize: 26, hazeTint: 40, hazeInk: "#ffb0e4",
    vhsOn: true, vhsBleed: 10, vhsTrackPos: 90, vhsTrackH: 4, vhsTrackShift: 30, vhsDrop: 5,
    interOn: true, interLine: 2, interShift: 0, interDark: 16
  },
  "Synthwave": {
    contrast: 48, exposure: -0.2,
    curves: { r: [[0, 0.02], [0.4, 0.16], [0.75, 0.75], [1, 1]], g: [[0, 0], [0.6, 0.05], [0.85, 0.3], [1, 0.8]], b: [[0, 0.1], [0.4, 0.42], [0.75, 0.75], [1, 1]] },
    skyOn: true, skyTop: "#1c0a5c", skyEnd: "#ff5fb0", skyClouds: 12, skySun: "lines", skyX: 50, skyY: 25,
    waterOn: true, waterAt: 76, waterInk: "#5a1fd0", waterForce: 80, waterLight: 35, waterWave: 25,
    hazeOn: true, hazeForce: 65, hazeFrom: 50, hazeSize: 34, hazeTint: 40, hazeInk: "#ff3fa8",
    interOn: true, interLine: 2, interShift: 0, interDark: 24
  },
  "Webcore": {
    src: "chan", contrast: 32, sat: 40,
    skyOn: true, skyTop: "#1f5fd8", skyEnd: "#9fd4ff", skyClouds: 75, skySun: "none",
    ditherOn: true, ditherInk: "photo", ditherTones: 5, ditherWay: "grid", ditherSize: 3
  },
  "Cybercore": {
    contrast: 42, noise: 6,
    curves: { r: [[0, 0], [0.6, 0.02], [0.85, 0.35], [1, 0.9]], g: [[0, 0.01], [0.4, 0.2], [0.75, 0.8], [1, 1]], b: [[0, 0.06], [0.4, 0.5], [0.7, 0.95], [1, 1]] },
    syncOn: true, lineProb: 7, lineShift: 60, lineBand: 10, chan: 3,
    hazeOn: true, hazeForce: 65, hazeFrom: 45, hazeSize: 22, hazeTint: 30, hazeInk: "#25f4ff",
    interOn: true, interLine: 2, interShift: 0, interDark: 38
  },
  "Chromecore": {
    contrast: 35,
    curves: { r: [[0, 0.02], [0.2, 0.75], [0.36, 0.1], [0.58, 0.95], [0.72, 0.3], [1, 1]], g: [[0, 0.03], [0.2, 0.79], [0.36, 0.13], [0.58, 0.97], [0.72, 0.35], [1, 1]], b: [[0, 0.08], [0.2, 0.9], [0.36, 0.24], [0.58, 1], [0.72, 0.5], [1, 1]] },
    interp: "smooth",
    hazeOn: true, hazeForce: 45, hazeFrom: 60, hazeSize: 18, hazeTint: 30, hazeInk: "#b8d4ff"
  },
  "Cybersigilism": {
    contrast: 60, noise: 14, grain: 1,
    curves: { r: [[0, 0], [0.3, 0.02], [0.75, 0.7], [1, 1]], g: [[0, 0], [0.3, 0.02], [0.75, 0.68], [1, 1]], b: [[0, 0.02], [0.3, 0.05], [0.75, 0.76], [1, 1]] },
    lensOn: true, lensBend: 0, lensDark: 75,
    hazeOn: true, hazeForce: 60, hazeFrom: 45, hazeSize: 40, hazeTint: 70, hazeInk: "#a03cff"
  },
  "Breakcore": {
    src: "chan", contrast: 50, exposure: -0.2, sat: 60, noise: 14,
    washOn: true, washWay: "over", washTop: "#ff5fae", washEnd: "#5f7dff", washForce: 55,
    blocksOn: true, blocksDensity: 7, blocksSize: 34, blocksShift: 180,
    syncOn: true, lineProb: 14, lineShift: 110, lineBand: 14, chan: 6,
    lowOn: true, lowSize: 3, lowWay: "hard", lowCrush: 45
  },
  "Scenecore": {
    contrast: 40, levels: 5,
    curves: { r: [[0, 0], [0.24, 0], [0.26, 1], [0.6, 1], [0.76, 0.1], [1, 1]], g: [[0, 0], [0.26, 0.1], [0.5, 0.1], [0.55, 0.9], [1, 1]], b: [[0, 0.05], [0.25, 0.6], [0.5, 0.65], [0.55, 0.1], [0.76, 1], [1, 1]] }
  },
  "Grunge": {
    src: "chan", contrast: 46, exposure: -0.15, sat: -62, noise: 34, grain: 2,
    washOn: true, washTop: "#8f9a78", washEnd: "#7a5a3c", washForce: 48,
    lensOn: true, lensBend: 0, lensDark: 78
  },
  "Fairycore": {
    src: "chan", exposure: 0.05, contrast: 18, sat: 22,
    washOn: true, washTop: "#ffd77a", washEnd: "#58b86c", washForce: 60,
    lensOn: true, lensBend: 0, lensDark: 30, lensInk: "white",
    hazeOn: true, hazeForce: 45, hazeFrom: 30, hazeSize: 40, hazeTint: 40, hazeInk: "#fff0b8"
  },
  "Lovecore": {
    contrast: 22, mix: 85,
    curves: { r: [[0, 0.22], [0.4, 0.88], [1, 1]], g: [[0, 0.02], [0.5, 0.32], [1, 0.9]], b: [[0, 0.1], [0.5, 0.52], [1, 0.94]] },
    hazeOn: true, hazeForce: 50, hazeFrom: 35, hazeSize: 34, hazeTint: 50, hazeInk: "#ff8fc4"
  }
};
/* Os enfeites de uma estética vão numa camada só deles, em cima: assim a baixa resolução, o
   ruído e as cores do resto do visual não estragam o desenho. Aqui, também só o que difere de
   uma camada limpa. */
const PRESET_EXTRAS = {
  "Y2K": { decoOn: true, decoKind: "glint", decoMany: 8, decoSize: 420, decoVary: 75, decoInk: "#cfe4ff", decoGlow: 40, decoForce: 100 },
  "Frutiger Aero": { decoOn: true, decoKind: "glass", decoMany: 16, decoSize: 210, decoVary: 90, decoForce: 100 },
  "Frutiger Metro": { decoOn: true, decoKind: "ribbon", decoMany: 34, decoSize: 260, decoVary: 80, decoInk: "#ff3d9a", decoHues: 100, decoGlow: 30, decoForce: 100 },
  "Dreamcore": { decoOn: true, decoKind: "glint", decoMany: 10, decoSize: 260, decoVary: 80, decoInk: "#ffe0f6", decoGlow: 70, decoForce: 90 },
  "Weirdcore": { decoOn: true, decoKind: "gaze", decoMany: 3, decoSize: 440, decoVary: 80, decoInk: "#6f8fae", decoForce: 100 },
  "Chromecore": { decoOn: true, decoKind: "glint", decoMany: 7, decoSize: 380, decoVary: 70, decoInk: "#e4eeff", decoGlow: 40, decoForce: 100 },
  "Cybersigilism": { decoOn: true, decoKind: "sigil", decoMany: 1, decoSize: 700, decoVary: 50, decoInk: "#d8dcea", decoGlow: 45, decoForce: 100 },
  "Scenecore": { decoOn: true, decoKind: "stars", decoMany: 40, decoSize: 200, decoVary: 90, decoInk: "#ffffff", decoGlow: 10, decoForce: 100 },
  "Fairycore": { decoOn: true, decoKind: "bokeh", decoMany: 55, decoSize: 150, decoVary: 95, decoInk: "#ffe9a0", decoHues: 15, decoGlow: 40, decoForce: 100 },
  "Lovecore": { decoOn: true, decoKind: "hearts", decoMany: 40, decoSize: 200, decoVary: 90, decoInk: "#ffdce8", decoGlow: 15, decoForce: 100 }
};
const FIRST_AESTHETIC = "Y2K";                // daqui para a frente, a lista mostra o segundo grupo
// nomes que mudaram na 1.1.0; as edições guardadas antes ainda usam os antigos
const RENAMED_PRESETS = { "Torres": "Neon", "Guindastes": "Ácido", "Galhos": "Chuva" };

if (typeof module !== "undefined") module.exports = { BUILTIN_PRESETS, PRESET_EXTRAS, FIRST_AESTHETIC };
