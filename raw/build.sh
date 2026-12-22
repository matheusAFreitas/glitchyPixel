#!/usr/bin/env bash
# Gera frontend/raw/libraw.js e libraw.wasm. Só é preciso rodar ao mudar
# raw.cpp ou a versão do LibRaw: o resultado fica no repositório.
# Precisa do Emscripten (em++ no PATH) e do git.
set -euo pipefail
VERSION=0.22.3
COMMIT=cf02d66eb5c19d4e46df7aee0582e47a4918509a
here=$(cd "$(dirname "$0")" && pwd)
work=${LIBRAW_WORK:-$(mktemp -d)}
src=$work/LibRaw
[ -d "$src" ] || git clone -q --depth 1 -b "$VERSION" https://github.com/LibRaw/LibRaw "$src"
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "o LibRaw $VERSION não é o commit esperado"; exit 1; }
flags=(-O3 -msimd128 -fwasm-exceptions -DLIBRAW_NOTHREADS -DNO_LCMS -DNO_JASPER -w "-I$src")
mkdir -p "$work/obj"
# os arquivos *_ph.cpp são versões vazias, para quem compila sem pós-processamento
find "$src/src" -name '*.cpp' ! -name '*_ph.cpp' -print0 |
  xargs -0 -P "$(nproc)" -I{} sh -c 'f=$1; shift; em++ "$@" -c "$f" -o "'"$work"'/obj/$(basename "$f" .cpp).o"' _ {} "${flags[@]}"
em++ "${flags[@]}" "$here/raw.cpp" "$work"/obj/*.o -o "$here/../frontend/raw/libraw.js" \
  -sMODULARIZE -sEXPORT_NAME=createLibRaw -sENVIRONMENT=worker,node -sFILESYSTEM=0 \
  -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=1MB -sEXPORTED_FUNCTIONS=_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,UTF8ToString
ls -l "$here/../frontend/raw"
