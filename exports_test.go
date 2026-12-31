package main

import (
	"image"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func names(list []Photo) []string {
	out := []string{}
	for _, p := range list {
		out = append(out, p.Name)
	}
	slices.Sort(out)
	return out
}

func TestExports(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", os.Getenv("HOME"))
	a, old, dir := NewApp(t.TempDir(), t.TempDir()), t.TempDir(), t.TempDir()
	write(t, filepath.Join(old, "a-glitch.png"), []byte("x"))
	write(t, filepath.Join(old, "assinada.jpg"), []byte("\xFF\xD8 glitchyPixel 1.9.0"))
	write(t, filepath.Join(old, "foto.jpg"), []byte("\xFF\xD8"))
	write(t, filepath.Join(old, "b-glitch.cr3"), []byte("x"))

	// uma exportação antes de a tela ser aberta não impede a busca pelas antigas
	a.setExport(filepath.Join(old, "nova.png"))
	if rec := do(a, http.MethodPost, "/api/export", []byte("png")); rec.Code != http.StatusNoContent {
		t.Fatal(rec.Code)
	}
	want := []string{"a-glitch.png", "assinada.jpg", "nova.png"}
	for range 2 {
		if got := names(a.Exports("", []string{old, old})); !slices.Equal(got, want) {
			t.Fatalf("%v, queria %v", got, want)
		}
	}
	// a que foi levada para a pasta padrão continua, e a apagada some
	if err := os.Rename(filepath.Join(old, "a-glitch.png"), filepath.Join(dir, "a-glitch.png")); err != nil {
		t.Fatal(err)
	}
	_ = os.Remove(filepath.Join(old, "nova.png"))
	list := a.Exports(dir, nil)
	if got := names(list); !slices.Equal(got, []string{"a-glitch.png", "assinada.jpg"}) {
		t.Fatal(got)
	}
	// uma lista estragada recomeça
	write(t, a.exportsFile(), []byte("{"))
	if got := names(a.Exports(dir, []string{old})); len(got) != 2 {
		t.Fatal(got)
	}
}

func TestExportTo(t *testing.T) {
	a, dir := NewApp(t.TempDir(), t.TempDir()), t.TempDir()
	a.setDir("antes")
	for _, want := range []string{"f-glitch.png", "f-glitch 2.png", "f-glitch 3.png"} {
		p, err := a.ExportTo(dir, "f-glitch.png")
		if err != nil || p.Name != want || p.Type != "image/png" {
			t.Fatal(p, err)
		}
		do(a, http.MethodPost, "/api/export", []byte(want))
		if b, _ := os.ReadFile(filepath.Join(dir, want)); string(b) != want {
			t.Fatalf("%s: %q", want, b)
		}
	}
	if a.lastDir != "antes" {
		t.Error("a pasta padrão mudou onde a janela de abrir começa")
	}
	if _, err := a.ExportTo(filepath.Join(dir, "sumiu"), "f.png"); err == nil {
		t.Error("aceitou uma pasta que não existe")
	}
}

// Nas Exportadas a miniatura é a do arquivo, mesmo que ele tenha sido editado depois.
func TestThumbOwn(t *testing.T) {
	a := NewApp(t.TempDir(), t.TempDir())
	file := write(t, filepath.Join(t.TempDir(), "f.jpg"), jpegOf(t, image.NewGray(image.Rect(0, 0, 8, 8))))
	p, err := a.OpenPhoto(file, 0)
	if err != nil {
		t.Fatal(err)
	}
	write(t, a.editFile(p.Key, ".jpg"), []byte("editada"))
	if b, _, _ := a.thumb(file, 0, false); string(b) != "editada" {
		t.Error("não veio a da edição")
	}
	if b, _, err := a.thumb(file, 0, true); err != nil || string(b) == "editada" {
		t.Error("não veio a do arquivo", err)
	}
}
