// glitchyPixel: editor de fotos para glitch.
// A interface (frontend/) vai embutida no executável; app.go cuida do que a
// página não faz sozinha: diálogos nativos, gravar arquivos e predefinições.
package main

import (
	"embed"
	"io/fs"
	"log"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend
var embedded embed.FS

func main() {
	assets, err := fs.Sub(embedded, "frontend")
	if err != nil {
		log.Fatal(err)
	}
	if self, err := os.Executable(); err == nil {
		if old := finishUpdate(self, os.Args[1:]); old != "" {
			go removeOld(old)
		}
	}
	config, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(err)
	}
	// Pasta fixa: por padrão o WebView2 cria uma para cada nome de .exe, e o
	// nosso muda de nome a cada versão.
	cache, err := os.UserCacheDir()
	if err != nil {
		cache = config
	}
	app := NewApp(filepath.Join(config, "glitchyPixel"))
	err = wails.Run(&options.App{
		Title:            "glitchyPixel " + Version,
		Width:            1480,
		Height:           940,
		MinWidth:         900,
		MinHeight:        600,
		BackgroundColour: &options.RGBA{R: 0x11, G: 0x11, B: 0x14, A: 255},
		AssetServer:      &assetserver.Options{Assets: assets, Handler: app},
		OnStartup:        app.startup,
		Bind:             []interface{}{app},
		Windows: &windows.Options{
			Theme:               windows.Dark,
			WebviewUserDataPath: filepath.Join(cache, "glitchyPixel", "webview"),
		},
	})
	if err != nil {
		log.Fatal(err)
	}
}
