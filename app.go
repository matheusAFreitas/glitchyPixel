package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var mimeTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
	".cr3": "image/x-canon-cr3",
}

// App reúne as funções que a interface chama (window.go.main.App) e serve as
// rotas /api, por onde as fotos passam em binário. Pela ponte normal elas
// virariam base64, pesado demais para uma foto de 32 MP.
type App struct {
	ctx      context.Context
	dataDir  string
	updating atomic.Bool

	mu         sync.Mutex
	photo      string // foto escolhida no diálogo de abrir; só ela é lida
	exportPath string // destino escolhido no diálogo de salvar; só nele o app grava
	lastDir    string
}

// Picked descreve o arquivo escolhido num diálogo.
type Picked struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

func NewApp(dataDir string) *App { return &App{dataDir: dataDir} }

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func (a *App) startDir() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.lastDir != "" {
		return a.lastDir
	}
	// O diálogo do Windows dá erro se a pasta inicial não existir.
	if home, err := os.UserHomeDir(); err == nil {
		dir := filepath.Join(home, "Pictures")
		if st, err := os.Stat(dir); err == nil && st.IsDir() {
			return dir
		}
	}
	return ""
}

// PickPhoto abre o diálogo de abrir. Devolve nil se a pessoa cancelar; senão a
// página busca os bytes em GET /api/photo.
func (a *App) PickPhoto() (*Picked, error) {
	file, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            "Abrir foto",
		DefaultDirectory: a.startDir(),
		Filters:          []runtime.FileFilter{{DisplayName: "Imagens", Pattern: "*.png;*.jpg;*.jpeg;*.webp;*.cr3"}},
	})
	if err != nil || file == "" {
		return nil, err
	}
	return a.setPhoto(file), nil
}

func (a *App) setPhoto(file string) *Picked {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.photo, a.lastDir = file, filepath.Dir(file)
	return &Picked{Name: filepath.Base(file), Type: mimeOf(file)}
}

// PickExport abre o diálogo de salvar. Devolve nil se a pessoa cancelar; senão
// a página manda a imagem pronta em POST /api/export.
func (a *App) PickExport(defaultName string) (*Picked, error) {
	file, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:            "Exportar",
		DefaultDirectory: a.startDir(),
		DefaultFilename:  filepath.Base(defaultName),
		Filters: []runtime.FileFilter{
			{DisplayName: "PNG (sem perda)", Pattern: "*.png"},
			{DisplayName: "JPEG", Pattern: "*.jpg;*.jpeg"},
		},
	})
	if err != nil || file == "" {
		return nil, err
	}
	return a.setExport(file), nil
}

func (a *App) setExport(file string) *Picked {
	// O app só grava PNG e JPEG: outra extensão teria conteúdo trocado.
	if t := mimeOf(file); t != "image/png" && t != "image/jpeg" {
		file += ".png"
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.exportPath, a.lastDir = file, filepath.Dir(file)
	return &Picked{Name: filepath.Base(file), Type: mimeOf(file)}
}

func mimeOf(file string) string { return mimeTypes[strings.ToLower(filepath.Ext(file))] }

func (a *App) presetsFile() string { return filepath.Join(a.dataDir, "presets.json") }

// LoadPresets devolve as predefinições salvas; sem arquivo, uma lista vazia.
func (a *App) LoadPresets() ([]map[string]any, error) {
	b, err := os.ReadFile(a.presetsFile())
	if errors.Is(err, os.ErrNotExist) {
		return []map[string]any{}, nil
	}
	if err != nil {
		return nil, err
	}
	list := []map[string]any{}
	if err := json.Unmarshal(b, &list); err != nil {
		return nil, err
	}
	return list, nil
}

// SavePresets grava a lista inteira de predefinições.
func (a *App) SavePresets(list []map[string]any) error {
	b, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(a.dataDir, 0o755); err != nil {
		return err
	}
	return writeFile(a.presetsFile(), strings.NewReader(string(b)))
}

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/api/photo":
		a.mu.Lock()
		file := a.photo
		a.mu.Unlock()
		b, err := os.ReadFile(file)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", mimeOf(file))
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(b)
	case r.Method == http.MethodPost && r.URL.Path == "/api/export":
		a.mu.Lock()
		file := a.exportPath
		a.exportPath = ""
		a.mu.Unlock()
		if file == "" {
			http.Error(w, "nenhum destino escolhido", http.StatusConflict)
			return
		}
		if err := writeFile(file, r.Body); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		http.NotFound(w, r)
	}
}

// writeFile grava num temporário ao lado e só então troca o nome, para uma
// falha no meio não estragar um arquivo que já existia.
func writeFile(file string, src io.Reader) error {
	tmp, err := os.CreateTemp(filepath.Dir(file), ".glitchypixel-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	n, err := io.Copy(tmp, src)
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("nada para gravar")
	}
	return os.Rename(tmp.Name(), file)
}
