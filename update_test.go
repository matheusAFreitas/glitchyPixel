package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"0.2.0", "0.1.9", true}, {"0.10.0", "0.9.0", true}, {"1.0.0", "1.0.0", false}, {"0.1.0", "0.2.0", false}, {"abc", "0.1.0", false}, {"", "0.1.0", false}} {
		if got := newer(c.a, c.b); got != c.want {
			t.Errorf("newer(%q, %q) = %v", c.a, c.b, got)
		}
	}
}

// fakeGitHub publica a versão 99.0.0 com esse conteúdo e essa soma.
func fakeGitHub(t *testing.T, content, sum string) {
	t.Helper()
	mux := http.NewServeMux()
	srv := httptest.NewServer(mux)
	mux.HandleFunc("/latest", func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprintf(w, `{"tag_name":"v99.0.0","body":"notas","assets":[
			{"name":"glitchyPixel-v99.0.0.exe","browser_download_url":"%[1]s/exe"},
			{"name":"SHA256SUMS.txt","browser_download_url":"%[1]s/sums"}]}`, srv.URL)
	})
	mux.HandleFunc("/exe", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, content) })
	mux.HandleFunc("/sums", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintf(w, "%s  glitchyPixel-v99.0.0.exe\n", sum) })
	before := updateAPI
	updateAPI = srv.URL + "/latest"
	t.Cleanup(func() { updateAPI = before; srv.Close() })
}

func sumOf(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }

func read(t *testing.T, file string) string {
	t.Helper()
	b, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestInstallLatest(t *testing.T) {
	fakeGitHub(t, "novo", sumOf("novo"))
	for _, c := range []struct{ self, target, old string }{
		{"glitchyPixel-v0.1.0.exe", "glitchyPixel.exe", "glitchyPixel-v0.1.0.exe"},
		{"glitchyPixel.exe", "glitchyPixel.exe", "glitchyPixel.exe.old"},
		{"meu glitch.exe", "meu glitch.exe", "meu glitch.exe.old"},
	} {
		dir := t.TempDir()
		self := filepath.Join(dir, c.self)
		if err := os.WriteFile(self, []byte("velho"), 0o755); err != nil {
			t.Fatal(err)
		}
		last := -1
		exe, old, err := installLatest(self, func(p int) { last = p })
		if err != nil {
			t.Fatal(err)
		}
		if exe != filepath.Join(dir, c.target) || old != filepath.Join(dir, c.old) || last != 100 {
			t.Errorf("%s: exe %s, sobra %s, progresso %d", c.self, exe, old, last)
		}
		if read(t, exe) != "novo" || read(t, old) != "velho" {
			t.Errorf("%s: conteúdo trocado", c.self)
		}
		if got := finishUpdate(exe, []string{prevFlag + old}); got != old {
			t.Errorf("%s: a versão nova não apagaria %s", c.self, old)
		}
	}
}

func TestInstallRefusesBadSum(t *testing.T) {
	fakeGitHub(t, "adulterado", sumOf("novo"))
	dir := t.TempDir()
	self := filepath.Join(dir, "glitchyPixel.exe")
	if err := os.WriteFile(self, []byte("velho"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, _, err := installLatest(self, func(int) {}); err == nil {
		t.Fatal("aceitou um arquivo que não confere")
	}
	if files, _ := os.ReadDir(dir); len(files) != 1 || read(t, self) != "velho" {
		t.Fatalf("mexeu na pasta: %v", files)
	}
}

func TestFinishUpdateOnlyDeletesOwnFiles(t *testing.T) {
	dir := t.TempDir()
	self := filepath.Join(dir, "glitchyPixel.exe")
	for _, f := range []string{self, filepath.Join(dir, "foto.png"), filepath.Join(t.TempDir(), "glitchyPixel-v0.1.0.exe")} {
		if got := finishUpdate(self, []string{prevFlag + f}); got != "" {
			t.Errorf("apagaria %s", got)
		}
	}
}
