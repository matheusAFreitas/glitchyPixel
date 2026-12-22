package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func do(a *App, method, path string, body []byte) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	a.ServeHTTP(w, httptest.NewRequest(method, path, bytes.NewReader(body)))
	return w
}

func TestPresets(t *testing.T) {
	a := NewApp(filepath.Join(t.TempDir(), "novo"), t.TempDir())
	if l, err := a.LoadPresets(); err != nil || l == nil || len(l) != 0 {
		t.Fatalf("sem arquivo: %v %v", l, err)
	}
	for _, name := range []string{"Névoa", "Outra"} { // a segunda grava por cima
		if err := a.SavePresets([]map[string]any{{"name": name}}); err != nil {
			t.Fatal(err)
		}
		if l, err := a.LoadPresets(); err != nil || len(l) != 1 || l[0]["name"] != name {
			t.Fatalf("%v %v", l, err)
		}
	}
}

// um arquivo que não dá para ler fica guardado ao lado, em vez de ser apagado
// pela próxima predefinição salva
func TestBrokenPresets(t *testing.T) {
	a := NewApp(t.TempDir(), t.TempDir())
	if err := os.WriteFile(a.presetsFile(), []byte(`[{"name": "Név`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := a.LoadPresets(); err == nil {
		t.Fatal("não avisou")
	}
	if err := a.SavePresets([]map[string]any{{"name": "Nova"}}); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(a.presetsFile() + ".bad"); string(b) != `[{"name": "Név` {
		t.Fatalf("perdeu o arquivo: %q", b)
	}
	if l, err := a.LoadPresets(); err != nil || len(l) != 1 {
		t.Fatalf("%v %v", l, err)
	}
}

func TestExport(t *testing.T) {
	a := NewApp(t.TempDir(), t.TempDir())
	file := filepath.Join(t.TempDir(), "foto.png")
	if w := do(a, "POST", "/api/export", []byte("x")); w.Code != http.StatusConflict {
		t.Fatalf("sem destino: %d", w.Code)
	}
	a.setExport(file)
	if w := do(a, "POST", "/api/export", []byte("imagem")); w.Code != http.StatusNoContent {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if b, _ := os.ReadFile(file); string(b) != "imagem" {
		t.Fatalf("gravou %q", b)
	}
	// o destino vale uma vez só, e um corpo vazio não apaga o que existia
	if w := do(a, "POST", "/api/export", []byte("x")); w.Code != http.StatusConflict {
		t.Fatalf("destino reaproveitado: %d", w.Code)
	}
	a.setExport(file)
	do(a, "POST", "/api/export", nil)
	if b, _ := os.ReadFile(file); string(b) != "imagem" {
		t.Fatalf("estragou o arquivo: %q", b)
	}
}

func TestExportExtension(t *testing.T) {
	a := NewApp(t.TempDir(), t.TempDir())
	for in, want := range map[string]string{"a": "a.png", "a.tif": "a.tif.png", "a.JPG": "a.JPG"} {
		if got := a.setExport(in).Name; got != want {
			t.Errorf("%s: %s, esperava %s", in, got, want)
		}
	}
}
