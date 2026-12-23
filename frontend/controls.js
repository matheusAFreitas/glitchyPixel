"use strict";
/* glitchyPixel: os controles de cada painel, em listas. `k` é a chave no estado.
   Sem `t`, o controle é um fader (min, max, step, unit). Para um efeito novo,
   acrescente uma entrada em EFFECTS; os valores padrão ficam em Engine.BASE. `seed`
   é a chave do sorteio próprio do efeito, para os que têm algo de aleatório. */
const Controls = (() => {
  const DIRS = [["down", "Para baixo", "down"], ["up", "Para cima", "up"], ["right", "Para a direita", "right"], ["left", "Para a esquerda", "left"]];
  const HUES = ["Vermelho", "Amarelo", "Verde", "Ciano", "Azul", "Magenta", "Branco, cinza e preto"].map((name, i) => [Engine.HUES[i], name, "dot"]);
  const px = " px", pct = "%";
  const LOOSE = 35;      // a imprecisão de quem escolhe o contorno; em Engine.BASE ela é 0, para as edições antigas continuarem iguais

  const CURVE = [
    { k: "src", t: "choice", label: "A curva lê", options: [["luma", "O brilho"], ["chan", "Cada canal"]],
      title: "O brilho: a foto vira tons de cinza e as curvas pintam por cima. Cada canal: as curvas mexem nas cores da foto." },
    { k: "interp", t: "choice", label: "Traçado", options: [["linear", "Reto"], ["smooth", "Suave"], ["step", "Degrau"]],
      title: "Como a curva liga os pontos. Só muda a do canal escolhido." }
  ];
  const COLOR = [
    { k: "exposure", label: "Exposição", min: -2, max: 2, step: 0.05, unit: " EV" },
    { k: "contrast", label: "Contraste", min: -100, max: 100 },
    { k: "levels", label: "Faixas de brilho", min: 2, max: 33, text: v => (v >= 33 ? "contínuo" : "") },
    { k: "noise", label: "Ruído", min: 0, max: 100, unit: pct },
    { k: "grain", label: "Tamanho do grão", min: 1, max: 8, unit: px },
    { k: "noiseColor", t: "toggle", label: "Ruído colorido" },
    { k: "mix", label: "Força da cor", min: 0, max: 100, unit: pct, title: "Quanto a cor das curvas cobre a da foto, antes dos efeitos" }
  ];
  const EFFECTS = [
    { toggle: "sortOn", title: "Pixel sorting", controls: [
      { k: "sortDir", t: "choice", label: "Direção", options: DIRS },
      { k: "sortSkip", t: "choice", label: "Cores afetadas", options: HUES, on: (skip, hue) => !skip.includes(hue),
        title: "Clique numa cor para o efeito não mexer nela. Dois cliques: ele mexe só nela. Com o mouse na foto, a cor debaixo dele fica marcada aqui." },
      { k: "sortLo", label: "Do brilho", min: 0, max: 100, unit: pct, title: "Só os trechos entre estes dois brilhos são ordenados" },
      { k: "sortHi", label: "Até o brilho", min: 0, max: 100, unit: pct, title: "Só os trechos entre estes dois brilhos são ordenados" },
      { k: "sortMax", label: "Comprimento", min: 10, max: 1200, unit: px }] },
    { toggle: "moshOn", title: "Datamosh", seed: "moshSeed", controls: [
      { k: "moshAmt", label: "Força", min: 0, max: 300, unit: px },
      { k: "moshBlock", label: "Tamanho do bloco", min: 4, max: 64, unit: px },
      { k: "moshTurb", label: "Tamanho das manchas", min: 1, max: 20, title: "Em blocos" }] },
    { toggle: "blocksOn", title: "Blocos corrompidos", seed: "blocksSeed", controls: [
      { k: "blocksDensity", label: "Quantidade", min: 0, max: 60, unit: pct },
      { k: "blocksSize", label: "Tamanho do bloco", min: 4, max: 128, unit: px },
      { k: "blocksShift", label: "Deslocamento", min: 0, max: 400, unit: px }] },
    { toggle: "syncOn", title: "Fora de sincronia", seed: "syncSeed", controls: [
      { k: "lineProb", label: "Linhas afetadas", min: 0, max: 100, unit: pct },
      { k: "lineShift", label: "Deslocamento", min: 0, max: 400, unit: px },
      { k: "lineBand", label: "Altura das faixas", min: 1, max: 80, unit: px },
      { k: "chan", label: "Desalinhar R e B", min: 0, max: 40, unit: px }] },
    { toggle: "smearOn", title: "Arrasto de pixels", seed: "smearSeed", controls: [
      { k: "smearDir", t: "choice", label: "Direções", options: DIRS, title: "Dá para ligar mais de uma: para cima e para baixo, o meio da foto fica inteiro. No contorno, cada direção tem o seu." },
      { k: "smearDensity", label: "Quantidade de riscos", min: 0, max: 100, unit: pct },
      { k: "smearFrom", t: "choice", label: "Começa em", options: [["flat", "Linha reta"], ["edge", "Contorno"]],
        title: "Linha reta: todos os riscos começam na mesma linha. Contorno: cada risco nasce na borda do que está na foto, como o alto de um prédio, e não passa por cima dele." },
      { k: "smearStart", label: "Onde começa", min: 0, max: 100, unit: pct, title: "Também dá para agarrar a linha na foto e arrastar" },
      { k: "smearLoose", label: "Imprecisão", min: 0, max: 100, unit: pct, base: LOOSE, title: "Quanto os riscos erram o contorno. Em 0%, todos nascem exatamente na borda." },
      { k: "smearJitter", label: "Início irregular", min: 0, max: 100, unit: pct },
      { k: "smearLen", label: "Comprimento", min: 5, max: 100, unit: pct },
      { k: "smearBand", label: "Largura do risco", min: 1, max: 40, unit: px }] },
    { toggle: "vhsOn", title: "Fita VHS", seed: "vhsSeed", controls: [
      { k: "vhsBleed", label: "Cor escorrendo", min: 0, max: 60, unit: px },
      { k: "vhsTrackPos", label: "Posição da faixa", min: 0, max: 100, unit: pct, title: "Também dá para agarrar a faixa na foto e arrastar" },
      { k: "vhsTrackH", label: "Altura da faixa", min: 0, max: 30, unit: pct, title: "Também dá para puxar a beirada da faixa na foto" },
      { k: "vhsTrackShift", label: "Tremor da faixa", min: 0, max: 200, unit: px },
      { k: "vhsDrop", label: "Falhas na fita", min: 0, max: 200 }] },
    { toggle: "interOn", title: "Entrelaçado", controls: [
      { k: "interLine", label: "Espessura das linhas", min: 1, max: 6, unit: px },
      { k: "interShift", label: "Deslocamento", min: 0, max: 60, unit: px },
      { k: "interDark", label: "Escurecer linhas", min: 0, max: 100, unit: pct }] }
  ];
  for (const c of [...COLOR, ...EFFECTS.flatMap(e => e.controls)]) c.base ??= Engine.BASE[c.k];

  const DEVELOP = [
    { k: "ev", label: "Exposição", min: -4, max: 4, step: 0.05, unit: " EV" },
    { k: "temp", label: "Temperatura", min: -100, max: 100, title: "Frio para a esquerda, quente para a direita" },
    { k: "tint", label: "Matiz", min: -100, max: 100, title: "Verde para a esquerda, magenta para a direita" },
    { k: "devContrast", label: "Contraste", min: -100, max: 100 },
    { k: "highlights", label: "Altas luzes", min: -100, max: 100 },
    { k: "shadows", label: "Sombras", min: -100, max: 100 },
    { k: "nrLuma", label: "Reduzir ruído", min: 0, max: 100, unit: pct },
    { k: "nrColor", label: "Reduzir ruído de cor", min: 0, max: 100, unit: pct }
  ];
  for (const c of DEVELOP) c.base = Develop.NEUTRAL[c.k];

  const LAYER = [
    { k: "mode", t: "select", label: "Mistura", options: [["normal", "Normal"], ["darken", "Escurecer"], ["multiply", "Multiplicar"], ["lighten", "Clarear"],
      ["screen", "Tela"], ["add", "Somar"], ["overlay", "Sobrepor"], ["difference", "Diferença"], ["xor", "XOR, bit a bit"], ["color", "Cor"], ["luma", "Luminosidade"]] },
    { k: "opacity", label: "Opacidade", min: 0, max: 100, unit: pct, base: 100 },
    { k: "over", t: "choice", label: "Glitch sobre", options: [["below", "Tudo abaixo"], ["photo", "A foto"]],
      title: "Tudo abaixo: o glitch destrói o que as camadas de baixo fizeram. A foto: ele começa da foto limpa e só depois se mistura." }
  ];

  const BRUSH = [
    { k: "maskShow", t: "toggle", label: "Listras na área protegida", title: "Aparecem só na tela, e não na foto exportada (tecla O)" },
    { k: "size", label: "Tamanho", min: 4, max: 400, unit: px, base: 60, title: "Teclas [ e ]" },
    { k: "soft", label: "Borda macia", min: 0, max: 100, unit: pct, base: 20 },
    { k: "edges", t: "toggle", label: "Não passar das bordas", title: "O pincel só pega cores parecidas com a que está no centro dele" },
    { k: "tol", label: "Tolerância de cor", min: 1, max: 100, base: 20 }
  ];
  const MASK = [
    { k: "keep", t: "choice", label: "Na área protegida fica", options: [["below", "O de baixo"], ["color", "Só a cor"]],
      title: "Só a cor: as curvas desta camada valem, mas a destruição não" },
    { k: "hold", t: "toggle", label: "Não escorrer para fora", title: "O Pixel sorting para na borda da área protegida, e não leva para fora o que está dentro dela" }
  ];

  const KEYS = [
    ["G", "Fotos"], ["E", "Editar"], ["← →", "Foto anterior e próxima"], ["T", "Tira de fotos"], ["F", "Só a foto, sem os painéis"], ["F11", "Tela cheia"],
    ["\\", "Ver o original, e voltar"], ["Y", "Original e editado lado a lado"], ["C", "Cortar"], ["Roda do mouse", "Aproximar"], ["Ctrl 0", "Ajustar à tela"], ["Espaço", "Segurar e arrastar: mover a foto"],
    ["Ctrl Z", "Desfazer"], ["Ctrl Y", "Refazer"], ["Ctrl J", "Duplicar a camada"], ["Ctrl Shift N", "Nova camada"], ["Delete", "Apagar a camada"], ["R", "Predefinição aleatória"],
    ["M", "Máscara"], ["I", "Info da foto"], ["X", "Trocar entre proteger e pôr glitch"], ["O", "Listras na área protegida"], ["Shift", "Segurar: o pincel faz o contrário"], ["[ ]", "Tamanho do pincel"],
    ["Ctrl O", "Abrir um arquivo"], ["Ctrl E", "Exportar"], ["L", "Legenda do Instagram"], ["Dois cliques", "Num controle: voltar ao padrão"],
    ["Arrastar na foto", "Em Efeitos: mover a faixa da VHS ou onde os riscos começam"]
  ];

  return { DIRS, LOOSE, CURVE, COLOR, EFFECTS, DEVELOP, LAYER, BRUSH, MASK, KEYS };
})();

if (typeof module !== "undefined") module.exports = Controls;
