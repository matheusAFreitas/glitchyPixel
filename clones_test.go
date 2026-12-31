package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

func TestClones(t *testing.T) {
	a, dir := NewApp(filepath.Join(t.TempDir(), "novo"), t.TempDir()), t.TempDir()
	file := write(t, filepath.Join(dir, "foto.jpg"), jpegOf(t, corner(8, 8)))
	p, err := a.OpenPhoto(file, 0)
	if err != nil {
		t.Fatal(err)
	}
	save := func(key, edit string) {
		t.Helper()
		if _, err := a.SaveEdit(key, edit, base64.StdEncoding.EncodeToString([]byte("mini "+edit))); err != nil {
			t.Fatal(err)
		}
	}
	clone := func(key string, clean bool, n int) string {
		t.Helper()
		c, err := a.ClonePhoto(key, clean)
		if err != nil || c.Copy != n || c.Key != copyKey(p.Key, n) {
			t.Fatalf("%+v %v", c, err)
		}
		return c.Key
	}
	has := func(n int, edit string) {
		t.Helper()
		if q, err := a.OpenPhoto(file, n); err != nil || q.Edit != edit || q.Copy != n || q.Key != copyKey(p.Key, n) {
			t.Fatalf("cópia %d: %+v %v", n, q, err)
		}
		if b, _, _ := a.thumb(file, n, false); edit != "" && string(b) != "mini "+edit {
			t.Fatalf("cópia %d: miniatura errada", n)
		}
	}
	// de uma foto sem edição, a cópia também começa sem, e aparece na lista
	one := clone(p.Key, false, 1)
	has(1, "")
	save(p.Key, "original")
	two := clone(p.Key, false, 2) // com a edição de onde saiu
	has(2, "original")
	save(two, "outra")
	clone(two, false, 3)
	clone(two, true, 4)
	has(0, "original")
	has(1, "")
	has(2, "outra")
	has(3, "outra")
	has(4, "")
	l, err := a.ListFolder(dir)
	if err != nil || len(l.Photos) != 5 {
		t.Fatalf("%+v %v", l, err)
	}
	for n, q := range l.Photos {
		if q.Copy != n || q.Path != file || q.Key != copyKey(p.Key, n) || (q.Edited > 0) != (n == 0 || n == 2 || n == 3) {
			t.Fatalf("%d: %+v", n, q)
		}
	}
	// tirar a edição não tira a cópia da lista
	save(two, "")
	has(2, "")
	// apagar uma cópia não mexe nas outras, e uma gravação atrasada não a traz de volta
	if err := a.DeleteClone(two); err != nil {
		t.Fatal(err)
	}
	save(two, "atrasada")
	if _, err := os.Stat(a.editFile(two, ".json")); err == nil {
		t.Fatal("a edição da cópia apagada voltou")
	}
	if q, err := a.OpenPhoto(file, 2); err != nil || q.Copy != 0 || q.Edit != "original" {
		t.Fatalf("%+v %v", q, err)
	}
	has(3, "outra")
	if l, _ := a.ListFolder(dir); len(l.Photos) != 4 {
		t.Fatalf("%+v", l.Photos)
	}
	clone(one, false, 5)
	// a própria foto não pode ser apagada, nem nada fora da pasta das edições
	for _, key := range []string{"", p.Key, p.Key + "-0", p.Key + "-01", p.Key + "-x", p.Key + "--1", p.Key + "-1/../x", "../../presets-1"} {
		if err := a.DeleteClone(key); err == nil {
			t.Fatalf("apagou %q", key)
		}
		if _, err := a.ClonePhoto(key, true); err == nil && key != p.Key {
			t.Fatalf("clonou %q", key)
		}
	}
	has(0, "original")
}
