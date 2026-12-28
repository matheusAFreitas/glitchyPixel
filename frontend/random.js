"use strict";
/* glitchyPixel: inventa uma predefinição, ou um estilo de texto. Funções puras, sem tocar
   na tela.

   Um visual tem duas partes: as curvas, que dizem que cor cada brilho vira, e os
   efeitos por cima delas. As trocas de cor caem onde a foto tem o que mostrar: num
   céu nublado, dentro da faixa estreita das nuvens. E cada ideia é experimentada
   numa foto pequena antes de valer: se sai apagada, quase igual à foto, ou se os
   efeitos somem com o que havia nela, vem outra. */
const Random = (() => {
  const SEEDS = Object.keys(Engine.BASE).filter(k => k.endsWith("Seed"));      // o sorteio próprio de cada efeito
  const GROUPS = 10, KINDS = 27;       // em quantos brilhos e em quantas cores os pontos são divididos na hora de comparar
  const entropy = (counts, n) => counts.reduce((bits, m) => (m ? bits - (m / n) * Math.log2(m / n) : bits), 0);

  /* ---------- a foto ----------
     at(canal, parte): o valor abaixo do qual fica essa parte dos pontos; o canal 3
     é o brilho. group: o brilho de cada ponto, em grupos do mesmo tamanho. */
  function study(data) {
    const n = data.length / 4, all = [0, 1, 2, 3].map(() => new Float32Array(n));
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      for (let c = 0; c < 3; c++) all[c][i] = data[o + c] / 255;
      all[3][i] = 0.2126 * all[0][i] + 0.7152 * all[1][i] + 0.0722 * all[2][i];
    }
    const luma = all[3].slice();
    for (const a of all) a.sort();
    const at = (c, part) => all[c][Math.min(n - 1, Math.max(0, Math.floor(part * n)))];
    const edges = Array.from({ length: GROUPS - 1 }, (_, i) => at(3, (i + 1) / GROUPS)), group = Uint8Array.from(luma, v => edges.filter(e => v > e).length);
    const size = new Float64Array(GROUPS);
    for (const g of group) size[g]++;
    return { data, at, group, bits: entropy(size, n) };
  }

  /* ---------- o resultado ---------- */
  // quantos bits a cor de um ponto ainda conta sobre o brilho que ele tinha: perto de 0, a foto sumiu
  function told({ group, bits }, out) {
    const both = new Float64Array(GROUPS * KINDS), kinds = new Float64Array(KINDS), n = group.length;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const k = ((out[o] * 3) >> 8) * 9 + ((out[o + 1] * 3) >> 8) * 3 + ((out[o + 2] * 3) >> 8);
      both[group[i] * KINDS + k]++; kinds[k]++;
    }
    return bits + entropy(kinds, n) - entropy(both, n);
  }
  /* As notas de um visual: cada uma passa de 1 quando ele está bom, e a pior é a que
     vale. plain é a foto só com as cores dele; out, com os efeitos também. */
  function rate(seen, plain, out) {
    const { data, bits } = seen, n = out.length / 4, sum = [0, 0, 0], square = [0, 0, 0], need = Math.min(0.95, bits * 0.3);
    let light = 0, changed = 0;
    for (let o = 0; o < out.length; o += 4) {
      let top = 0, far = 0;
      for (let c = 0; c < 3; c++) {
        const v = out[o + c] / 255;
        sum[c] += v; square[c] += v * v; top = Math.max(top, v); far = Math.max(far, Math.abs(data[o + c] / 255 - v));
      }
      light += top / n; if (far > 0.16) changed += 1 / n;
    }
    const contrast = Math.sqrt(sum.reduce((t, v, c) => t + square[c] / n - (v / n) ** 2, 0)), clean = told(seen, plain);
    return [clean / need, told(seen, out) / Math.max(need * 0.6, clean * 0.42), contrast / 0.4, light / 0.45, changed / 0.35];
  }

  /* ---------- os dados ---------- */
  function dice(rnd) {
    const chance = p => rnd() < p, between = (a, b) => a + rnd() * (b - a), whole = (a, b) => Math.floor(between(a, b + 1)), one = list => list[Math.floor(rnd() * list.length)];
    const spread = (a, b) => Math.round(a * Math.pow(b / a, rnd()));      // os valores pequenos saem tanto quanto os grandes
    function weighted(list) {
      let r = rnd() * list.reduce((sum, [p]) => sum + p, 0);
      return (list.find(([p]) => (r -= p) < 0) || list[list.length - 1])[1];
    }
    return { chance, between, whole, one, spread, weighted };
  }
  const hsv = (h, s, v) => [5, 3, 1].map(n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); });

  /* ---------- as ideias ---------- */
  function ideas(rnd, { at }) {
    const { chance, between, whole, one, spread, weighted } = dice(rnd);
    const mixed = list => list.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);

    /* n cores, quase sempre do escuro ao claro. Os tons combinam entre si e são
       puros, o que sobra de um sinal digital quebrado, e as vizinhas nunca se parecem. */
    const HUES = [[0, 0.5], [0, 0.33, 0.67], [0, 0.08, 0.5], [0, 0.17, 0.33], [0, 0.42, 0.58], [0, 0.25, 0.5, 0.75]];
    function colors(n) {
      const base = rnd(), hues = mixed(one(HUES)), digital = chance(0.5), list = [];
      let turn = 0, dark = false;            // uma cor escura por visual: com duas, ele fica encardido
      const pure = () => { const c = hsv((base + hues[turn++ % hues.length] + between(0.97, 1.03)) % 1, chance(0.75) ? 1 : between(0.6, 0.9), 1); return digital ? c.map(Math.round) : c; };
      const make = { pure, black: () => [0, 0, 0], white: () => [1, 1, 1], deep: () => { const k = between(0.2, 0.5); return pure().map(v => v * k); }, pale: () => { const k = between(0.25, 0.5); return pure().map(v => 1 - (1 - v) * k); } };
      const first = [[45, "black"], [30, "deep"], [25, "pure"]], middle = [[65, "pure"], [22, "deep"], [13, "black"]], last = [[60, "pure"], [25, "pale"], [15, "white"]];
      while (list.length < n) {
        const near = list[list.length - 1], kinds = (!near ? first : list.length === n - 1 ? last : middle).filter(([, k]) => !(dark && k === "deep"));
        let c, kind;
        for (let k = 0; k < 12; k++) { kind = weighted(kinds); c = make[kind](); if (!near || c.some((v, i) => Math.abs(v - near[i]) >= 0.5)) break; }
        dark = dark || kind === "deep"; list.push(c);
      }
      return chance(0.12) ? list.reverse() : list;
    }
    // os n - 1 lugares do canal c em que uma parte da foto acaba e a outra começa, todas de tamanho parecido
    function cuts(n, c) {
      const GAP = 0.025, parts = Array.from({ length: n }, () => 0.45 + rnd()), sum = parts.reduce((a, b) => a + b), list = [];
      let seen = 0;
      for (let i = 0; i < n - 1; i++) { seen += parts[i] / sum; list.push(Math.max(at(c, seen), i ? list[i - 1] + GAP : 0.02)); }
      return list.map((x, i) => Math.min(x, 0.97 - (n - 2 - i) * GAP));
    }
    // uma curva por canal, com os pontos sempre andando para a direita
    const rgb = f => Object.fromEntries(["r", "g", "b"].map((k, c) => {
      const pts = [];
      for (const [x, y] of f(c)) { const u = +Math.max(0, Math.min(1, x)).toFixed(3); if (!pts.length || u > pts[pts.length - 1][0]) pts.push([u, +y.toFixed(3)]); }
      return [k, pts];
    }));
    const HARD = 0.004;                      // meia largura de uma troca seca

    const LOOKS = {
      // faixas chapadas
      bands() {
        const list = colors(weighted([[15, 2], [35, 3], [30, 4], [20, 5]])), t = cuts(list.length, 3), soft = one([HARD, HARD * 2, HARD * 3, 0.03]);
        return { curves: rgb(c => [[0, list[0][c]], ...t.flatMap((x, i) => (list[i][c] === list[i + 1][c] ? [] : [[Math.max(HARD, x - soft), list[i][c]], [x + soft, list[i + 1][c]]])), [1, list[list.length - 1][c]]]) };
      },
      // uma cor passa para a outra aos poucos
      blend() {
        const list = colors(whole(3, 5)), t = [0, ...cuts(list.length - 1, 3), 1];
        return { interp: chance(0.3) ? "smooth" : "linear", curves: rgb(c => list.map((v, i) => [t[i], v[c]])) };
      },
      // cada pedaço do brilho sobe do escuro até a sua cor, e o seguinte recomeça
      ramps() {
        const list = colors(weighted([[40, 2], [40, 3], [20, 4]])), t = [0, ...cuts(list.length, 3), 1], low = between(0, 0.35);
        return { curves: rgb(c => list.flatMap((v, i) => [[t[i] + (i ? HARD : 0), v[c] * low], [t[i + 1] - (t[i + 1] < 1 ? HARD : 0), v[c]]])) };
      },
      // cada canal estoura e recomeça do zero, como quando o sensor perde um bit
      bits() {
        return { src: "chan", curves: rgb(c => {
          const n = weighted([[35, 1], [40, 2], [25, 3]]), t = [at(c, 0.01), ...cuts(n, c), at(c, 0.99)], [from, to] = chance(0.3) ? [1, 0] : [0, 1], pts = [[0, from]];
          for (let i = 0; i < n; i++) pts.push([t[i] + HARD, from], [Math.max(t[i + 1] - HARD, t[i] + HARD * 2), to]);
          return [...pts, [1, to]];
        }) };
      },
      // as cores da foto, com um ou mais canais virados do avesso, cortados ou dobrados
      channels() {
        const inside = (c, a, b) => Math.max(0.05, Math.min(0.95, at(c, between(a, b))));
        const strong = [
          () => [[0, 1], [1, 0]],
          c => { const x = inside(c, 0.3, 0.7); return [[0, 0], [x - 0.02, 0], [x + 0.02, 1], [1, 1]]; },
          c => [[0, 0], [inside(c, 0.35, 0.65), 1], [1, 0]]
        ];
        const stretch = c => { const a = inside(c, 0.05, 0.05); return [[0, 0], [a, 0], [Math.max(a + 0.03, inside(c, 0.95, 0.95)), 1], [1, 1]]; }, plain = () => [[0, 0], [1, 1]];
        const how = mixed([one(strong), one([...strong, stretch]), one([...strong, stretch, plain, plain])]);
        return { src: "chan", curves: rgb(c => how[c](c)) };
      },
      // as cores da foto como elas são: o estrago fica por conta dos efeitos
      natural: () => ({ src: "chan", contrast: whole(0, 25), noise: whole(0, 12) })
    };

    const tone = rnd(), ink = turn => "#" + hsv((tone + turn) % 1, between(0.45, 1), 1).map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
    // [peso, valores]: dentro dos limites dos controles e longe dos extremos sem graça
    const EFFECTS = {
      syncOn: [4, () => ({ lineProb: spread(4, 45), lineShift: spread(12, 220), lineBand: spread(1, 26), chan: chance(0.45) ? 0 : spread(1, 14) })],
      smearOn: [5, () => {
        const edge = chance(0.45);           // no contorno, os riscos quase sempre sobem: é em cima que está o céu
        const way = weighted(edge ? [[60, "up"], [18, "left"], [18, "right"], [4, "down"]] : [[40, "down"], [18, "up"], [21, "left"], [21, "right"]]);
        const both = chance(0.2), smearDir = both ? { [way]: 0, [{ up: "down", down: "up", left: "right", right: "left" }[way]]: 1 } : way;       // às vezes, para os dois lados
        return { ...(edge ? { smearFrom: "edge", smearLine: Layers.sought({}, { smearFrom: "edge", smearDir }), smearLoose: whole(15, 75) } : { smearFrom: "flat" }), smearDir,
          smearDensity: whole(30, 100), smearStart: whole(both ? 55 : 35, 80), smearJitter: spread(4, 60), smearLen: chance(0.45) ? 100 : whole(20, 80), smearBand: spread(1, 12) };
      }],
      sortOn: [3, () => { const sortLo = whole(0, 55); return { sortDir: one(["down", "down", "up", "left", "right"]), sortLo, sortHi: Math.min(100, sortLo + whole(25, 70)), sortMax: spread(50, 900) }; }],
      // quase sempre em faixas, para a foto aparecer entre elas; às vezes, a imagem inteira, como numa câmera mexida
      bitsOn: [3, () => ({ bitsWay: weighted([[50, "mix"], [16, "swap"], [12, "turn"], [10, "late"], [7, "flip"], [5, "stuck"]]), bitsForce: weighted([[60, 8], [28, 7], [12, 6]]), bitsSkip: chance(0.3) ? one(["r", "g", "b"]) : "",
        bitsRows: chance(0.25) ? 100 : whole(15, 75), bitsBand: spread(6, 140), bitsEach: chance(0.65), bitsLag: spread(8, 90) })],
      bendOn: [2, () => ({ bendWire: weighted([[60, "both"], [13, "blue"], [13, "red"], [14, "cut"]]), bendRings: chance(0.65) ? 0 : whole(3, 10), bendDark: chance(0.6) ? 0 : whole(40, 100), bendGain: whole(1, 5), bendMix: whole(20, 90), bendHue: chance(0.5) ? 0 : whole(1, 71) * 5, bendNoise: whole(10, 55), bendSize: spread(2, 7), bendLines: chance(0.4) ? 0 : whole(5, 35) })],
      echoOn: [2.5, () => {
        const echoOf = weighted([[40, "all"], [30, "light"], [30, "dark"]]), straight = echoOf !== "all" && chance(0.5);       // um rastro reto, ou um que converge ou se abre
        return { echoOf, echoPart: whole(15, 60), echoCount: whole(4, 14), echoSize: straight ? 100 : echoOf !== "all" && chance(0.3) ? whole(103, 109) : whole(84, 97), echoSpin: chance(0.4) ? one([-1, 1]) * whole(2, 14) : 0,
          echoDist: straight ? spread(8, 50) : chance(0.5) ? 0 : spread(6, 40), echoAngle: whole(0, 71) * 5, echoTint: chance(0.2) ? 0 : whole(50, 100), echoForce: whole(75, 100) };
      }],
      splitOn: [3, () => ({ splitWay: weighted([[50, "line"], [30, "fan"], [20, "out"]]), splitDist: spread(6, 70), splitAngle: chance(0.6) ? 0 : whole(0, 71) * 5, splitVary: chance(0.4) ? whole(30, 100) : 0 })],
      // a força acompanha o tamanho: numa onda curta e muito forte, a foto se desmancha
      waveOn: [2.5, () => { const waveSize = spread(24, 600); return { waveWay: weighted([[65, "sine"], [20, "saw"], [15, "square"]]), waveAxis: weighted([[70, "rows"], [15, "cols"], [15, "both"]]), waveSize, waveForce: Math.round(Math.min(110, Math.max(5, waveSize * between(0.06, 0.35)))),
        waveAt: whole(0, 99), waveVary: chance(0.25) ? 0 : whole(30, 100), waveApart: chance(0.4) ? 0 : whole(8, 60) }; }],
      // quase sempre com as cores do visual: as telas antigas trocam todas
      ditherOn: [1.5, () => ({ ditherInk: weighted([[80, "photo"], [5, "bw"], [5, "gb"], [4, "cga"], [3, "c64"], [3, "amber"]]), ditherTones: whole(2, 4), ditherWay: weighted([[50, "grid"], [25, "loose"], [25, "dots"]]), ditherSize: spread(3, 10), ditherForce: chance(0.8) ? 100 : whole(40, 90) })],
      lensOn: [1, () => ({ lensBend: chance(0.4) ? 0 : whole(20, 90), lensDark: whole(20, 75), lensInk: chance(0.85) ? "black" : "white" })],
      washOn: [1.5, () => ({ washWay: weighted([[35, "tint"], [20, "light"], [45, "over"]]), washTop: ink(0), washEnd: ink(one([0.33, 0.5, 0.67])), washAngle: whole(0, 71) * 5, washForce: whole(30, 75) })],
      hazeOn: [1.5, () => ({ hazeForce: whole(35, 85), hazeFrom: whole(20, 70), hazeSize: spread(8, 70), hazeTint: chance(0.4) ? 0 : whole(20, 80), hazeInk: ink(0) })],
      decoOn: [0.7, () => ({ decoKind: one(["glint", "glint", "glass", "drop", "bokeh", "hearts", "stars", "ribbon", "gaze", "sigil"]), decoVary: whole(40, 95), decoInk: chance(0.5) ? "#ffffff" : ink(0), decoHues: chance(0.6) ? 0 : 100, decoGlow: whole(0, 60), decoForce: whole(75, 100) })],
      skyOn: [0.8, () => ({ skyTop: ink(0), skyEnd: ink(one([0.12, 0.33, 0.5])), skyClouds: chance(0.25) ? 0 : whole(25, 85), skySun: weighted([[50, "none"], [25, "sun"], [25, "lines"]]), skyX: whole(15, 85), skyY: whole(8, 30), skyForce: 100 })],
      waterOn: [0.6, () => ({ waterAt: whole(58, 82), waterInk: ink(one([0, 0.5])), waterForce: whole(65, 95), waterLight: whole(25, 70), waterWave: whole(20, 75) })],
      falseOn: [1.5, () => ({ falseWide: whole(20, 100), falseShift: chance(0.5) ? 0 : whole(-20, 20), falseRest: chance(0.6) ? "gray" : "photo", falseHue: chance(0.4) ? 0 : whole(1, 71) * 5, falseNoise: whole(0, 40), falseSize: spread(1, 6) })],
      lowOn: [1.2, () => ({ lowSize: spread(2, 7), lowWay: chance(0.6) ? "hard" : "soft", lowCrush: whole(10, 65) })],
      crtOn: [1.5, () => ({ crtWay: weighted([[50, "slots"], [25, "dots"], [25, "stripes"]]), crtSize: spread(6, 18), crtDots: whole(45, 100), crtLines: whole(0, 60), crtGlow: whole(20, 90), crtCurve: chance(0.45) ? 0 : whole(10, 50) })],
      blocksOn: [3, () => ({ blocksDensity: spread(2, 20), blocksSize: spread(8, 80), blocksShift: spread(40, 320) })],
      // a força acompanha o tamanho das manchas: acima disso, a foto vira confete
      moshOn: [2.5, () => { const moshBlock = spread(8, 40), moshTurb = spread(4, 14); return { moshBlock, moshTurb, moshAmt: Math.round(Math.min(200, Math.max(25, moshBlock * moshTurb * between(0.35, 1)))) }; }],
      vhsOn: [1.5, () => ({ vhsBleed: spread(4, 36), vhsTrackPos: whole(5, 92), vhsTrackH: chance(0.35) ? 0 : spread(3, 18), vhsTrackShift: spread(20, 130), vhsDrop: whole(0, 60) })],
      interOn: [1.5, () => ({ interLine: weighted([[65, 1], [25, 2], [10, 4]]), interShift: whole(0, 24), interDark: whole(0, 40) })]
    };
    // quantos e de que tamanho: poucos olhos grandes, muitas luzes pequenas
    const DECOS = { glint: [6, 14, 160, 420], glass: [8, 22, 90, 240], drop: [20, 70, 30, 110], bokeh: [25, 60, 70, 180], hearts: [20, 45, 90, 220], stars: [20, 45, 90, 220], ribbon: [10, 34, 120, 300], gaze: [1, 6, 180, 460], sigil: [1, 2, 420, 700] };
    const HEAVY = ["sortOn", "moshOn", "smearOn", "echoOn"];          // três deles juntos não deixam nada da foto
    function effects(n) {
      const out = {};
      for (; n > 0; n--) {
        const full = HEAVY.filter(k => out[k]).length > 1, k = weighted(Object.keys(EFFECTS).filter(k => !out[k] && !(full && HEAVY.includes(k))).map(k => [EFFECTS[k][0], k]));
        Object.assign(out, { [k]: true }, EFFECTS[k][1]());
        if (k === "decoOn") { const [few, many, small, big] = DECOS[out.decoKind]; Object.assign(out, { decoMany: whole(few, many), decoSize: spread(small, big) }); }
      }
      return out;
    }

    const faint = Math.min(1, 0.25 + 1.5 * (at(3, 0.85) - at(3, 0.15)));      // numa foto de pouco contraste, o mesmo ruído cobriria tudo
    return function idea() {
      const look = weighted([[28, "bands"], [22, "blend"], [14, "ramps"], [10, "bits"], [17, "channels"], [9, "natural"]]), calm = look === "natural";
      const color = {
        noise: Math.round(faint * weighted([[30, 0], [42, whole(3, 12)], [21, whole(12, 25)], [7, whole(25, 45)]])), noiseColor: chance(0.3), grain: weighted([[70, 1], [18, 2], [8, 3], [4, 5]]),
        levels: chance(0.12) ? whole(4, 12) : 33, mix: !calm && chance(0.12) ? whole(60, 85) : 100, ...LOOKS[look]()
      };
      return { color, damage: effects(calm ? whole(2, 4) : weighted([[8, 0], [27, 1], [37, 2], [21, 3], [7, 4]])) };
    };
  }

  /* Devolve só o que difere de Engine.BASE, como as predefinições de fábrica, com um
     sorteio próprio para cada efeito. `input` é o que a camada recebe, reduzido:
     { data, w, h, s }, com s em relação à pré-visualização. */
  function preset({ data, w, h, s }, rnd = Math.random) {
    const seen = study(data), idea = ideas(rnd, seen), seed = () => Math.floor(rnd() * 1e6), found = {};
    const find = dir => (dir in found ? found[dir] : (found[dir] = Contour.find(data, w, h, dir)));
    const run = P => Engine.run(data, w, h, s, P, Engine.lutsFor(P).u);
    let best = null;
    for (let k = 0; k < 24; k++) {
      const { color, damage } = idea(), state = { ...color, ...damage, seed: seed(), ...Object.fromEntries(SEEDS.map(k => [k, seed()])) };
      const P = Layers.lined({ ...Engine.BASE, ...state }, find);
      if (P.smearLine && !Object.values(P.smearLine).some(Boolean)) Object.assign(state, { smearFrom: "flat", smearLine: null });      // não há contorno daquele lado
      const worth = Math.min(...rate(seen, run({ ...Engine.BASE, ...color, noise: 0 }), run(P)));
      if (!best || worth > best.worth) best = { worth, state };
      if (worth >= 1) break;
    }
    return best.state;
  }

  /* ---------- um estilo de texto ----------
     Uma cara conhecida, com as medidas e as cores sorteadas. A tinta é viva ou clara, e
     sempre há alguma coisa em volta da letra, para ela aparecer em qualquer foto. Devolve
     { text, mode }, como em styles.js. */
  function text(rnd = Math.random) {
    const { chance, between, whole, one, weighted } = dice(rnd), hue = rnd(), some = (p, v) => (chance(p) ? v : {});
    const hex = c => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
    const near = d => (hue + d + between(-0.03, 0.03) + 1) % 1;
    const vivid = (d = 0) => hex(hsv(near(d), between(0.8, 1), 1)), pale = (d = 0) => hex(hsv(near(d), between(0.05, 0.3), 1)), deep = (d = 0) => hex(hsv(near(d), between(0.5, 1), between(0.05, 0.3)));
    const other = one([0.5, 0.33, 0.67, 0.42]), bright = () => (chance(0.45) ? "#ffffff" : vivid()), dark = () => (chance(0.7) ? "#000000" : deep());
    const LOOKS = {
      dream: () => ({ font: one(["italic", "italic", "serif", "script", "hand", "type"]), caps: "low", size: whole(70, 100), track: whole(0, 14), ink: chance(0.7) ? pale() : "#ffffff", glow: whole(38, 80), glowInk: vivid(), blur: whole(0, 7),
        ...some(0.65, { charm: one(["spark", "spark", "star", "heart", "eye"]), charms: whole(4, 10), charmInk: pale(other) }), ...some(0.2, { arch: one([-1, 1]) * whole(10, 30) }) }),
      weird: () => ({ font: one(["sans", "sans", "serif", "comic", "type"]), caps: chance(0.7) ? "low" : "as", size: whole(60, 100), lead: whole(76, 92), ink: chance(0.5) ? "#ffffff" : vivid(), pixel: chance(0.75) ? whole(3, 7) : 0,
        ...(chance(0.7) ? { edge: whole(6, 12), edgeInk: "#000000" } : { back: "bar", backInk: dark() }), ...some(0.25, { fill: "rainbow" }), ...some(0.15, { charm: "eye", charms: whole(2, 6) }) }),
      break: () => ({ font: one(["dela", "dela", "reggae", "tall", "tech", "glitch"]), caps: "up", size: whole(95, 150), track: whole(-5, 6), lead: whole(76, 90), ink: bright(), edge: whole(4, 9), edgeInk: "#000000", slice: whole(20, 62), split: whole(3, 14), ...some(0.3, { slant: whole(5, 18) }),
        ...some(0.7, { echo: whole(1, 4), echoX: one([-1, 1]) * whole(8, 30), echoY: whole(6, 26), echoLook: one(["hollow", "solid"]), echoInk: vivid(other) }) }),
      web: () => ({ font: one(["pixel", "bit", "scan", "term", "osd", "comic"]), size: whole(60, 100), pixel: chance(0.6) ? whole(3, 7) : 0, scan: chance(0.5) ? whole(15, 45) : 0,
        ...(chance(0.5) ? { ink: vivid(), back: "bar", backInk: chance(0.6) ? "#000000" : deep(other) } : { fill: one(["flat", "rainbow", "many", "fade"]), ink: vivid(), ink2: vivid(other), deep: whole(6, 14), deepInk: "#000000", edge: chance(0.5) ? whole(4, 8) : 0 }) }),
      goth: () => ({ font: one(["goth", "metal", "metal", "jacq", "rough"]), size: whole(110, 150), lead: 80, ...(chance(0.5) ? { fill: "chrome", ink: chance(0.6) ? "#c0c0c0" : pale(), ink2: chance(0.6) ? "#1a1a1a" : deep() } : { ink: chance(0.5) ? "#ff1717" : vivid() }),
        edge: whole(3, 6), edgeInk: "#000000", glow: whole(24, 60), glowInk: vivid(), ...some(0.45, { charm: one(["cross", "cross", "spark", "eye"]), charms: whole(2, 6), charmInk: "#c0c0c0" }), ...some(0.35, { melt: whole(25, 65) }) }),
      pop: () => ({ font: one(["bubble", "wide", "comic", "tech"]), caps: one(["low", "low", "as", "mix"]), size: whole(78, 105), fill: one(["fade", "chrome", "many", "two"]), ink: chance(0.5) ? "#ffffff" : pale(), ink2: vivid(), edge: whole(5, 11), edgeInk: chance(0.4) ? "#000000" : deep(), edge2: whole(4, 8), edge2Ink: chance(0.6) ? "#ffffff" : vivid(other),
        ...some(0.6, { charm: one(["heart", "star", "spark"]), charms: whole(3, 8), charmInk: vivid(other) }), ...some(0.4, { arch: one([-1, 1, 1]) * whole(8, 32) }), ...some(0.25, { loose: whole(12, 36) }) })
    };
    const look = weighted([[22, "dream"], [18, "weird"], [20, "break"], [14, "web"], [13, "goth"], [13, "pop"]]), more = weighted([[70, {}], [7, { marks: whole(35, 80) }], [8, { wave: whole(10, 35) }], [8, { holes: whole(20, 45) }], [7, { split: whole(4, 12) }]]);
    return { text: { ...LOOKS[look](), ...more, seed: Math.floor(rnd() * 1e6) }, mode: chance(0.03) ? "difference" : undefined };
  }
  return { preset, study, rate, text };
})();

if (typeof module !== "undefined") module.exports = Random;
