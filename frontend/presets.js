"use strict";
/* Predefinições que vêm com o app. Cada uma só lista o que difere de Engine.BASE.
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
  "Limpo": { src: "chan" }
};
// nomes que mudaram na 1.1.0; as edições guardadas antes ainda usam os antigos
const RENAMED_PRESETS = { "Torres": "Neon", "Guindastes": "Ácido", "Galhos": "Chuva" };

if (typeof module !== "undefined") module.exports = BUILTIN_PRESETS;
