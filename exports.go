package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// A tela Exportadas: o app anota cada imagem que grava e mostra as que ainda
// estão no lugar, de qualquer pasta. Também aqui fica a exportação direta para a
// pasta padrão, sem a janela de salvar.

const exportsMax = 5000 // quantas ficam anotadas

// exported é o que fica em exports.json.
type exported struct {
	Files   []string `json:"files"`   // da mais antiga para a mais nova
	Scanned bool     `json:"scanned"` // as de versões que ainda não anotavam já foram procuradas
}

func (a *App) exportsFile() string { return filepath.Join(a.dataDir, "exports.json") }

// loadExports lê a lista. Estragada, ela recomeça e as pastas são olhadas de novo.
func (a *App) loadExports() (e exported) {
	b, err := os.ReadFile(a.exportsFile())
	if err != nil || json.Unmarshal(b, &e) != nil {
		return exported{}
	}
	return e
}

func (e *exported) add(file string) {
	e.Files = slices.DeleteFunc(e.Files, func(f string) bool { return samePath(f, file) })
	e.Files = append(e.Files, file)
	e.Files = e.Files[max(0, len(e.Files)-exportsMax):]
}

// samePath compara como o Windows, que não separa maiúsculas de minúsculas.
func samePath(a, b string) bool { return strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) }

// noteExport anota uma imagem que acabou de ser gravada.
func (a *App) noteExport(file string) error {
	a.exportsMu.Lock()
	defer a.exportsMu.Unlock()
	e := a.loadExports()
	e.add(file)
	return a.writeJSON(a.exportsFile(), e)
}

// Exports devolve as imagens exportadas que ainda existem; a ordem fica com a
// página. Além das anotadas, entram as que estão em dir, a pasta padrão, para uma
// que foi levada para lá não sumir. As pastas de look só são olhadas na primeira
// vez, atrás do que as versões anteriores exportaram.
func (a *App) Exports(dir string, look []string) []Photo {
	a.exportsMu.Lock()
	defer a.exportsMu.Unlock()
	e := a.loadExports()
	if !e.Scanned {
		for _, d := range append([]string{picturesDir()}, look...) {
			for _, f := range exportsIn(d) {
				if !slices.ContainsFunc(e.Files, func(g string) bool { return samePath(f, g) }) {
					e.Files = append([]string{f}, e.Files...)
				}
			}
		}
		e.Scanned = true
		_ = a.writeJSON(a.exportsFile(), e) // sem gravar, só procura de novo na próxima
	}
	list, seen := []Photo{}, map[string]bool{}
	for _, f := range append(e.Files, exportsIn(dir)...) {
		id := strings.ToLower(filepath.Clean(f))
		if st, err := os.Stat(f); err == nil && !st.IsDir() && !seen[id] {
			seen[id] = true
			list = append(list, Photo{Link{st.Name(), f}, photoKey(st), 0, st.ModTime().UnixMilli(), 0, onlyInCloud(st)})
		}
	}
	return list
}

// exportsIn acha numa pasta as imagens com jeito de terem saído do app.
func exportsIn(dir string) []string {
	if dir == "" {
		return nil
	}
	list := []string{}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		file := filepath.Join(dir, e.Name())
		if t := mimeOf(file); e.IsDir() || strings.HasPrefix(e.Name(), ".") || (t != "image/png" && t != "image/jpeg") {
			continue
		}
		if strings.Contains(e.Name(), "-glitch") || signed(file, e) {
			list = append(list, file)
		}
	}
	return list
}

// signed procura o nome do app no começo do arquivo, onde annotate o escreve. Um
// que está só na nuvem não é lido, para o Windows não baixar.
func signed(file string, e os.DirEntry) bool {
	if st, err := e.Info(); err != nil || onlyInCloud(st) {
		return false
	}
	f, err := os.Open(file)
	if err != nil {
		return false
	}
	defer f.Close()
	head, _ := io.ReadAll(io.LimitReader(f, 8<<10))
	return bytes.Contains(head, []byte("glitchyPixel "))
}

// ExportTo escolhe o destino na pasta padrão, sem abrir janela. Um arquivo que já
// existe nunca é trocado: a nova ganha um número.
func (a *App) ExportTo(dir, name string) (*Picked, error) {
	if !isDir(dir) {
		return nil, errors.New("a pasta das exportações não existe")
	}
	name = filepath.Base(name)
	ext := filepath.Ext(name)
	file := filepath.Join(dir, name)
	for i := 2; ; i++ {
		if _, err := os.Lstat(file); errors.Is(err, os.ErrNotExist) {
			break
		} else if err != nil {
			return nil, err
		}
		file = filepath.Join(dir, fmt.Sprintf("%s %d%s", strings.TrimSuffix(name, ext), i, ext))
	}
	return a.setExport(file), nil
}

// ShowInFolder abre a pasta de um arquivo no Windows, com ele escolhido.
func (a *App) ShowInFolder(file string) error {
	if _, err := os.Stat(file); err != nil {
		return err
	}
	return showFile(filepath.Clean(file))
}
