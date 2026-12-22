@echo off
rem Gera o glitchyPixel.exe na pasta do projeto.
cd /d "%~dp0.."
for /f "tokens=2 delims==" %%v in ('findstr /b "const Version" version.go') do set VER=%%~v
set VER=%VER: =%
set VER=%VER:"=%
go run github.com/tc-hib/go-winres@v0.3.3 make --in build/windows/winres.json --file-version %VER% --product-version %VER% || exit /b 1
set CGO_ENABLED=0
go build -trimpath -tags desktop,production -ldflags "-w -s -H windowsgui" -o glitchyPixel.exe . || exit /b 1
echo Pronto: glitchyPixel.exe (%VER%)
