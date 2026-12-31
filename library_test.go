package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func write(t *testing.T, file string, b []byte) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return file
}

// corner é uma foto preta com o quarto de cima, à esquerda, vermelho.
func corner(w, h int) image.Image {
	m := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := color.RGBA{A: 255}
			if x < w/2 && y < h/2 {
				c.R = 255
			}
			m.Set(x, y, c)
		}
	}
	return m
}

func jpegOf(t *testing.T, m image.Image) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, m, nil); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// tiff é um bloco TIFF só com a orientação.
func tiff(o binary.AppendByteOrder, mark string, turn int) []byte {
	b := o.AppendUint32(o.AppendUint16([]byte(mark), 42), 8)
	b = o.AppendUint16(o.AppendUint16(o.AppendUint16(b, 1), 0x0112), 3)
	return append(o.AppendUint16(o.AppendUint32(b, 1), uint16(turn)), 0, 0, 0, 0, 0, 0)
}

func withExif(jpg []byte, turn int) []byte {
	body := append([]byte("Exif\x00\x00"), tiff(binary.BigEndian, "MM", turn)...)
	app1 := binary.BigEndian.AppendUint16([]byte{0xFF, 0xE1}, uint16(len(body)+2))
	return append(append(append([]byte{}, jpg[:2]...), append(app1, body...)...), jpg[2:]...)
}

func box(kind string, body ...[]byte) []byte {
	head := []byte(kind)
	if len(kind) == 32 {
		id, _ := hex.DecodeString(kind)
		head = append([]byte("uuid"), id...)
	}
	b := append(head, bytes.Join(body, nil)...)
	return append(binary.BigEndian.AppendUint32(nil, uint32(len(b)+4)), b...)
}

// cr3 imita o começo de um arquivo da Canon: orientação e prévia em JPEG.
func cr3(jpg []byte, turn int) []byte {
	head := make([]byte, 8)
	head = append(head, 0, 1, 0, 0, 0, 0, 0, 1)
	head = binary.BigEndian.AppendUint32(head[4:], uint32(len(jpg)))
	return bytes.Join([][]byte{
		box("ftyp", []byte("crx isom")),
		box("moov", box(canonMeta, box("CNCV", []byte("Canon")), box("CMT1", tiff(binary.LittleEndian, "II", turn)))),
		box(canonPreview, make([]byte, 8), box("PRVW", head, jpg)),
		box("mdat", make([]byte, 64)),
	}, nil)
}

func ask(a *App, route, file string) (int, string, []byte) {
	w := do(a, "GET", route+"?f="+url.QueryEscape(file), nil)
	return w.Code, w.Header().Get("Content-Type"), w.Body.Bytes()
}

func TestPhoto(t *testing.T) {
	a, dir := NewApp(t.TempDir(), t.TempDir()), t.TempDir()
	file := write(t, filepath.Join(dir, "Foto de João & cia.JPG"), []byte("jpg"))
	if code, kind, b := ask(a, "/api/photo", file); code != 200 || kind != "image/jpeg" || string(b) != "jpg" {
		t.Fatalf("%d %s %q", code, kind, b)
	}
	if _, kind, _ := ask(a, "/api/photo", write(t, filepath.Join(dir, "a.CR3"), []byte("x"))); kind != "image/x-canon-cr3" {
		t.Fatalf("CR3: %q", kind)
	}
	for _, f := range []string{"", filepath.Join(dir, "sumiu.png"), write(t, filepath.Join(dir, "senhas.txt"), []byte("x"))} {
		for _, route := range []string{"/api/photo", "/api/thumb"} {
			if code, _, _ := ask(a, route, f); code != http.StatusNotFound {
				t.Errorf("%s %q: %d", route, f, code)
			}
		}
	}
}

func TestListFolder(t *testing.T) {
	a, root := NewApp(t.TempDir(), t.TempDir()), t.TempDir()
	dir := filepath.Join(root, "viagem")
	for _, f := range []string{"b.CR3", "a.jpg", "notas.txt", ".escondida.png", "Praia/x.jpg", "antiga/y.jpg"} {
		write(t, filepath.Join(dir, f), []byte(f))
	}
	f, err := a.ListFolder(dir)
	if err != nil {
		t.Fatal(err)
	}
	if f.Name != "viagem" || len(f.Folders) != 2 || f.Folders[0].Name+f.Folders[1].Name != "Praiaantiga" {
		t.Fatalf("%+v", f)
	}
	if len(f.Photos) != 2 || f.Photos[0].Name != "a.jpg" || f.Photos[1].Name != "b.CR3" || f.Photos[0].Mod == 0 {
		t.Fatalf("%+v", f.Photos)
	}
	if up := f.Parents[len(f.Parents)-1]; up.Path != root || f.Parents[0].Name == "" {
		t.Fatalf("%+v", f.Parents)
	}
	if a.startDir() != dir {
		t.Fatal("os diálogos deviam abrir na última pasta")
	}
	if _, err := a.ListFolder(filepath.Join(dir, "sumiu")); err == nil {
		t.Fatal("pasta que não existe devia dar erro")
	}
}

func TestEdits(t *testing.T) {
	a, dir := NewApp(filepath.Join(t.TempDir(), "novo"), t.TempDir()), t.TempDir()
	file := write(t, filepath.Join(dir, "foto.jpg"), jpegOf(t, corner(8, 8)))
	p, err := a.OpenPhoto(file, 0)
	if err != nil || p.Name != "foto.jpg" || p.Folder != dir || p.Edit != "" {
		t.Fatalf("%+v %v", p, err)
	}
	if q, err := a.OpenPhoto(dir, 0); err != nil || q.Type != "folder" {
		t.Fatalf("pasta: %+v %v", q, err)
	}
	const edit = `{"v":1}`
	at, err := a.SaveEdit(p.Key, edit, base64.StdEncoding.EncodeToString([]byte("miniatura")))
	if err != nil || at == 0 {
		t.Fatal(at, err)
	}
	// copiada para outra pasta, com a mesma data, ainda é a mesma foto
	st, _ := os.Stat(file)
	moved := write(t, filepath.Join(dir, "outra", "Foto.JPG"), jpegOf(t, corner(8, 8)))
	if err := os.Chtimes(moved, st.ModTime(), st.ModTime()); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{file, moved} {
		if q, err := a.OpenPhoto(f, 0); err != nil || q.Edit != edit || q.Key != p.Key {
			t.Fatalf("%s: %+v %v", f, q, err)
		}
		if _, _, b := ask(a, "/api/thumb", f); string(b) != "miniatura" {
			t.Fatalf("%s: devia mostrar a miniatura da edição", f)
		}
	}
	if l, _ := a.ListFolder(dir); l.Photos[0].Edited != at || l.Photos[0].Key != p.Key {
		t.Fatalf("%+v", l.Photos)
	}
	// outra foto no lugar dela, com o mesmo nome, começa sem edição
	if err := os.Chtimes(file, time.Now(), st.ModTime().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if q, _ := a.OpenPhoto(file, 0); q.Edit != "" {
		t.Fatal("a foto nova herdou a edição da antiga")
	}
	if _, err := a.SaveEdit(p.Key, "", ""); err != nil {
		t.Fatal(err)
	}
	if q, _ := a.OpenPhoto(moved, 0); q.Edit != "" {
		t.Fatal("a edição não foi apagada")
	}
	if _, err := a.SaveEdit(p.Key, "", ""); err != nil {
		t.Fatal("apagar o que não existe não é erro:", err)
	}
	for _, key := range []string{"", "../../presets", p.Key + "00"} {
		if _, err := a.SaveEdit(key, edit, ""); err == nil {
			t.Fatalf("aceitou a chave %q", key)
		}
	}
}

func TestSettings(t *testing.T) {
	a := NewApp(filepath.Join(t.TempDir(), "novo"), t.TempDir())
	if s := a.LoadSettings(); s == nil || len(s) != 0 {
		t.Fatalf("%v", s)
	}
	if err := a.SaveSettings(map[string]any{"folder": `C:\Fotos`}); err != nil {
		t.Fatal(err)
	}
	if s := a.LoadSettings(); s["folder"] != `C:\Fotos` {
		t.Fatalf("%v", s)
	}
	write(t, a.settingsFile(), []byte("{estragado"))
	if s := a.LoadSettings(); s == nil || len(s) != 0 {
		t.Fatalf("arquivo estragado: %v", s)
	}
}

func TestThumb(t *testing.T) {
	a, dir := NewApp(t.TempDir(), t.TempDir()), t.TempDir()
	small := jpegOf(t, corner(1200, 800))
	var p bytes.Buffer
	if err := png.Encode(&p, corner(1200, 800)); err != nil {
		t.Fatal(err)
	}
	// onde o quarto vermelho vai parar em cada orientação
	left, top := image.Pt(-1, 0), image.Pt(0, -1)
	for _, c := range []struct {
		name   string
		body   []byte
		w, h   int
		corner image.Point
	}{
		{"plana.jpg", small, 400, 267, left.Add(top)},
		{"plana.png", p.Bytes(), 400, 267, left.Add(top)},
		{"pequena.png", func() []byte { var b bytes.Buffer; _ = png.Encode(&b, corner(30, 20)); return b.Bytes() }(), 30, 20, left.Add(top)},
		{"2.jpg", withExif(small, 2), 400, 267, top.Sub(left)},
		{"3.jpg", withExif(small, 3), 400, 267, image.Pt(1, 1)},
		{"4.jpg", withExif(small, 4), 400, 267, left.Sub(top)},
		{"5.jpg", withExif(small, 5), 267, 400, left.Add(top)},
		{"6.jpg", withExif(small, 6), 267, 400, top.Sub(left)},
		{"7.jpg", withExif(small, 7), 267, 400, image.Pt(1, 1)},
		{"8.jpg", withExif(small, 8), 267, 400, left.Sub(top)},
		{"deitada.cr3", cr3(small, 1), 400, 267, left.Add(top)},
		{"em pé.CR3", cr3(small, 8), 267, 400, left.Sub(top)},
	} {
		file := write(t, filepath.Join(dir, c.name), c.body)
		for _, pass := range []string{"feita", "guardada"} {
			code, kind, b := ask(a, "/api/thumb", file)
			if code != 200 || kind != "image/jpeg" {
				t.Errorf("%s: %d %s %s", c.name, code, kind, b)
				continue
			}
			m, err := jpeg.Decode(bytes.NewReader(b))
			if err != nil || m.Bounds().Dx() != c.w || m.Bounds().Dy() != c.h {
				t.Errorf("%s %s: %v %v", c.name, pass, m.Bounds(), err)
				continue
			}
			for _, at := range []image.Point{{-1, -1}, {1, -1}, {-1, 1}, {1, 1}} {
				r, _, _, _ := m.At(c.w/2+at.X*c.w/4, c.h/2+at.Y*c.h/4).RGBA()
				if red := r > 0x8000; red != (at == c.corner) {
					t.Errorf("%s %s: canto %v, vermelho = %v", c.name, pass, at, red)
				}
			}
			// na segunda vez, a foto não é lida de novo: mesmo tamanho e data, outro conteúdo
			st, _ := os.Stat(file)
			write(t, file, make([]byte, len(c.body)))
			_ = os.Chtimes(file, st.ModTime(), st.ModTime())
		}
	}
	if entries, _ := os.ReadDir(filepath.Join(a.cacheDir, "thumbs")); len(entries) != 12 {
		t.Errorf("%d miniaturas guardadas", len(entries))
	}
	if code, kind, b := ask(a, "/api/thumb", write(t, filepath.Join(dir, "a.webp"), []byte("webp"))); code != 200 || kind != "image/webp" || string(b) != "webp" {
		t.Errorf("webp: %d %s %q", code, kind, b)
	}
}

// Arquivos estragados não podem travar nem derrubar o app.
func TestThumbBroken(t *testing.T) {
	a, dir := NewApp(t.TempDir(), t.TempDir()), t.TempDir()
	good := cr3(jpegOf(t, corner(60, 40)), 1)
	exif := withExif(jpegOf(t, corner(60, 40)), 6)
	n := 0
	try := func(ext string, b []byte) {
		n++
		ask(a, "/api/thumb", write(t, filepath.Join(dir, "f"+string(rune('a'+n%26))+ext), b))
	}
	for cut := 0; cut < len(good); cut += 7 {
		try(".cr3", good[:cut])
	}
	for i := 0; i < 400; i++ { // tamanhos de caixa e contagens trocados
		b := append([]byte{}, good...)
		b[i%len(b)] ^= 0xFF
		try(".cr3", b)
		c := append([]byte{}, exif...)
		c[i%len(c)] ^= 0xFF
		try(".jpg", c)
	}
	for cut := 0; cut < len(exif); cut += 5 {
		try(".jpg", exif[:cut])
	}
}
