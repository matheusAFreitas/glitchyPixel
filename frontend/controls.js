"use strict";
/* glitchyPixel: os controles de cada painel, em listas. `k` é a chave no estado.
   Sem `t`, o controle é um fader (min, max, step, unit). Para um efeito novo,
   acrescente uma entrada em EFFECTS; os valores padrão ficam em Engine.BASE. `seed`
   é a chave do sorteio próprio do efeito, para os que têm algo de aleatório. Um
   controle com `when` só aparece quando when(estado) diz que ele faz diferença, e o
   sorteio de um efeito com `rolls`, quando rolls(estado) diz o mesmo. */
const Controls = (() => {
  const DIRS = [["down", "Para baixo", "down"], ["up", "Para cima", "up"], ["right", "Para a direita", "right"], ["left", "Para a esquerda", "left"]];
  const HUES = ["Vermelho", "Amarelo", "Verde", "Ciano", "Azul", "Magenta", "Branco, cinza e preto"].map((name, i) => [Engine.HUES[i], name, "dot"]);
  const px = " px", pct = "%", deg = "°", angle = "0° é para a direita, 90° para cima, 180° para a esquerda e 270° para baixo";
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
    { toggle: "bitsOn", title: "Erro de bits", seed: "bitsSeed", controls: [
      { k: "bitsWay", t: "select", label: "Defeito", options: [["mix", "Misturados"], ["swap", "Bits trocados"], ["turn", "Bits girados"], ["flip", "Bits invertidos"], ["stuck", "Bits presos"], ["late", "Bits atrasados"]],
        title: "Cada cor de um ponto chega por 8 fios, um para cada bit. Trocados: dois fios no lugar errado. Girados: todos andam uma ou duas posições. Invertidos: um deles diz o contrário. Presos: um deles não muda nunca. Atrasados: um deles traz o valor de um ponto ao lado. Misturados: cada cor com o seu defeito." },
      { k: "bitsForce", label: "Força", min: 3, max: 8, unit: " bits", title: "Quantos dos 8 bits entram no defeito. Com poucos, só a textura muda; com todos, as cores quebram." },
      { k: "bitsSkip", t: "choice", label: "Cores afetadas", options: [["r", "Vermelho", "dot"], ["g", "Verde", "dot"], ["b", "Azul", "dot"]], on: (skip, c) => !skip.includes(c),
        title: "O vermelho, o verde e o azul de cada ponto. Clique num deles para o defeito não mexer nele. Dois cliques: só nele." },
      { k: "bitsRows", label: "Linhas afetadas", min: 1, max: 100, unit: pct, title: "Em 100%, a foto inteira quebra, como numa câmera com os fios trocados" },
      { k: "bitsBand", label: "Altura das faixas", min: 1, max: 200, unit: px, when: P => P.bitsRows < 100 || P.bitsEach },
      { k: "bitsEach", t: "toggle", label: "Cada faixa com um defeito", title: "Desligado, todas quebram do mesmo jeito" },
      { k: "bitsLag", label: "Atraso", min: 1, max: 200, unit: px, when: Engine.lagged, title: "De quão longe vem o valor dos bits atrasados" }] },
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
    { toggle: "echoOn", title: "Eco (feedback)", seed: "echoSeed", rolls: P => P.echoTint > 0, controls: [
      { k: "echoOf", t: "choice", label: "Repetir", options: [["all", "Tudo"], ["light", "O claro"], ["dark", "O escuro"]],
        title: "Tudo: a foto aparece dentro dela mesma, como numa câmera que filma a própria TV. O claro ou o escuro: só essa parte se repete, por trás dela mesma, e deixa um rastro." },
      { k: "echoPart", label: "Quanto da foto", min: 5, max: 95, unit: pct, when: P => P.echoOf !== "all", title: "Em 40%, por exemplo, os 40% mais claros da foto, ou os mais escuros, deixam rastro" },
      { k: "echoCount", label: "Cópias", min: 1, max: 24 },
      { k: "echoSize", label: "Tamanho", min: 70, max: 130, unit: pct, title: "O de cada cópia em relação à anterior. Em 100%, elas não encolhem nem crescem." },
      { k: "echoSpin", label: "Giro", min: -45, max: 45, unit: deg, title: "Quanto cada cópia gira em relação à anterior" },
      { k: "echoDist", label: "Distância", min: 0, max: 150, unit: px, title: "Quanto cada cópia se afasta da anterior. Também dá para agarrar a ponta do eco na foto e arrastar." },
      { k: "echoAngle", label: "Direção", min: 0, max: 360, step: 5, unit: deg, when: P => P.echoDist > 0, title: "Para onde as cópias vão: " + angle },
      { k: "echoTint", label: "Cor das cópias", min: 0, max: 100, unit: pct, title: "Em 0%, elas têm as cores da foto" },
      { k: "echoForce", label: "Força", min: 10, max: 100, unit: pct, title: "Quanto a primeira cópia cobre o que está embaixo. Cada uma sai um pouco mais fraca que a anterior." }] },
    { toggle: "splitOn", title: "Separação RGB", seed: "splitSeed", rolls: P => P.splitVary > 0, controls: [
      { k: "splitWay", t: "choice", label: "Forma", options: [["line", "Linha"], ["fan", "Triângulo"], ["out", "Lente"]],
        title: "Linha: o vermelho vai para um lado e o azul para o outro. Triângulo: as três cores se abrem. Lente: elas se afastam de um ponto da foto, e em volta dele tudo fica inteiro." },
      { k: "splitDist", label: "Distância", min: 0, max: 200, unit: px },
      { k: "splitAngle", label: "Direção", min: 0, max: 360, step: 5, unit: deg, when: P => P.splitWay !== "out", title: "Para onde vai o vermelho: " + angle },
      { k: "splitX", label: "Centro, de lado a lado", min: 0, max: 100, unit: pct, when: P => P.splitWay === "out", title: "Também dá para agarrar o centro na foto e arrastar" },
      { k: "splitY", label: "Centro, de cima a baixo", min: 0, max: 100, unit: pct, when: P => P.splitWay === "out", title: "Também dá para agarrar o centro na foto e arrastar" },
      { k: "splitVary", label: "Variação", min: 0, max: 100, unit: pct, title: "Quanto a distância muda ao longo da foto. Em 0%, ela é igual em toda parte." }] },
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
    ["Arrastar na foto", "Em Efeitos: mover a faixa da VHS, onde os riscos começam, a ponta do eco e o centro da lente"]
  ];

  return { DIRS, LOOSE, CURVE, COLOR, EFFECTS, DEVELOP, LAYER, BRUSH, MASK, KEYS };
})();

if (typeof module !== "undefined") module.exports = Controls;
