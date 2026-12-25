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
  "Preto e branco": {},
  "Limpo": { src: "chan" },

  /* ---------- estéticas ---------- */
  "Y2K": {
    src: "chan", contrast: 38, exposure: 0.1,
    curves: { r: [[0, 0], [1, 0.87]], g: [[0, 0], [1, 0.87]], b: [[0, 0], [1, 0.87]] },
    washOn: true, washTop: "#6f9dff", washEnd: "#ff7fd8", washForce: 76,
    lensOn: true, lensBend: 62, lensDark: 0,
    hazeOn: true, hazeForce: 55, hazeFrom: 45, hazeSize: 20, hazeTint: 30, hazeInk: "#b8d4ff",
    decoOn: true, decoKind: "spark", decoMany: 14, decoSize: 90, decoVary: 90, decoGlow: 55, decoForce: 100
  },
  "Frutiger Aero": {
    src: "chan", exposure: 0.2, contrast: 20, sat: 45,
    curves: { r: [[0, 0], [1, 0.87]], g: [[0, 0], [1, 0.87]], b: [[0, 0], [1, 0.87]] },
    washOn: true, washTop: "#1fa2ff", washEnd: "#7ee04a", washForce: 68,
    hazeOn: true, hazeForce: 50, hazeFrom: 35, hazeSize: 40, hazeTint: 25, hazeInk: "#d8fff4",
    decoOn: true, decoKind: "bubble", decoMany: 18, decoSize: 130, decoVary: 95, decoInk: "#c9f4ff", decoGlow: 12, decoForce: 95
  },
  "Frutiger Metro": {
    levels: 6, contrast: 20, mix: 88,
    curves: { r: [[0, 0.05], [0.45, 0.95], [0.75, 1], [1, 1]], g: [[0, 0.02], [0.4, 0.15], [0.7, 0.8], [1, 1]], b: [[0, 0.2], [0.35, 0.55], [0.6, 0.1], [1, 0.75]] },
    decoOn: true, decoKind: "ring", decoMany: 16, decoSize: 170, decoVary: 90, decoInk: "#ff3d9a", decoHues: 100, decoGlow: 0, decoForce: 88
  },
  "Dreamcore": {
    src: "chan", exposure: 0.1, contrast: 6, sat: 15,
    washOn: true, washTop: "#8298ff", washEnd: "#ff8fd0", washForce: 78,
    lensOn: true, lensBend: 0, lensDark: 45, lensInk: "white",
    hazeOn: true, hazeForce: 50, hazeFrom: 20, hazeSize: 46, hazeTint: 45, hazeInk: "#ffc4ea",
    decoOn: true, decoKind: "cloud", decoMany: 7, decoSize: 260, decoVary: 60, decoGlow: 20, decoForce: 80,
    lowOn: true, lowSize: 2, lowWay: "soft", lowCrush: 12
  },
  "Weirdcore": {
    src: "chan", contrast: 45, exposure: -0.1, sat: 55, noise: 10,
    washOn: true, washWay: "over", washTop: "#6f86a8", washEnd: "#8c9a4c", washForce: 55,
    decoOn: true, decoKind: "eye", decoMany: 5, decoSize: 130, decoVary: 60, decoGlow: 0, decoForce: 100,
    lowOn: true, lowSize: 4, lowWay: "hard", lowCrush: 52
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
    contrast: 22, mix: 85,
    curves: { r: [[0, 0.12], [0.35, 0.45], [0.65, 1], [1, 1]], g: [[0, 0.02], [0.4, 0.18], [0.75, 0.62], [1, 0.95]], b: [[0, 0.32], [0.4, 0.78], [0.7, 0.86], [1, 1]] },
    washOn: true, washWay: "over", washTop: "#5fd0ff", washEnd: "#ff6ac8", washForce: 50,
    hazeOn: true, hazeForce: 45, hazeFrom: 50, hazeSize: 26,
    vhsOn: true, vhsBleed: 12, vhsTrackPos: 88, vhsTrackH: 5, vhsTrackShift: 30, vhsDrop: 6,
    interOn: true, interLine: 2, interShift: 0, interDark: 18
  },
  "Synthwave": {
    contrast: 48,
    curves: { r: [[0, 0.03], [0.35, 0.2], [0.6, 0.95], [1, 1]], g: [[0, 0], [0.6, 0.08], [0.85, 0.55], [1, 0.9]], b: [[0, 0.14], [0.35, 0.55], [0.65, 0.6], [0.85, 0.35], [1, 0.55]] },
    lensOn: true, lensBend: 0, lensDark: 60,
    hazeOn: true, hazeForce: 80, hazeFrom: 50, hazeSize: 34, hazeTint: 40, hazeInk: "#ff3fa8",
    splitOn: true, splitDist: 4,
    interOn: true, interLine: 2, interShift: 0, interDark: 26
  },
  "Webcore": {
    src: "chan", contrast: 25, sat: 40,
    washOn: true, washWay: "over", washTop: "#4a6cff", washEnd: "#4fe0c0", washForce: 45,
    decoOn: true, decoKind: "star", decoMany: 14, decoSize: 90, decoVary: 60, decoInk: "#ffe92e", decoHues: 100, decoGlow: 0, decoForce: 100,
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
    hazeOn: true, hazeForce: 45, hazeFrom: 60, hazeSize: 18, hazeTint: 30, hazeInk: "#b8d4ff",
    decoOn: true, decoKind: "spark", decoMany: 7, decoSize: 110, decoVary: 80, decoGlow: 45, decoForce: 100
  },
  "Cybersigilism": {
    contrast: 60, noise: 14, grain: 1,
    curves: { r: [[0, 0], [0.3, 0.02], [0.75, 0.7], [1, 1]], g: [[0, 0], [0.3, 0.02], [0.75, 0.68], [1, 1]], b: [[0, 0.02], [0.3, 0.05], [0.75, 0.76], [1, 1]] },
    lensOn: true, lensBend: 0, lensDark: 75,
    hazeOn: true, hazeForce: 60, hazeFrom: 45, hazeSize: 40, hazeTint: 70, hazeInk: "#a03cff",
    decoOn: true, decoKind: "cross", decoMany: 5, decoSize: 170, decoVary: 70, decoInk: "#d8d8e6", decoGlow: 40, decoForce: 90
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
    curves: { r: [[0, 0], [0.24, 0], [0.26, 1], [0.6, 1], [0.76, 0.1], [1, 1]], g: [[0, 0], [0.26, 0.1], [0.5, 0.1], [0.55, 0.9], [1, 1]], b: [[0, 0.05], [0.25, 0.6], [0.5, 0.65], [0.55, 0.1], [0.76, 1], [1, 1]] },
    decoOn: true, decoKind: "star", decoMany: 20, decoSize: 90, decoVary: 80, decoInk: "#25e6ff", decoHues: 100, decoGlow: 0, decoForce: 100
  },
  "Grunge": {
    src: "chan", contrast: 46, exposure: -0.15, sat: -62, noise: 34, grain: 2,
    washOn: true, washTop: "#8f9a78", washEnd: "#7a5a3c", washForce: 48,
    lensOn: true, lensBend: 0, lensDark: 78
  },
  "Fairycore": {
    src: "chan", exposure: 0.05, contrast: 14, sat: 18,
    washOn: true, washTop: "#ffd77a", washEnd: "#58b86c", washForce: 68,
    lensOn: true, lensBend: 0, lensDark: 35, lensInk: "white",
    hazeOn: true, hazeForce: 50, hazeFrom: 25, hazeSize: 40, hazeTint: 40, hazeInk: "#fff0b8",
    decoOn: true, decoKind: "light", decoMany: 34, decoSize: 80, decoVary: 95, decoInk: "#fff3b0", decoGlow: 45, decoForce: 80
  },
  "Lovecore": {
    contrast: 16, mix: 80,
    curves: { r: [[0, 0.25], [0.4, 0.9], [1, 1]], g: [[0, 0.02], [0.5, 0.35], [1, 0.92]], b: [[0, 0.12], [0.5, 0.55], [1, 0.95]] },
    hazeOn: true, hazeForce: 60, hazeFrom: 30, hazeSize: 34, hazeTint: 50, hazeInk: "#ff8fc4",
    decoOn: true, decoKind: "heart", decoMany: 16, decoSize: 90, decoVary: 85, decoInk: "#ff2f6e", decoHues: 12, decoGlow: 30, decoForce: 92
  }
};
const FIRST_AESTHETIC = "Y2K";                // daqui para a frente, a lista mostra o segundo grupo
// nomes que mudaram na 1.1.0; as edições guardadas antes ainda usam os antigos
const RENAMED_PRESETS = { "Torres": "Neon", "Guindastes": "Ácido", "Galhos": "Chuva" };

if (typeof module !== "undefined") module.exports = BUILTIN_PRESETS;
