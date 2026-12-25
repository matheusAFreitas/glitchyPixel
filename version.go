package main

// Version é a versão do app. Mudar este valor no main publica uma release nova
// (ver .github/workflows/build.yml), com as notas do CHANGELOG.md.
// É var, e não const, para o teste de atualização poder compilar uma antiga.
var Version = "1.13.0"
