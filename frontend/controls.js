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

  const inked = P => !["glass", "drop"].includes(P.decoKind);      // a cor das bolhas e das gotas vem da foto

  const CURVE = [
    { k: "src", t: "choice", label: "A curva lê", options: [["luma", "O brilho"], ["chan", "Cada canal"]],
      title: "O brilho: a foto vira tons de cinza e as curvas pintam por cima. Cada canal: as curvas mexem nas cores da foto." },
    { k: "interp", t: "choice", label: "Traçado", options: [["linear", "Reto"], ["smooth", "Suave"], ["step", "Degrau"]],
      title: "Como a curva liga os pontos. Só muda a do canal escolhido." }
  ];
  const COLOR = [
    { k: "exposure", label: "Exposição", min: -2, max: 2, step: 0.05, unit: " EV" },
    { k: "contrast", label: "Contraste", min: -100, max: 100 },
    { k: "sat", label: "Saturação", min: -100, max: 100, title: "Vale para as cores que as curvas já pintaram" },
    { k: "levels", label: "Faixas de brilho", min: 2, max: 33, text: v => (v >= 33 ? "contínuo" : "") },
    { k: "noise", label: "Ruído", min: 0, max: 100, unit: pct },
    { k: "grain", label: "Tamanho do grão", min: 1, max: 8, unit: px },
    { k: "noiseColor", t: "toggle", label: "Ruído colorido" },
    { k: "mix", label: "Força da cor", min: 0, max: 100, unit: pct, title: "Quanto a cor das curvas cobre a da foto, antes dos efeitos" }
  ];
  // na ordem em que o Engine os aplica
  const EFFECTS = [
    { toggle: "skyOn", title: "Céu", seed: "skySeed", rolls: P => P.skyClouds > 0, controls: [
      { k: "skyTop", t: "color", label: "No alto", title: "O app acha o céu da foto sozinho e troca só ele. Numa foto sem céu, só o sol aparece. Se ele pegar um pedaço errado, dá para proteger na máscara." },
      { k: "skyEnd", t: "color", label: "No horizonte" },
      { k: "skyClouds", label: "Nuvens", min: 0, max: 100, unit: pct },
      { k: "skySun", t: "choice", label: "Sol", options: [["none", "Nenhum"], ["sun", "Com raios"], ["lines", "Listrado"]], title: "Com raios: o sol batendo na lente. Listrado: o das capas de synthwave." },
      { k: "skyX", label: "Sol, de lado a lado", min: 0, max: 100, unit: pct, when: P => P.skySun !== "none" },
      { k: "skyY", label: "Sol, de cima a baixo", min: 0, max: 100, unit: pct, when: P => P.skySun !== "none" },
      { k: "skyForce", label: "Força", min: 0, max: 100, unit: pct }] },
    { toggle: "waterOn", title: "Água", seed: "waterSeed", controls: [
      { k: "waterAt", label: "Nível da água", min: 0, max: 100, unit: pct, title: "Em 0%, a foto inteira fica embaixo da água" },
      { k: "waterInk", t: "color", label: "Cor" },
      { k: "waterWave", label: "Ondas", min: 0, max: 100, unit: pct },
      { k: "waterLight", label: "Luz no fundo", min: 0, max: 100, unit: pct, title: "A rede de luz que o sol faz no fundo de uma piscina" },
      { k: "waterForce", label: "Força", min: 0, max: 100, unit: pct }] },
    { toggle: "falseOn", title: "Cor falsa", seed: "falseSeed", rolls: P => P.falseNoise > 0, controls: [
      { k: "falseWide", label: "Largura das cores", min: 0, max: 100, unit: pct, title: "Cada faixa de brilho ganha uma cor: roxo e azul no escuro, verde no meio, rosa um pouco acima, amarelo e vermelho no que estoura. Em 100%, elas se encostam e não sobra nada entre elas." },
      { k: "falseShift", label: "Deslocar", min: -50, max: 50, unit: pct, title: "Para a direita, a foto conta como mais clara, e as cores do claro avançam. Para a esquerda, as do escuro." },
      { k: "falseRest", t: "choice", label: "Entre as cores", options: [["gray", "Cinza liso"], ["photo", "A foto"]], when: P => P.falseWide < 100 },
      { k: "falseHue", label: "Girar as cores", min: 0, max: 360, step: 5, unit: deg, title: "Troca todas as cores de uma vez" },
      { k: "falseNoise", label: "Borda granulada", min: 0, max: 100, unit: pct, title: "Quanto uma cor se esfarela na outra. Em 0%, só o ruído da própria foto faz isso." },
      { k: "falseSize", label: "Tamanho do pixel", min: 1, max: 24, unit: px },
      { k: "falseForce", label: "Opacidade", min: 0, max: 100, unit: pct }] },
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
    { toggle: "bendOn", title: "Circuit bending", seed: "bendSeed", controls: [
      { k: "bendWire", t: "choice", label: "Fio solto", options: [["both", "Os dois"], ["blue", "Azul"], ["red", "Vermelho"], ["cut", "Cortados"]],
        title: "Os dois fios que levam a cor na câmera. Com os dois soltos, o cinza vira verde, com pontos azuis, vermelhos e magenta. Com um só, sobram duas cores. Cortados: a foto inteira fica de uma cor só." },
      { k: "bendRings", label: "Faixas no brilho", min: 0, max: 16, title: "Em quantas faixas o brilho se parte. Onde a luz muda aos poucos, aparecem curvas de nível. Em 0, o brilho chega certo." },
      { k: "bendHue", label: "Girar as cores", min: 0, max: 360, step: 5, unit: deg, title: "Troca todas as cores do defeito de uma vez" },
      { k: "bendGain", label: "Força da cor", min: 1, max: 8, unit: "×", when: P => P.bendWire !== "cut", title: "Quanto a cor da foto cresce antes de estourar e dar a volta. Mais alto, cada coisa da foto se parte em mais cores." },
      { k: "bendDark", label: "Cor nas sombras", min: 0, max: 100, unit: pct, when: P => P.bendWire !== "cut", title: "Em 0%, o preto continua preto. Em 100%, a cor é tão forte nele quanto no claro." },
      { k: "bendMix", label: "Mistura", min: 0, max: 100, unit: pct, when: P => P.bendWire !== "cut", title: "Mais baixo, uma cor toma conta do que é cinza na foto. Em 100%, as quatro brigam por igual." },
      { k: "bendNoise", label: "Chuvisco", min: 0, max: 100, unit: pct },
      { k: "bendSize", label: "Tamanho do pixel", min: 1, max: 24, unit: px },
      { k: "bendLines", label: "Linhas da tela", min: 0, max: 100, unit: pct },
      { k: "bendForce", label: "Opacidade", min: 0, max: 100, unit: pct }] },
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
    { toggle: "waveOn", title: "Onda", seed: "waveSeed", rolls: P => P.waveVary > 0, controls: [
      { k: "waveWay", t: "choice", label: "Forma", options: [["sine", "Suave"], ["saw", "Serra"], ["square", "Degrau"]],
        title: "Suave: curvas. Serra: tudo escorrega para um lado e volta de uma vez. Degrau: vai e volta em blocos." },
      { k: "waveAxis", t: "choice", label: "Entortar", options: [["rows", "Linhas"], ["cols", "Colunas"], ["both", "As duas"]],
        title: "Linhas: cada linha anda para um lado, e o que está em pé na foto ondula. Colunas: cada coluna sobe ou desce, e o que está deitado ondula." },
      { k: "waveForce", label: "Força", min: 0, max: 200, unit: px, title: "Também dá para agarrar a onda na foto e puxar" },
      { k: "waveSize", label: "Comprimento", min: 10, max: 800, unit: px, title: "De uma onda até a seguinte" },
      { k: "waveAt", label: "Posição", min: 0, max: 100, unit: pct, title: "Também dá para agarrar a onda na foto e arrastar" },
      { k: "waveVary", label: "Variação", min: 0, max: 100, unit: pct, title: "Em 0%, todas as ondas são iguais. Daí para cima, elas crescem, somem e mudam de passo, como num sinal ruim." },
      { k: "waveApart", label: "Separar as cores", min: 0, max: 100, unit: pct, title: "Quanto o vermelho, o verde e o azul ondulam fora de hora, um atrás do outro" }] },
    { toggle: "lensOn", title: "Lente", controls: [
      { k: "lensBend", label: "Olho de peixe", min: 0, max: 100, unit: pct, title: "Quanto o meio da foto estufa" },
      { k: "lensDark", label: "Cantos", min: 0, max: 100, unit: pct, title: "Quanto os cantos somem. Numa foto cortada, os cantos são os do corte." },
      { k: "lensInk", t: "choice", label: "Os cantos ficam", options: [["black", "Escuros"], ["white", "Claros"]], when: P => P.lensDark > 0 }] },
    { toggle: "washOn", title: "Degradê de cor", controls: [
      { k: "washWay", t: "choice", label: "A cor", options: [["tint", "Tinge"], ["light", "Ilumina"], ["over", "Sobrepõe"]],
        title: "Tinge: a foto troca de cor e fica com o mesmo brilho. Ilumina: a cor clareia a foto, como luz entrando na câmera. Sobrepõe: ela aumenta o contraste." },
      { k: "washTop", t: "color", label: "Primeira cor" },
      { k: "washEnd", t: "color", label: "Segunda cor" },
      { k: "washAngle", label: "Direção", min: 0, max: 360, step: 5, unit: deg, title: "Para onde a segunda cor fica: " + angle },
      { k: "washForce", label: "Força", min: 0, max: 100, unit: pct }] },
    { toggle: "hazeOn", title: "Brilho difuso", controls: [
      { k: "hazeForce", label: "Força", min: 0, max: 100, unit: pct },
      { k: "hazeFrom", label: "Só acima do brilho", min: 0, max: 95, unit: pct, title: "Em 0%, a foto inteira fica com uma névoa. Mais alto, só as luzes brilham." },
      { k: "hazeSize", label: "Alcance", min: 2, max: 120, unit: px },
      { k: "hazeTint", label: "Tingir o brilho", min: 0, max: 100, unit: pct },
      { k: "hazeInk", t: "color", label: "Cor do brilho", when: P => P.hazeTint > 0 }] },
    { toggle: "decoOn", title: "Enfeites", seed: "decoSeed", controls: [
      { k: "decoKind", t: "select", label: "Desenho", options: [["glint", "Brilhos"], ["glass", "Bolhas de sabão"], ["drop", "Gotas"], ["bokeh", "Luzes desfocadas"], ["hearts", "Luzes em coração"], ["stars", "Luzes em estrela"], ["ribbon", "Fitas de luz"], ["gaze", "Olhos"], ["sigil", "Tribal cromado"]],
        // os desenhos da 1.13.0 à 1.15.0: só aparecem em quem já usa um deles
        old: [["spark", "Brilhos (antigos)"], ["star", "Estrelas (antigas)"], ["heart", "Corações (antigos)"], ["flower", "Flores (antigas)"], ["bubble", "Bolhas (antigas)"], ["light", "Luzes desfocadas (antigas)"], ["ring", "Círculos (antigos)"], ["cloud", "Nuvens (antigas)"], ["eye", "Olhos (antigos)"], ["cross", "Cruzes (antigas)"]],
        title: "Brilhos: nascem nas luzes da própria foto. Bolhas e gotas: a foto aparece torta dentro delas, como no vidro." },
      { k: "decoMany", label: "Quantos", min: 1, max: 80 },
      { k: "decoSize", label: "Tamanho", min: 4, max: 1000, unit: px },
      { k: "decoVary", label: "Tamanhos diferentes", min: 0, max: 100, unit: pct },
      { k: "decoInk", t: "color", label: "Cor", when: inked },
      { k: "decoHues", label: "Variar as cores", min: 0, max: 100, unit: pct, when: P => inked(P) && !["gaze", "sigil"].includes(P.decoKind), title: "Quanto cada um foge da cor escolhida. O branco e o preto não mudam." },
      { k: "decoGlow", label: "Luz em volta", min: 0, max: 100, unit: pct, when: P => inked(P) && P.decoKind !== "gaze" },
      { k: "decoForce", label: "Opacidade", min: 0, max: 100, unit: pct }] },
    { toggle: "lowOn", title: "Baixa resolução", controls: [
      { k: "lowSize", label: "Tamanho do pixel", min: 1, max: 40, unit: px },
      { k: "lowWay", t: "choice", label: "Ampliar", options: [["hard", "Quadradinhos"], ["soft", "Borrado"]], title: "Como a foto pequena volta ao tamanho dela. Borrado: como um vídeo antigo esticado." },
      { k: "lowCrush", label: "JPEG estragado", min: 0, max: 100, unit: pct, title: "A foto salva muitas vezes com pouca qualidade: as cores viram manchas, e aparecem blocos" }] },
    { toggle: "ditherOn", title: "Dithering", controls: [
      { k: "ditherInk", t: "select", label: "Cores", options: [["photo", "As da foto"], ["bw", "Preto e branco"], ["gb", "Game Boy"], ["cga", "PC antigo (CGA)"], ["c64", "Commodore 64"], ["amber", "Monitor âmbar"]],
        title: "A foto fica só com estas cores, misturadas em pontinhos. As telas de um tom só leem o brilho dela; as outras tentam imitar as cores." },
      { k: "ditherTones", label: "Tons de cada cor", min: 2, max: 8, when: P => P.ditherInk === "photo", title: "Quantos tons o vermelho, o verde e o azul têm. Com 2, sobram só as 8 cores puras." },
      { k: "ditherWay", t: "choice", label: "Desenho", options: [["grid", "Grade"], ["loose", "Espalhado"], ["dots", "Retícula"]],
        title: "Grade: o xadrez dos computadores antigos. Espalhado: pontos sem desenho nenhum. Retícula: bolinhas que crescem, como num jornal." },
      { k: "ditherSize", label: "Tamanho dos pontos", min: 1, max: 24, unit: px },
      { k: "ditherForce", label: "Pontinhos", min: 0, max: 100, unit: pct, title: "Em 0%, não há mistura: as cores ficam em manchas lisas" }] },
    { toggle: "vhsOn", title: "Fita VHS", seed: "vhsSeed", controls: [
      { k: "vhsBleed", label: "Cor escorrendo", min: 0, max: 60, unit: px },
      { k: "vhsTrackPos", label: "Posição da faixa", min: 0, max: 100, unit: pct, title: "Também dá para agarrar a faixa na foto e arrastar" },
      { k: "vhsTrackH", label: "Altura da faixa", min: 0, max: 30, unit: pct, title: "Também dá para puxar a beirada da faixa na foto" },
      { k: "vhsTrackShift", label: "Tremor da faixa", min: 0, max: 200, unit: px },
      { k: "vhsDrop", label: "Falhas na fita", min: 0, max: 200 }] },
    { toggle: "interOn", title: "Entrelaçado", controls: [
      { k: "interLine", label: "Espessura das linhas", min: 1, max: 6, unit: px },
      { k: "interShift", label: "Deslocamento", min: 0, max: 60, unit: px },
      { k: "interDark", label: "Escurecer linhas", min: 0, max: 100, unit: pct }] },
    { toggle: "crtOn", title: "Tela de tubo (CRT)", controls: [
      { k: "crtWay", t: "choice", label: "Pontinhos", options: [["slots", "Fendas"], ["dots", "Bolinhas"], ["stripes", "Listras"]],
        title: "Os pontinhos vermelhos, verdes e azuis que formam a imagem. Fendas: os da maioria das TVs. Bolinhas: os das mais antigas e dos monitores. Listras: os das Trinitron." },
      { k: "crtSize", label: "Tamanho", min: 4, max: 40, unit: px, title: "A largura de um trio: um pontinho de cada cor" },
      { k: "crtDots", label: "Força dos pontinhos", min: 0, max: 100, unit: pct },
      { k: "crtLines", label: "Linhas escuras", min: 0, max: 100, unit: pct },
      { k: "crtGlow", label: "Brilho vazando", min: 0, max: 100, unit: pct, title: "Quanto a luz das partes claras se espalha em volta" },
      { k: "crtCurve", label: "Curva do vidro", min: 0, max: 100, unit: pct, title: "Em 0%, a tela é reta e a foto vai até a borda. Numa foto cortada, o vidro fica do tamanho do corte." }] }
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

  /* Uma camada de texto, em grupos; os valores padrão ficam em Lettering.BASE. busy(T) diz se
     o grupo está fazendo alguma coisa, para um fechado não esconder isso. A janela de erro e
     os recortes têm as próprias cores. */
  const bare = T => T.back !== "window" && T.back !== "paper", rows = T => T.say.includes("\n") || T.wrap > 0;
  const TEXT = [
    { title: "Letra", open: true, controls: [
      { k: "font", t: "select", label: "Fonte", options: Object.entries(Lettering.FONTS).map(([k, [name]]) => [k, name]) },
      { k: "size", label: "Tamanho", min: TextBox.SIZE[0], max: TextBox.SIZE[1], unit: px, log: true, title: "A altura de uma maiúscula. Também dá para puxar um canto do texto na foto." },
      { k: "caps", t: "choice", label: "Maiúsculas", options: [["as", "Livre"], ["up", "ABC"], ["low", "abc"], ["mix", "aBc"]] },
      { k: "align", t: "choice", label: "Alinhar", options: [["left", "À esquerda", "alignleft"], ["center", "No meio", "aligncenter"], ["right", "À direita", "alignright"]], when: rows },
      { k: "track", label: "Entre as letras", min: -20, max: 150, unit: pct },
      { k: "lead", label: "Entre as linhas", min: 40, max: 200, unit: pct, when: rows },
      { k: "wrap", label: "Quebrar a linha em", min: 0, max: 60, step: 0.5, text: v => (v ? "" : "livre"), title: "A largura da linha, em alturas de letra. Também dá para puxar um lado do texto na foto." },
      { k: "tall", label: "Esticar para cima", min: 40, max: 300, unit: pct },
      { k: "slant", label: "Inclinar", min: -45, max: 45, unit: deg },
      { k: "arch", label: "Arco", min: -100, max: 100, unit: pct },
      { k: "spin", label: "Girar", min: -180, max: 180, unit: deg, title: "Também dá para girar pela bolinha em cima do texto, na foto" }] },
    { title: "Cor", open: true, controls: [
      { k: "fill", t: "select", label: "Preenchimento", options: [["flat", "Uma cor"], ["fade", "Degradê"], ["chrome", "Cromado"], ["two", "Duas cores alternadas"], ["many", "Uma cor por letra"], ["rainbow", "Arco-íris"], ["none", "Só o contorno"]], when: bare },
      { k: "ink", t: "color", label: "Cor", when: T => T.back !== "paper" && (T.back === "window" || (T.fill !== "many" && T.fill !== "rainbow")) },
      { k: "ink2", t: "color", label: "Segunda cor", when: T => bare(T) && ["fade", "chrome", "two"].includes(T.fill) },
      { k: "back", t: "select", label: "Fundo", options: [["none", "Nenhum"], ["bar", "Tarja"], ["window", "Janela de erro"], ["paper", "Recortes de revista"]],
        title: "Na janela de erro, a primeira linha do texto é o título" },
      { k: "backInk", t: "color", label: "Cor da tarja", when: T => T.back === "bar" }] },
    { title: "Contorno, sombra e brilho", busy: T => T.edge || T.deep || T.glow, controls: [
      { k: "edge", label: "Contorno", min: 0, max: 30, unit: pct, when: bare },
      { k: "edgeInk", t: "color", label: "Cor do contorno", when: T => bare(T) && T.edge > 0 && T.fill !== "none" },
      { k: "edge2", label: "Segundo contorno", min: 0, max: 30, unit: pct, when: T => bare(T) && T.edge > 0 && T.fill !== "none" },
      { k: "edge2Ink", t: "color", label: "Cor do segundo", when: T => bare(T) && T.edge > 0 && T.edge2 > 0 && T.fill !== "none" },
      { k: "deep", label: "Volume", min: 0, max: 100, unit: pct, title: "A letra ganha uma lateral. Um valor baixo faz uma sombra dura.", when: bare },
      { k: "deepTurn", label: "Direção do volume", min: 0, max: 360, step: 5, unit: deg, title: angle, when: T => bare(T) && T.deep > 0 },
      { k: "deepInk", t: "color", label: "Cor do volume", when: T => bare(T) && T.deep > 0 },
      { k: "glow", label: "Brilho", min: 0, max: 100, unit: pct },
      { k: "glowInk", t: "color", label: "Cor do brilho", when: T => T.glow > 0 }] },
    { title: "Glitch do texto", seed: true, busy: T => T.split || T.slice || T.wave || T.melt || T.holes || T.scan || T.pixel || T.blur || T.loose || T.marks, controls: [
      { k: "split", label: "Separação RGB", min: 0, max: 60, unit: pct },
      { k: "splitTurn", label: "Direção da separação", min: 0, max: 360, step: 5, unit: deg, title: angle, when: T => T.split > 0 },
      { k: "slice", label: "Fatias fora do lugar", min: 0, max: 100, unit: pct },
      { k: "wave", label: "Onda", min: 0, max: 100, unit: pct },
      { k: "melt", label: "Tinta escorrendo", min: 0, max: 100, unit: pct, when: bare },
      { k: "holes", label: "Falhas na tinta", min: 0, max: 100, unit: pct },
      { k: "scan", label: "Linhas de TV", min: 0, max: 100, unit: pct },
      { k: "pixel", label: "Pixels", min: 0, max: 20, unit: pct, title: "O tamanho de cada quadradinho, como num texto do Paint ampliado" },
      { k: "blur", label: "Desfoque", min: 0, max: 100, unit: pct },
      { k: "loose", label: "Letras soltas", min: 0, max: 100, unit: pct },
      { k: "marks", label: "Zalgo", min: 0, max: 100, unit: pct, title: "Acentos empilhados em cima e embaixo de cada letra" }] },
    { title: "Cópias", busy: T => T.echo, controls: [
      { k: "echo", label: "Quantas", min: 0, max: 12 },
      { k: "echoLook", t: "select", label: "Como elas são", options: [["same", "Iguais ao texto"], ["solid", "De uma cor só"], ["fade", "Sumindo aos poucos"], ["hollow", "Só o contorno"]], when: T => T.echo > 0 },
      { k: "echoInk", t: "color", label: "Cor das cópias", when: T => T.echo > 0 && (T.echoLook === "solid" || T.echoLook === "fade") },
      { k: "echoX", label: "Distância para o lado", min: -200, max: 200, unit: pct, when: T => T.echo > 0 },
      { k: "echoY", label: "Distância para baixo", min: -200, max: 200, unit: pct, when: T => T.echo > 0 },
      { k: "echoBoth", t: "toggle", label: "Dos dois lados", when: T => T.echo > 0 }] },
    { title: "Enfeites", busy: T => T.charm !== "none", controls: [
      { k: "charm", t: "select", label: "Desenho", options: [["none", "Nenhum"], ["spark", "Brilhos"], ["star", "Estrelas"], ["heart", "Corações"], ["cross", "Cruzes"], ["eye", "Olhos"]] },
      { k: "charms", label: "Quantos", min: 1, max: 30, when: T => T.charm !== "none" },
      { k: "charmInk", t: "color", label: "Cor deles", when: T => T.charm !== "none" }] }
  ];
  for (const c of TEXT.flatMap(g => g.controls)) c.base = Lettering.BASE[c.k];

  // painel Máscara: de quem ela é, a varinha, o pincel e as formas
  const AIM = [
    { k: "aim", t: "select", label: "Vale para", options: [["", "A camada toda"], ...EFFECTS.map(e => [e.toggle, e.title])],
      title: "Nesta edição, um efeito tem uma área só dele. Escolha-o para mexer nela; Limpar tira a área, e ele volta a seguir a máscara da camada." }
  ];
  const SHOW = [{ k: "maskShow", t: "toggle", label: "Listras na área protegida", base: true, keys: "O", title: "Aparecem só na tela, e não na foto exportada" }];
  const WAND = [
    { k: "wandTol", label: "Tolerância de cor", min: 1, max: 100, base: 20, keys: "[ ]", title: "Quanto uma cor pode mudar e ainda ser do mesmo pedaço. Dá para mexer depois do clique: ele se refaz. Também com Shift e a roda do mouse." },
    { k: "wandNear", t: "toggle", label: "Só o pedaço clicado", base: true, title: "Desligado, a varinha pega também o que se parece com ele no resto da foto, como o céu entre as folhas" },
    { k: "wandLook", t: "choice", label: "Ela olha as cores", options: [["photo", "Da foto"], ["glitch", "Do glitch"]], base: "photo",
      title: "Da foto: as de antes do glitch, em que as coisas se separam melhor. Do glitch: as que as curvas desta camada pintam, para pegar só uma delas." }
  ];
  const BRUSH = [
    { k: "size", label: "Tamanho", min: 1, max: 400, unit: px, base: 60, log: true, keys: "[ ]", title: "Também com Shift e a roda do mouse, em cima da foto" },
    { k: "soft", label: "Borda macia", min: 0, max: 100, unit: pct, base: 20, title: "Também com Shift [ e Shift ]" },
    { k: "edges", t: "toggle", label: "Não passar das bordas", base: true, title: "O pincel só pega cores parecidas com a que está no centro dele" },
    { k: "tol", label: "Tolerância de cor", min: 1, max: 100, base: 20 }
  ];
  const SHAPE = [
    { k: "shapeSize", label: "Grossura", min: 1, max: 400, unit: px, base: 6, log: true, keys: "[ ]", title: "Também com Shift e a roda do mouse, em cima da foto" },
    { k: "shapeSoft", label: "Borda macia", min: 0, max: 100, unit: pct, base: 0, title: "Também com Shift [ e Shift ]" },
    { k: "shapeFill", t: "toggle", label: "Preencher", base: false, keys: "P", when: b => b.kind !== "line", title: "Dá para ligar depois de desenhar, enquanto a forma ainda tem os pontos dela" }
  ];
  const MASK = [
    { k: "keep", t: "choice", label: "Na área protegida fica", options: [["below", "O de baixo"], ["color", "Só a cor"]],
      title: "Só a cor: as curvas desta camada valem, mas a destruição não" },
    { k: "hold", t: "toggle", label: "Não escorrer para fora", title: "O Pixel sorting para na borda da área protegida, e não leva para fora o que está dentro dela" }
  ];

  const KEYS = [
    ["G", "Fotos"], ["E", "Editar"], ["Shift E", "Exportadas"], ["← →", "Foto anterior e próxima"], ["T", "Tira de fotos"], ["F", "Só a foto, sem os painéis"], ["F11", "Tela cheia"],
    ["\\", "Ver o original, e voltar"], ["Y", "Original e editado lado a lado"], ["C", "Cortar"], ["A", "Texto na foto"], ["Roda do mouse", "Aproximar"], ["Ctrl 0", "Ajustar à tela"], ["Espaço", "Segurar e arrastar: mover a foto"],
    ["Ctrl Z", "Desfazer"], ["Ctrl Y", "Refazer"], ["Ctrl D", "Clonar a foto, para fazer outra edição dela. Com Shift: a cópia começa sem edição"], ["Ctrl J", "Duplicar a camada"], ["Ctrl Shift N", "Nova camada"], ["Delete", "Apagar a camada"], ["R", "Predefinição ou estilo aleatório"],
    ["M", "Máscara"], ["W", "Varinha da máscara"], ["B", "Pincel da máscara"], ["U", "Formas da máscara, e de novo para a próxima forma"], ["[ ]", "Tamanho do pincel e da linha, ou tolerância da varinha. Shift e a roda do mouse fazem o mesmo"], ["{ }", "Borda macia do pincel e da linha (Shift [ e Shift ])"], ["P", "Preencher a forma"], ["X", "Trocar entre proteger e pôr glitch"], ["Shift", "Segurar: a varinha, o pincel e o balde fazem o contrário, e as formas ficam retas ou com os lados iguais"], ["O", "Listras na área protegida"], ["I", "Info da foto"],
    ["Ctrl O", "Abrir um arquivo"], ["Ctrl E", "Exportar"], ["Ctrl Shift E", "Exportar escolhendo a pasta, o nome e o tipo"], ["L", "Legenda do Instagram"], ["Dois cliques", "Num controle: voltar ao padrão. Num texto da foto: mudar as palavras"],
    ["Shift Clique", "Segurar num efeito, numa predefinição ou num estilo de texto: testar só ele na foto original. Soltar volta para a edição"],
    ["Arrastar na foto", "Em Efeitos: mover a faixa da VHS, onde os riscos começam, a onda, a ponta do eco e o centro da lente. Em Texto: mover, girar e mudar o tamanho"]
  ];

  return { DIRS, LOOSE, CURVE, COLOR, EFFECTS, TEXT, DEVELOP, LAYER, AIM, SHOW, WAND, BRUSH, SHAPE, MASK, KEYS };
})();

if (typeof module !== "undefined") module.exports = Controls;
