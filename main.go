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
	"github.com/wailsapp/wails/v2/pkg/runtime"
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
	app := NewApp(filepath.Join(config, "glitchyPixel"), filepath.Join(cache, "glitchyPixel"))
	err = wails.Run(&options.App{
		Title:            "glitchyPixel " + Version,
		WindowStartState: options.Maximised,
		Width:            1360, // quando sai do maximizado; cabe em 1080p com escala de 125%
		Height:           780,
		MinWidth:         900,
		MinHeight:        600,
		BackgroundColour: &options.RGBA{R: 0x13, G: 0x13, B: 0x13, A: 255},
		AssetServer:      &assetserver.Options{Assets: assets, Handler: app},
		DragAndDrop:      &options.DragAndDrop{EnableFileDrop: true}, // dá o caminho do que for solto na janela
		OnStartup:        app.startup,
		// duas janelas gravariam a edição da mesma foto uma por cima da outra
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "glitchyPixel",
			OnSecondInstanceLaunch: func(options.SecondInstanceData) {
				if app.ctx != nil { // nil: a primeira ainda está abrindo
					runtime.WindowShow(app.ctx)
				}
			},
		},
		Bind: []interface{}{app},
		Windows: &windows.Options{
			Theme:               windows.Dark,
			DisablePinchZoom:    true, // o gesto amplia a foto, não a janela
			WebviewUserDataPath: filepath.Join(cache, "glitchyPixel", "webview"),
		},
	})
	if err != nil {
		log.Fatal(err)
	}
}
