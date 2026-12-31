# glitchyPixel

Editor de fotos feito só para glitch: o visual de câmera circuit-bent, sem a câmera.

Você escolhe uma foto dentro do app (CR3 direto da câmera, PNG, JPEG ou WebP), empilha camadas de glitch vendo o resultado ao vivo e exporta na resolução total do arquivo.

## Baixar

Na página de **[Releases](../../releases)**: `glitchyPixel-vX.Y.Z.exe`. É um arquivo só, sem instalação: dois cliques e abre. Precisa do Windows 10 ou 11, que já trazem o WebView2.

O arquivo não tem assinatura digital, então o SmartScreen pode avisar na primeira vez: "Mais informações" e depois "Executar assim mesmo".

Para atualizar, clique em **Procurar atualização**: o app baixa a versão nova, confere o SHA-256 e troca o próprio `.exe`, na mesma pasta. O arquivo baixado com a versão no nome vira `glitchyPixel.exe` na primeira vez. Ao abrir, ele também olha se há versão nova, mas nada é baixado sem confirmar.

## Fotos

A tela **Fotos** (tecla **G**) mostra as pastas e as miniaturas. As que você já editou ficam no topo da lista. Um clique abre a foto no editor, onde as outras da mesma pasta ficam numa tira embaixo: clique nelas ou use as setas do teclado. Um cartão de câmera ligado ao computador aparece sozinho na lateral.

A edição de cada foto é guardada sozinha, em `%APPDATA%\glitchyPixel\edits`, e volta quando a foto é aberta de novo. As fotos editadas têm um ponto rosa e a miniatura já com o glitch. O arquivo da foto nunca é alterado. Se o app fechar com uma foto no editor, mesmo por queda de energia, ele reabre nela.

O app reconhece a foto pelo nome, tamanho e data, e não pela pasta. Copiar ou mover o arquivo não perde a edição; mudar o nome ou salvar por cima, sim.

Para testar várias edições da mesma foto, use **Clonar** (**Ctrl+D**), no topo do editor ou em cima da foto na tela **Fotos**. A cópia começa com a edição que a foto tem, ou sem edição, com **Shift**, e daí em diante cada uma segue sozinha. O arquivo não é duplicado: a cópia é só mais uma edição guardada. Ela fica ao lado da foto, com o seu número, e a lixeira apaga só ela.

No editor, a aba **Info** (tecla **I**) mostra o que a câmera anotou no arquivo: câmera, lente, distância focal, velocidade, abertura e ISO.

## Camadas

Cada camada é um glitch completo, com as suas curvas, os seus efeitos e a sua máscara. Ela pode partir de tudo que está abaixo, destruindo o que as outras camadas fizeram, ou da foto original, e se mistura ao resto pela opacidade e pelo modo de mistura. Arraste para mudar a ordem, clique duas vezes no nome para renomear e use o olho para esconder.

A barra embaixo da curva mostra as cores que ela produz. Quando a curva lê o brilho, é uma faixa só. Quando lê cada canal, são quatro: uma para cada canal e, embaixo, a soma das três, com as cores que estão na foto. Passe o mouse nas barras para acender na foto só o que aquele ponto da curva controla. Com o mouse em cima da foto é o contrário: a curva e a barra marcam onde aquela cor cai e o que ela vira.

Cada curva tem o seu **Traçado**, que é como ela liga os pontos: **Reto**, **Suave** ou **Degrau**. A escolha vale só para o canal escolhido em cima, o desenho no botão de cada canal mostra o dele, e **Nas três** leva esse traçado para as outras duas curvas.

Para mexer só numa parte das cores, arraste na barra e marque um trecho. No gráfico, arrastar para cima ou para baixo leva o trecho inteiro, um clique nele põe um ponto, e **Sortear**, **Inverter** e **Zerar** também ficam só ali; o resto da curva não muda. As beiradas do trecho podem ser puxadas. **Esc** ou um clique fora dele devolve a curva inteira. O trecho fica no mesmo lugar quando você troca de canal.

No editor, a roda do mouse aproxima, dois cliques num controle voltam ao padrão e o **?** no topo mostra todos os atalhos.

## Testar sem mexer na edição

Com **Shift**, segure o clique num efeito, numa predefinição ou num estilo de texto: a foto original aparece só com ele. Ao soltar o Shift ou o mouse, a edição volta como estava, e o teste não entra no desfazer. Um efeito é testado com os ajustes que ele tem na camada escolhida.

## Textos

**Texto** (tecla **A**) põe uma frase em cima da foto, com a cara dos textos de edits. São 22 estilos prontos: Dreamcore, Weirdcore, Breakcore, Glitchcore, Zalgo, Erro, Old web, Webcore, Vaporwave, Y2K, Bubble, Cybersigilism, Phonk, Scenecore, VHS, Câmera, Cinema, Recortes, Grunge, Frutiger Aero, Negativo e Acid. Escreva por cima da frase que já vem, ou peça **Outra frase**. Trocar de estilo não mexe nas palavras que você escreveu, nem no lugar e no tamanho que você escolheu.

Na própria foto, arraste o texto para mudar de lugar, puxe um canto para mudar o tamanho, um lado para dizer onde a linha quebra e a bolinha de cima para girar. Dois cliques nele voltam para as palavras. Enquanto ninguém mexe no tamanho, o texto quebra a linha e encolhe sozinho para caber na foto.

Cada texto é uma camada. Em cima das outras, ele fica inteiro. Com **O glitch pega no texto**, ou arrastado para baixo na lista, ele é estragado junto com a foto. A mistura, a opacidade e a máscara também valem para ele: com a varinha, um clique num prédio esconde o pedaço que cai ali, e o texto passa para trás do prédio.

Na aba **Texto** ficam a letra, as cores, o contorno, o volume, o brilho, o glitch das próprias letras, as cópias e os enfeites. **Aleatório** (tecla **R**) inventa um estilo, e **Salvar** guarda o seu, no mesmo arquivo das predefinições.

## Comparar e cortar

**Original** (tecla **\\**) troca entre a foto original e a editada. **Lado a lado** (tecla **Y**) mostra as duas, e o zoom vale para ambas.

**Cortar** (tecla **C**) tem proporções prontas, em pé e deitadas, a da própria foto e o corte livre. O glitch é sempre feito na foto inteira e cortado no fim, então mudar o corte não muda o desenho dele. O corte é da foto e não entra nas predefinições.

## Exportar

**Exportar** (**Ctrl+E**) salva em PNG, sem perda, ou em JPEG: escolha o tipo na janela de salvar. O arquivo leva o que a câmera anotou na original: câmera, lente, distância focal, velocidade, abertura, ISO, data e, se estiverem lá, o autor e os direitos autorais. A localização, os números de série e o nome do dono da câmera ficam de fora.

A tela **Exportadas** (**Shift+E**) mostra só as imagens que saíram do app, de qualquer pasta. Um clique abre a imagem grande, e dali dá para achar o arquivo na pasta dele ou levar a imagem para o editor. As movidas para outro lugar ou apagadas saem da lista, a não ser que estejam na pasta padrão.

Na mesma tela você escolhe a **pasta padrão**. Com ela, Exportar salva direto, em PNG, e nunca troca um arquivo que já existe: o novo ganha um número. O botão ao lado de Exportar (**Ctrl+Shift+E**) abre a janela de salvar, para escolher outra pasta, o nome ou JPEG.

Num Windows mais antigo, as propriedades de um PNG só mostram a data, embora o resto também esteja no arquivo. As de um JPEG mostram tudo.

## Legenda do Instagram

**Legenda** (tecla **L**) monta o texto do post: a sua frase em um dos 19 estilos de letra, a abertura, a distância focal, o ISO e as hashtags. **Copiar texto** leva tudo para a área de transferência, e postar é com você. Cada dado da foto pode ser desligado ou corrigido à mão. O estilo e as hashtags ficam para as próximas fotos, e a frase fica guardada com a foto dela.

## Compilar

Precisa do [Go](https://go.dev) (a versão está no `go.mod`). No Windows, `scripts\build.bat` gera o `glitchyPixel.exe`.

Para mexer só na interface ou nos efeitos, rode `python -m http.server -d frontend` e abra http://localhost:8000: o editor funciona no navegador sem compilar nada, menos a tela de fotos e as edições guardadas.

O leitor de RAW já vem compilado em `frontend/raw/`. Para refazê-lo, `raw/build.sh`, com o [Emscripten](https://emscripten.org) instalado.

## Publicar uma versão

Escreva as novidades no `CHANGELOG.md`, mude o número em `version.go` e mande para o `main`. O GitHub Actions testa, compila e publica o `.exe` em Releases.

## Revelação do RAW

Num CR3, a **Foto** no fim da lista de camadas tem os ajustes da revelação, que age antes de todas as camadas: exposição, temperatura, matiz, contraste, altas luzes, sombras e redução de ruído. Ela parte do brilho do JPEG que a câmera guarda dentro do arquivo e do balanço de branco da câmera. Os ajustes são da foto e não entram nas predefinições.

Correção de lente, perfis de cor e ajustes locais não existem aqui.

## Máscara

A máscara diz em que partes da foto o glitch entra. Ela é da camada: tudo que a camada faz fica de fora da área protegida. Para um efeito pegar só num pedaço da foto, clique em **Passar para outra camada**, na aba **Efeitos**, e faça a máscara dela. Numa edição antiga em que um efeito já tinha uma área só dele, ela continua valendo, e **Vale para**, na aba **Máscara**, serve para mudá-la ou tirá-la.

Escolha **Proteger**, para marcar o que fica livre, ou **Pôr glitch**, para marcar onde ele entra. Numa área nova, **Pôr glitch** tira o glitch de todo o resto. A tecla **X** troca entre os dois. As três ferramentas fazem as duas coisas:

- A **Varinha** (tecla **W**) pega um pedaço inteiro com um clique, como o céu ou uma parede, mesmo com neblina, ruído ou uma cor que muda aos poucos. Se ela pegar coisa demais, baixe a tolerância, e o clique se refaz. Se faltar um pedaço, clique nele também, ou desligue **Só o pedaço clicado** para ela pegar o que é parecido na foto toda, como o céu entre as folhas. Para separar uma árvore do céu, clique no céu, que é mais liso.
- O **Pincel** (tecla **B**) vai de 1 a 400 px. Com **Não passar das bordas**, ele só pega cores parecidas com a que está no centro dele: passe o centro por cima do poste e o céu em volta fica de fora. Se escapar, diminua a tolerância.
- As **Formas** (tecla **U**, e de novo para passar à próxima) são linha, retângulo, elipse e pontos ligados, com a grossura que você quiser. Com **Shift**, a linha fica reta e os lados ficam iguais. Nos pontos ligados, clique no primeiro para fechar ou aperte **Enter** para deixar aberto. Depois de desenhar, a forma continua na mão: puxe os pontos, mova pelo meio, mude a grossura ou ligue **Preencher** (tecla **P**). **Enter** solta, e **Delete** apaga. O balde enche o que um contorno fecha, também um feito de várias linhas ou com o pincel.

As teclas **[** e **]**, ou **Shift** e a roda do mouse em cima da foto, mudam o tamanho do pincel, a grossura da linha ou a tolerância da varinha. **Shift [** e **Shift ]** mudam a borda macia.

Com a aba aberta, listras claras e escuras mostram o que já está protegido, também com a camada escondida ou com o original na tela. Elas não vão para a foto exportada, e a tecla **O** desliga.

A máscara é da foto e não entra nas predefinições. O pixel sorting para na borda da área protegida e não leva para fora o que está dentro dela, a não ser que você desligue **Não escorrer para fora**. Os outros efeitos ainda podem trazer pixels de lá, porque a máscara só é aplicada depois deles.

## Efeitos

Dentro de uma camada, eles são aplicados nesta ordem:

1. **Cor**: exposição, contraste, ruído e as curvas R, G e B, que podem subir e descer à vontade. Elas leem o brilho da foto, que é pintada por cima, ou cada canal separado, o que mexe nas cores que ela já tem.
2. **Céu**: acha o céu da foto e põe outro no lugar, com as cores que você escolher, nuvens e sol. Postes, fios, prédios e árvores ficam na frente. O sol pode bater na lente ou ser o listrado do synthwave. Onde o app errar o céu, a máscara resolve.
3. **Água**: alaga a foto até a altura que você quiser. O que está acima da linha reflete nela, e a luz do sol desenha no fundo.
4. **Cor falsa**: o medidor de exposição das câmeras, com as cores do Expert RAW. Cada faixa de brilho ganha uma cor chapada, do roxo no escuro ao vermelho no que estoura, e entre elas fica um cinza liso ou a própria foto. Dá para alargar as faixas até elas se encostarem, deslocá-las e girar todas as cores.
5. **Pixel sorting**: ordena por brilho os trechos de cada coluna ou linha. Em **Cores afetadas**, um clique numa cor faz o efeito não mexer nela: o que é dessa cor fica no lugar, e nada passa por cima. Dois cliques fazem o contrário, e ele mexe só nela. Com o mouse na foto, a cor debaixo dele fica marcada na lista.
6. **Erro de bits**: embaralha os 8 bits de cada cor, como numa câmera com os fios trocados por dentro. O defeito pega a foto inteira ou só algumas faixas, e dá para deixar o vermelho, o verde ou o azul de fora.
7. **Circuit bending**: uma câmera de brinquedo com os fios da cor soltos. O brilho chega certo e a cor estoura: o cinza vira verde, e o ruído pula entre azul, vermelho e magenta. Dá para soltar um fio só, cortar os dois, e aí tudo fica de uma cor, ou girar todas as cores de uma vez. As **Faixas no brilho** partem a luz em curvas de nível.
8. **Datamosh**: blocos arrastados por um campo de vetores, como vídeo com quadros perdidos.
9. **Blocos corrompidos**: blocos copiados de outro lugar, esticados ou com canais trocados, como um JPEG quebrado.
10. **Fora de sincronia**: faixas de linhas deslocadas e canais R e B desalinhados.
11. **Arrasto de pixels**: cada coluna repete um pixel até o fim do quadro. Em **Direções**, cada seta liga e desliga sozinha: com ↓ e ↑ ligadas, os riscos saem por baixo e por cima, e o meio da foto fica inteiro. Com **Começa em: Contorno**, eles nascem na borda do que está na foto, como o alto de um prédio, e não passam por cima dele. O app acha essa borda sozinho, uma para cada direção; onde ele errar, use **Desenhar na foto**. A **Imprecisão** diz quanto cada risco erra a borda, para eles não saírem todos exatamente da mesma linha.
12. **Eco (feedback)**: repete a foto dentro dela mesma, como uma câmera que filma a própria TV. Cada cópia é a anterior outra vez reduzida, girada e deslocada, com outra cor. Em **Repetir**, **O claro** ou **O escuro** faz só essa parte da foto deixar um rastro, por trás dela mesma.
13. **Separação RGB**: o vermelho, o verde e o azul vão cada um para um lado e deixam franjas nas bordas. Em **Lente**, eles se afastam de um ponto da foto, e o que está em volta dele fica inteiro.
14. **Onda**: entorta a foto em curvas, como um sinal analógico com interferência. As linhas andam para os lados, as colunas para cima e para baixo, ou as duas. A **Variação** faz as ondas crescerem, sumirem e mudarem de passo, e **Separar as cores** faz o vermelho, o verde e o azul ondularem um atrás do outro.
15. **Lente**: olho de peixe, que estufa o meio da foto, e cantos que escurecem ou clareiam. Numa foto cortada, os cantos são os do corte.
16. **Degradê de cor**: duas cores de um lado ao outro da foto, que a tingem, a iluminam ou se sobrepõem a ela.
17. **Brilho difuso**: a luz das partes claras vaza em volta. Com o limite em 0%, a foto inteira ganha uma névoa.
18. **Enfeites**: brilhos que nascem nas luzes da própria foto, bolhas de sabão e gotas que entortam o que está atrás, luzes desfocadas (redondas, em coração ou em estrela), fitas de luz, olhos e um tribal cromado.
19. **Baixa resolução**: a foto encolhe, é salva num JPEG ruim e volta ao tamanho, em quadradinhos ou borrada.
20. **Dithering**: refaz a foto com poucas cores, misturadas em pontinhos. Elas podem ser as da própria foto ou as de uma tela antiga: preto e branco, Game Boy, PC com CGA, Commodore 64 ou monitor âmbar.
21. **Fita VHS**: cor escorrendo, faixa de tracking e falhas na fita.
22. **Entrelaçado**: um campo de linhas deslocado e escurecido.
23. **Tela de tubo (CRT)**: a foto como numa TV antiga vista de perto, feita de pontinhos vermelhos, verdes e azuis. O brilho das partes claras vaza em volta, e o vidro pode ser curvo. Numa foto cortada, ele fica do tamanho do corte.

**Passar para outra camada** leva o efeito, com os ajustes dele, para uma camada nova. Lá, a máscara, a mistura e a opacidade valem só para ele. A foto continua igual, a não ser que ele estivesse no meio de outros efeitos: como cada camada age depois da de baixo, ele passa a vir por último.

Com a aba **Efeitos** aberta, o que tem um lugar na foto pode ser arrastado nela mesma: a faixa da fita VHS, que anda pelo meio e muda de altura pelas beiradas, a linha ou o contorno em que os riscos do arrasto começam, a onda, que anda ao longo dela e ganha força para o lado, a ponta do eco e o centro da separação em lente. Passe o mouse por cima para ver o que dá para pegar.

Cada efeito que tem algo de aleatório tem o seu **Sorteio**. O mesmo número faz sempre o mesmo desenho, e trocar um não mexe nos outros. **Sortear todos os efeitos** troca os números dos que estão ligados, e também o do ruído.

## Predefinições

A lista tem três grupos: **Suas**, **Glitch** e **Estéticas**, com a cara dos edits de cada estética da internet: Y2K, Frutiger Aero, Frutiger Metro, Dreamcore, Weirdcore, Liminal Space, Digicam, Vaporwave, Synthwave, Webcore, Cybercore, Chromecore, Cybersigilism, Breakcore, Scenecore, Grunge, Fairycore e Lovecore. Várias têm um estilo de texto com o mesmo nome.

Quando uma estética tem enfeites, eles vêm em uma camada só deles, em cima da outra, e nem a baixa resolução nem o ruído estragam o desenho. Outra predefinição na mesma camada troca as duas.

Uma predefinição guarda o glitch de uma camada ou a pilha inteira. As de fábrica ficam em `frontend/presets.js`; as que você salva, em `%APPDATA%\glitchyPixel\presets.json`.

**Aleatória** (tecla **R**) inventa um visual para a foto aberta, com curvas e efeitos, e põe na camada escolhida sem salvar nada. As trocas de cor caem onde a foto tem o que mostrar, e cada ideia é testada numa miniatura antes de aparecer: a que sairia apagada ou irreconhecível dá lugar a outra. O **Salvar** guarda a que você gostar, e o Ctrl+Z volta ao que estava.

## Estrutura

| Arquivo | O que faz |
| --- | --- |
| `main.go` | Cria a janela e embute a interface no executável |
| `app.go` | Diálogos de abrir e salvar, leitura e gravação das fotos, arquivo de predefinições |
| `library.go`, `places_*.go` | Pastas, cartões de câmera, a edição guardada de cada foto e as preferências |
| `clones.go` | As cópias de uma foto: a mesma foto, com várias edições |
| `exports.go` | A lista das imagens exportadas e a pasta padrão delas |
| `thumbs.go` | Miniaturas, inclusive a que vem dentro do CR3 |
| `info.go`, `meta.go` | O que a câmera anotou no arquivo: ler, para a aba Info, e levar para a foto exportada |
| `update.go` | Procurar e instalar a versão nova |
| `version.go` | Número da versão |
| `frontend/develop.js` | A revelação do RAW: também funções puras, usadas na tela e na exportação |
| `frontend/raw/` | Leitor de RAW (LibRaw em WebAssembly) e o worker que o roda fora da tela |
| `raw/` | A ponte em C++ com o LibRaw e o script que a compila |
| `frontend/engine.js` | Os efeitos: funções puras sobre os pixels, sem interface |
| `frontend/mask.js` | A máscara: pincel, junção com a foto e ampliação para a exportação, também funções puras |
| `frontend/wand.js` | A varinha: acha o pedaço da foto que foi clicado, também só com funções puras |
| `frontend/shape.js` | As formas da máscara e o balde, também só com funções puras |
| `frontend/contour.js` | Acha o contorno de onde sai o arrasto de pixels, também só com funções puras |
| `frontend/crop.js` | O corte: proporções e o arrastar das bordas |
| `frontend/layers.js` | Empilha as camadas: modos de mistura, o que recalcular a cada mudança e a exportação |
| `frontend/lettering.js` | Os textos em cima da foto: o lugar de cada letra, o desenho e o estrago delas |
| `frontend/textbox.js` | O quadro do texto na foto: mover, girar, mudar o tamanho e caber, só com funções puras |
| `frontend/worker.js` | Roda as camadas fora da tela, para ela não travar |
| `frontend/app.js` | O editor: o que está sendo editado, desfazer, edição guardada, painéis, abrir e exportar |
| `frontend/library.js` | A tela de fotos e a tira do editor |
| `frontend/exports.js` | A tela das exportadas, a imagem grande e a escolha da pasta padrão |
| `frontend/caption.js`, `frontend/post.js` | O texto do post: as letras e a montagem, em funções puras, e a janela |
| `frontend/stage.js`, `frontend/curve.js` | A foto no meio (zoom, mover, ferramentas) e o editor de curva |
| `frontend/controls.js`, `frontend/ui.js` | A lista de controles de cada painel e as peças que os desenham |
| `frontend/presets.js`, `frontend/styles.js` | As predefinições de fábrica e os estilos de texto, com as frases deles |
| `frontend/random.js` | Inventa uma predefinição para a foto aberta, ou um estilo de texto, também só com funções puras |
| `frontend/demo.js` | A foto de exemplo |
| `scripts/` | Compilar e testar: as contas (`*.test.js`, com `node --test`) e o `.exe` num Windows (`e2e.js`, `e2e_update.js`) |
| `frontend/styles.css`, `frontend/index.html` | Aparência e esqueleto da tela |

## Criar um efeito novo

1. Em `frontend/engine.js`, escreva a função do efeito e chame-a em `run()`, na posição da ordem em que ela deve entrar: por `through()`, se ela lê de um array e escreve em outro, ou por `within()`, se mexe no próprio. São eles que mantêm a área que o efeito tem numa edição antiga.
2. Ainda em `frontend/engine.js`, ponha os valores padrão em `BASE`.
3. Em `frontend/controls.js`, acrescente uma entrada em `EFFECTS` com os controles. Um controle que nem sempre faz diferença pode ter um `when`, e some quando não faz. A lista segue a ordem de `run()`, e o botão **Passar para outra camada** aparece sozinho.
4. Se o efeito tiver algo de aleatório, crie em `BASE` uma chave para o sorteio dele, com valor `null`, leia-a com `seedOf()` e ponha o nome dela em `seed`, na entrada de `EFFECTS`.

Todo valor em px precisa ser multiplicado pela escala `s`, e todo sorteio deve usar coordenadas da pré-visualização, para o arquivo exportado sair igual ao que aparece na tela.

## Criar um estilo de texto novo

Em `frontend/styles.js`, acrescente uma entrada em `TEXT_STYLES`, com as frases em `say` e, em `text`, só o que difere de `Lettering.BASE`. `place` é o lugar dele, de `[0, 0]`, no alto à esquerda da foto, a `[1, 1]`, embaixo à direita, e `mode` é a mistura da camada. `size` é a altura de uma maiúscula, e as outras medidas são partes dela: por isso o texto cresce com tudo que tem.

## Créditos

Ideia, direção e testes: [matheusAFreitas](https://github.com/matheusAFreitas). Boa parte do app saiu dos pedidos dele, com o app em uso: as camadas, as fotos escolhidas dentro do app, o corte, um traçado para cada curva, o trecho marcado na barra, agarrar os efeitos na própria foto, o limite de cada efeito e os textos.

## Fontes

As da interface são a Michroma e a Saira Semi Condensed. As dos textos são 24, da Anton à VT323. Todas são livres para usar e distribuir, sob a SIL Open Font License 1.1 ou a Apache License 2.0, e os autores e as licenças estão em [LICENCAS.txt](frontend/fonts/LICENCAS.txt).

## Licença

[MIT](LICENSE). O [LibRaw](https://www.libraw.org) 0.22.3, embutido sem mudanças para ler o RAW, é usado sob a [CDDL 1.0](frontend/raw/LICENSE.CDDL); o código-fonte dele está em https://github.com/LibRaw/LibRaw.
