package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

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
	dataDir  string // predefinições, preferências e edições
	cacheDir string // miniaturas; pode ser apagada
	updating atomic.Bool

	mu         sync.Mutex
	exportPath string // destino escolhido no diálogo de salvar; só nele o app grava
	lastDir    string // onde os diálogos abrem

	exportsMu sync.Mutex // exports.json: ler, mudar e gravar é um passo só
}

// Picked é o destino escolhido no diálogo de salvar.
type Picked struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

func NewApp(dataDir, cacheDir string) *App { return &App{dataDir: dataDir, cacheDir: cacheDir} }

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	go a.pruneThumbs()
}

func (a *App) setDir(dir string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.lastDir = dir
}

// startDir é a pasta em que os diálogos abrem. O do Windows dá erro se ela não
// existir, e a última pode ter sido num cartão que já saiu.
func (a *App) startDir() string {
	a.mu.Lock()
	dir := a.lastDir
	a.mu.Unlock()
	if !isDir(dir) {
		dir = picturesDir()
	}
	if !isDir(dir) {
		return ""
	}
	return dir
}

// PickPhoto abre o diálogo de abrir. Devolve nil se a pessoa cancelar.
func (a *App) PickPhoto() (*Opened, error) {
	file, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            "Abrir foto",
		DefaultDirectory: a.startDir(),
		Filters:          []runtime.FileFilter{{DisplayName: "Imagens", Pattern: "*.png;*.jpg;*.jpeg;*.webp;*.cr3"}},
	})
	if err != nil || file == "" {
		return nil, err
	}
	return a.OpenPhoto(file, 0)
}

// PickExport abre o diálogo de salvar. Devolve nil se a pessoa cancelar; senão
// a página manda a imagem pronta em POST /api/export. A janela começa em dir, a
// pasta padrão das exportações, se houver uma.
func (a *App) PickExport(dir, defaultName string) (*Picked, error) {
	if !isDir(dir) {
		dir = a.startDir()
	}
	file, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:            "Exportar",
		DefaultDirectory: dir,
		DefaultFilename:  filepath.Base(defaultName),
		Filters: []runtime.FileFilter{
			{DisplayName: "PNG (sem perda)", Pattern: "*.png"},
			{DisplayName: "JPEG", Pattern: "*.jpg;*.jpeg"},
		},
	})
	if err != nil || file == "" {
		return nil, err
	}
	p := a.setExport(file)
	if !samePath(filepath.Dir(file), dir) { // escolheu outra pasta
		a.setDir(filepath.Dir(file))
	}
	return p, nil
}

func (a *App) setExport(file string) *Picked {
	// O app só grava PNG e JPEG: outra extensão teria conteúdo trocado.
	if t := mimeOf(file); t != "image/png" && t != "image/jpeg" {
		file += ".png"
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.exportPath = file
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
		// sai da frente, para a próxima gravação não passar por cima dele
		_ = os.Rename(a.presetsFile(), a.presetsFile()+".bad")
		return nil, err
	}
	return list, nil
}

// SavePresets grava a lista inteira de predefinições.
func (a *App) SavePresets(list []map[string]any) error { return a.writeJSON(a.presetsFile(), list) }

func (a *App) writeJSON(file string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	return writeFile(file, bytes.NewReader(b))
}

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && (r.URL.Path == "/api/photo" || r.URL.Path == "/api/thumb"):
		file := r.URL.Query().Get("f")
		kind, cache := mimeOf(file), "no-store"
		if kind == "" { // só fotos saem por aqui
			http.NotFound(w, r)
			return
		}
		var b []byte
		var err error
		if r.URL.Path == "/api/thumb" {
			// o endereço que a página usa muda quando a foto ou a edição mudam
			n, _ := strconv.Atoi(r.URL.Query().Get("copy"))
			b, kind, err = a.thumb(file, n, r.URL.Query().Has("own"))
			cache = "max-age=31536000, immutable"
		} else {
			b, err = os.ReadFile(file)
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", kind)
		w.Header().Set("Cache-Control", cache)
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
		var x exif
		if b, err := base64.StdEncoding.DecodeString(r.Header.Get("X-Exif")); err == nil {
			x.read(b)
		}
		if err := writeFile(file, x.annotate(r.Body)); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_ = a.noteExport(file) // a imagem está salva; no pior caso, só não aparece nas Exportadas
		w.WriteHeader(http.StatusNoContent)
	default:
		http.NotFound(w, r)
	}
}

// writeFile grava num temporário ao lado, espera ele chegar ao disco e só então
// troca o nome: nem uma falha no meio nem uma queda de energia estragam um
// arquivo que já existia. O antivírus às vezes segura o antigo por um instante,
// então a troca insiste um pouco.
func writeFile(file string, src io.Reader) error {
	tmp, err := os.CreateTemp(filepath.Dir(file), ".glitchypixel-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	n, err := io.Copy(tmp, src)
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if n == 0 {
		return errors.New("nada para gravar")
	}
	for i := 0; ; i++ {
		if err = os.Rename(tmp.Name(), file); err == nil || i == 10 {
			return err
		}
		time.Sleep(100 * time.Millisecond)
	}
}
