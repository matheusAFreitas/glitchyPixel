# glitchyPixel

Editor de fotos feito só para glitch: o visual de câmera circuit-bent, sem a câmera.

Você abre uma foto (CR3 direto da câmera, PNG, JPEG ou WebP), mexe nas curvas e nos efeitos vendo o resultado ao vivo e exporta na resolução total do arquivo.

## Baixar

Na página de **[Releases](../../releases)**: `glitchyPixel-vX.Y.Z.exe`. É um arquivo só, sem instalação: dois cliques e abre. Precisa do Windows 10 ou 11, que já trazem o WebView2.

O arquivo não tem assinatura digital, então o SmartScreen pode avisar na primeira vez: "Mais informações" e depois "Executar assim mesmo".

Para atualizar, clique em **Procurar atualização**: o app baixa a versão nova, confere o SHA-256 e troca o próprio `.exe`, na mesma pasta. O arquivo baixado com a versão no nome vira `glitchyPixel.exe` na primeira vez. Ao abrir, ele também olha se há versão nova, mas nada é baixado sem confirmar.

Atalhos: **Ctrl+O** abre, **Ctrl+E** exporta, **Ctrl+Z** desfaz, **Ctrl+Y** refaz, **F11** tela cheia. Com o pincel da máscara na mão: **Shift** troca entre proteger e pôr glitch, **[** e **]** mudam o tamanho, **Esc** guarda o pincel.

## Compilar

Precisa do [Go](https://go.dev) (a versão está no `go.mod`). No Windows, `scripts\build.bat` gera o `glitchyPixel.exe`.

Para mexer só na interface ou nos efeitos, abra `frontend/index.html` no navegador: funciona sem compilar nada. Só o CR3 precisa de um servidor local, por exemplo `python -m http.server -d frontend`.

O leitor de RAW já vem compilado em `frontend/raw/`. Para refazê-lo, `raw/build.sh`, com o [Emscripten](https://emscripten.org) instalado.

## Publicar uma versão

Escreva as novidades no `CHANGELOG.md`, mude o número em `version.go` e mande para o `main`. O GitHub Actions testa, compila e publica o `.exe` em Releases.

## Revelação do RAW

Ao abrir um CR3, aparece a seção **Revelação do RAW**, que age antes de todos os efeitos: exposição, temperatura, matiz, contraste, altas luzes, sombras e redução de ruído. Ela parte do brilho do JPEG que a câmera guarda dentro do arquivo e do balanço de branco da câmera. Os ajustes são da foto: não entram nas predefinições e voltam a zero na próxima.

Correção de lente, perfis de cor e ajustes locais não existem aqui.

## Máscara

Na seção **Máscara**, escolha **Proteger** e pinte na foto o que deve ficar intacto; **Pôr glitch** devolve o efeito. Para o caminho contrário, clique em **Proteger tudo** e pinte só onde o glitch entra.

Com **Não passar das bordas**, o pincel só pega cores parecidas com a que está no centro dele: passe o centro por cima do poste e o céu em volta fica de fora. Se escapar, diminua a tolerância.

A máscara é da foto: não entra nas predefinições e some ao abrir outra. Ela é aplicada no fim, então o glitch ainda pode arrastar pixels da área protegida para fora dela.

## Efeitos

Eles são aplicados nesta ordem:

1. **Cor**: exposição, contraste, ruído e as curvas R, G e B, que podem subir e descer à vontade.
2. **Pixel sorting**: ordena por brilho os trechos de cada coluna ou linha.
3. **Datamosh**: blocos arrastados por um campo de vetores, como vídeo com quadros perdidos.
4. **Blocos corrompidos**: blocos copiados de outro lugar, esticados ou com canais trocados, como um JPEG quebrado.
5. **Sinal fora de sincronia**: faixas de linhas deslocadas e canais R e B desalinhados.
6. **Arrasto de pixels**: cada coluna repete um pixel até o fim do quadro.
7. **Fita VHS**: cor escorrendo, faixa de tracking e falhas na fita.
8. **Entrelaçado**: um campo de linhas deslocado e escurecido.

A semente controla todos os sorteios: o mesmo número gera sempre o mesmo glitch.

## Predefinições

As de fábrica ficam em `frontend/presets.js`. As que você salva pelo app ficam em `presets.json`, na pasta de dados do app (`%APPDATA%\glitchyPixel` no Windows).

## Estrutura

| Arquivo | O que faz |
| --- | --- |
| `main.go` | Cria a janela e embute a interface no executável |
| `app.go` | Diálogos de abrir e salvar, leitura e gravação das fotos, arquivo de predefinições |
| `update.go` | Procurar e instalar a versão nova |
| `version.go` | Número da versão |
| `frontend/develop.js` | A revelação do RAW: também funções puras, usadas na tela e na exportação |
| `frontend/raw/` | Leitor de RAW (LibRaw em WebAssembly) e o worker que o roda fora da tela |
| `raw/` | A ponte em C++ com o LibRaw e o script que a compila |
| `frontend/engine.js` | Os efeitos: funções puras sobre os pixels, sem interface |
| `frontend/mask.js` | A máscara: pincel, junção com a foto e ampliação para a exportação, também funções puras |
| `frontend/app.js` | Interface: controles, editor de curva, pré-visualização, exportação |
| `frontend/presets.js` | Predefinições de fábrica |
| `frontend/demo.js` | A cena de exemplo que aparece ao abrir |
| `frontend/styles.css`, `frontend/index.html` | Aparência e esqueleto da tela |

## Criar um efeito novo

1. Em `frontend/engine.js`, escreva a função do efeito e chame-a em `run()`, na posição da ordem em que ela deve entrar.
2. Ainda em `frontend/engine.js`, ponha os valores padrão em `BASE`.
3. Em `frontend/app.js`, acrescente uma seção em `SECTIONS` com os controles.

Todo valor em px precisa ser multiplicado pela escala `s`, e todo sorteio deve usar coordenadas da pré-visualização, para o arquivo exportado sair igual ao que aparece na tela.

## Fontes

Michroma e Martian Mono, ambas sob a SIL Open Font License 1.1, incluídas em `frontend/fonts/`.

## Licença

[MIT](LICENSE). O [LibRaw](https://www.libraw.org) 0.22.3, embutido sem mudanças para ler o RAW, é usado sob a [CDDL 1.0](frontend/raw/LICENSE.CDDL); o código-fonte dele está em https://github.com/LibRaw/LibRaw.
