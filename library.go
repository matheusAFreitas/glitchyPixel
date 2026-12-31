package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Navegador de fotos: a página lista pastas, mostra miniaturas (thumbs.go) e
// abre a foto clicada. Aqui também ficam as edições guardadas de cada foto, na
// pasta de dados do app: a foto em si nunca é alterada.

// Link é uma pasta em que dá para clicar.
type Link struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// Place é um atalho na lateral do navegador. Kind: "pictures" ou "card".
type Place struct {
	Link
	Kind string `json:"kind"`
}

// Photo é um arquivo que o app abre, ou uma cópia dele (clones.go). As datas são
// em ms desde 1970.
type Photo struct {
	Link
	Key    string `json:"key"`
	Copy   int    `json:"copy"` // o número da cópia; 0 é a própria foto
	Mod    int64  `json:"mod"`
	Edited int64  `json:"edited"` // quando a edição dela foi guardada; 0 se não há
	Cloud  bool   `json:"cloud"`  // só na nuvem: ler o arquivo faria o Windows baixar
}

// Folder é o conteúdo de uma pasta, só com o que interessa: subpastas e fotos.
type Folder struct {
	Link
	Parents []Link  `json:"parents"` // da raiz até a pasta de cima
	Folders []Link  `json:"folders"`
	Photos  []Photo `json:"photos"`
}

// Places devolve a pasta de imagens e os cartões de câmera ligados agora.
func (a *App) Places() []Place {
	list := []Place{}
	if dir := picturesDir(); isDir(dir) {
		list = append(list, Place{Link{"Imagens", dir}, "pictures"})
	}
	for _, dir := range cameraCards() {
		list = append(list, Place{Link{"Cartão da câmera (" + filepath.VolumeName(dir) + ")", dir}, "card"})
	}
	return list
}

func isDir(dir string) bool {
	st, err := os.Stat(dir)
	return err == nil && st.IsDir()
}

// ListFolder lê uma pasta; a ordem fica com a página. Sem caminho, lê a de imagens.
func (a *App) ListFolder(dir string) (*Folder, error) {
	if dir == "" {
		if dir = picturesDir(); dir == "" {
			return nil, errors.New("não achei a pasta de imagens")
		}
	}
	dir = filepath.Clean(dir)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	f := &Folder{Link: linkTo(dir), Parents: []Link{}, Folders: []Link{}, Photos: []Photo{}}
	for up := dir; filepath.Dir(up) != up; {
		up = filepath.Dir(up)
		f.Parents = append([]Link{linkTo(up)}, f.Parents...)
	}
	edits, copies := a.edits()
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") || strings.HasPrefix(e.Name(), "$") {
			continue
		}
		file := filepath.Join(dir, e.Name())
		st, err := e.Info()
		if err == nil && st.Mode()&os.ModeSymlink != 0 {
			st, err = os.Stat(file)
		}
		switch {
		case err != nil:
		case st.IsDir():
			f.Folders = append(f.Folders, Link{e.Name(), file})
		case mimeOf(file) != "":
			key := photoKey(st)
			for _, n := range append([]int{0}, copies[key]...) {
				id := copyKey(key, n)
				f.Photos = append(f.Photos, Photo{Link{e.Name(), file}, id, n, st.ModTime().UnixMilli(), edits[id], onlyInCloud(st)})
			}
		}
	}
	a.setDir(dir)
	return f, nil
}

func linkTo(dir string) Link {
	if v := filepath.VolumeName(dir); v != "" && filepath.Dir(dir) == dir {
		return Link{v, dir} // raiz de um disco: "C:"
	}
	return Link{filepath.Base(dir), dir}
}

// PickFolder abre o diálogo de escolher pasta, a partir de dir se ela existir.
// Devolve "" se a pessoa cancelar.
func (a *App) PickFolder(title, dir string) (string, error) {
	if !isDir(dir) {
		dir = a.startDir()
	}
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: title, DefaultDirectory: dir})
}

/* ---------- edições guardadas ---------- */

// photoKey identifica uma foto pelo nome, tamanho e data, e não pela pasta. A
// edição acompanha a foto copiada do cartão para o computador, e a foto nova
// que recebe o nome de uma antiga, quando a câmera recomeça a contagem, não
// herda a edição dela.
func photoKey(st os.FileInfo) string {
	id := fmt.Sprintf("%s|%d|%d", strings.ToLower(st.Name()), st.Size(), st.ModTime().Unix())
	sum := sha256.Sum256([]byte(id))
	return hex.EncodeToString(sum[:16])
}

func (a *App) editFile(key, ext string) string { return filepath.Join(a.dataDir, "edits", key+ext) }

// edits diz quando cada edição foi guardada, em ms, e que cópias cada foto tem.
func (a *App) edits() (times map[string]int64, copies map[string][]int) {
	times, copies = map[string]int64{}, map[string][]int{}
	entries, _ := os.ReadDir(filepath.Join(a.dataDir, "edits"))
	for _, e := range entries {
		if key, ok := strings.CutSuffix(e.Name(), ".json"); ok {
			if st, err := e.Info(); err == nil {
				times[key] = st.ModTime().UnixMilli()
			}
		} else if id, ok := strings.CutSuffix(e.Name(), cloneExt); ok {
			if key, n, ok := splitKey(id); ok && n > 0 {
				copies[key] = append(copies[key], n)
			}
		}
	}
	for _, list := range copies {
		slices.Sort(list)
	}
	return times, copies
}

// Opened é a foto que a página vai abrir. Os bytes ela busca em /api/photo.
type Opened struct {
	Link
	Folder string `json:"folder"`
	Type   string `json:"type"` // "folder" se for uma pasta, "" se não for uma foto
	Key    string `json:"key"`
	Copy   int    `json:"copy"`
	Edit   string `json:"edit"` // a edição guardada, em JSON, ou ""
	Info   Info   `json:"info"`
	Exif   []byte `json:"exif"` // o que vai junto na exportação; a página só devolve
}

// OpenPhoto confere se a foto ainda existe e traz a edição guardada dela, ou da
// cópia de número n. Uma cópia que já foi apagada abre a própria foto.
func (a *App) OpenPhoto(file string, n int) (*Opened, error) {
	st, err := os.Stat(file)
	if err != nil {
		return nil, err
	}
	if st.IsDir() {
		return &Opened{Link: linkTo(file), Type: "folder"}, nil
	}
	key := photoKey(st)
	if n > 0 && a.isClone(copyKey(key, n)) {
		key = copyKey(key, n)
	} else {
		n = 0
	}
	edit, err := os.ReadFile(a.editFile(key, ".json"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	dir := filepath.Dir(file)
	a.setDir(dir)
	x := readExif(file)
	return &Opened{Link{st.Name(), file}, dir, mimeOf(file), key, n, string(edit), x.Info, x.block(0, 0)}, nil
}

// SaveEdit guarda a edição de uma foto e a miniatura dela, um JPEG em base64.
// Sem edição, apaga a que havia. Devolve quando foi guardada, em ms, ou 0.
func (a *App) SaveEdit(key, edit, thumb string) (int64, error) {
	_, n, ok := splitKey(key)
	if !ok {
		return 0, errors.New("foto desconhecida")
	}
	if n > 0 && !a.isClone(key) {
		return 0, nil // a cópia foi apagada: não sobra uma edição sem dono
	}
	if edit == "" {
		for _, ext := range []string{".json", ".jpg"} {
			if err := os.Remove(a.editFile(key, ext)); err != nil && !errors.Is(err, os.ErrNotExist) {
				return 0, err
			}
		}
		return 0, nil
	}
	jpg, err := base64.StdEncoding.DecodeString(thumb)
	if err != nil {
		return 0, err
	}
	if err := os.MkdirAll(filepath.Join(a.dataDir, "edits"), 0o755); err != nil {
		return 0, err
	}
	file := a.editFile(key, ".json")
	if err := writeFile(file, strings.NewReader(edit)); err != nil {
		return 0, err
	}
	if len(jpg) > 0 {
		_ = writeFile(a.editFile(key, ".jpg"), bytes.NewReader(jpg)) // sem ela, só a miniatura fica velha
	}
	st, err := os.Stat(file)
	if err != nil {
		return 0, err
	}
	return st.ModTime().UnixMilli(), nil
}

/* ---------- o que o app lembra entre uma abertura e outra ---------- */

func (a *App) settingsFile() string { return filepath.Join(a.dataDir, "settings.json") }

// LoadSettings devolve o que a página guardou (última pasta, recentes, ordem).
// Um arquivo ausente ou estragado não impede o app de abrir.
func (a *App) LoadSettings() map[string]any {
	s := map[string]any{}
	if b, err := os.ReadFile(a.settingsFile()); err == nil {
		_ = json.Unmarshal(b, &s)
	}
	return s
}

// SaveSettings grava as preferências inteiras.
func (a *App) SaveSettings(s map[string]any) error { return a.writeJSON(a.settingsFile(), s) }
