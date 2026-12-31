package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"encoding/xml"
	"hash/crc32"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// o que uma câmera grava além do que a aba Info mostra
var (
	private = []tag{{0x8825, 4, "", 26, 0}} // GPS
	author  = []tag{{0x013B, 2, "Ana & \"Zé\"", 0, 0}, {0x8298, 2, " ", 0, 0}}
	details = []tag{
		{0x9011, 2, "-03:00", 0, 0}, {0x9291, 2, "07", 0, 0}, {0x9204, 10, "", 0xFFFFFFFF, 3}, {0x9209, 3, "", 0, 0}, {0x9207, 3, "", 5, 0},
		{0xA430, 2, "DONO", 0, 0}, {0xA431, 2, "SERIE1", 0, 0}, {0xA435, 2, "SERIE2", 0, 0},
	}
)

// open grava uma foto, abre como a página faz e devolve o cabeçalho que ela manda de volta na exportação.
func open(t *testing.T, a *App, name string, body []byte) string {
	t.Helper()
	p, err := a.OpenPhoto(write(t, filepath.Join(t.TempDir(), name), body), 0)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(p)
	var page struct{ Exif string }
	if err := json.Unmarshal(b, &page); err != nil {
		t.Fatal(err)
	}
	return page.Exif
}

func export(t *testing.T, a *App, name, exif string, body []byte) []byte {
	t.Helper()
	file := filepath.Join(t.TempDir(), name)
	a.setExport(file)
	r := httptest.NewRequest("POST", "/api/export", bytes.NewReader(body))
	r.Header.Set("X-Exif", exif)
	w := httptest.NewRecorder()
	if a.ServeHTTP(w, r); w.Code != 204 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	b, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func pixels(t *testing.T, b []byte) image.Image {
	t.Helper()
	img, _, err := image.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("a imagem não abre mais: %v", err)
	}
	return img
}

// tagsOf lista as etiquetas de um bloco TIFF, conferindo a ordem e se cada valor está dentro dele.
func tagsOf(t *testing.T, b []byte) map[uint16]string {
	t.Helper()
	o, all := binary.LittleEndian, map[uint16]string{}
	var dir func(at int)
	dir = func(at int) {
		last := uint16(0)
		for i := 0; i < int(o.Uint16(b[at:])); i++ {
			e := b[at+2+i*12:]
			id, size, from := o.Uint16(e), int(o.Uint32(e[4:]))*int(sizeOf[o.Uint16(e[2:])]), at+2+i*12+8
			if id <= last {
				t.Errorf("etiqueta %04X fora de ordem", id)
			}
			if last = id; size > 4 {
				if from = int(o.Uint32(e[8:])); from%2 == 1 {
					t.Errorf("valor de %04X em posição ímpar", id)
				}
			}
			if all[id] = string(b[from : from+size]); id == 0x8769 {
				dir(int(o.Uint32(e[8:])))
			}
		}
	}
	dir(int(o.Uint32(b[4:])))
	return all
}

func TestExportKeepsInfo(t *testing.T) {
	a := NewApp(t.TempDir(), t.TempDir())
	first, inner := slices.Concat(camera, author, private, []tag{{0x8769, 4, "", 0, 0}}), slices.Concat(exposure, details)
	// a página devolve um JPEG com JFIF, como o do navegador, ou um PNG
	plain := jpegOf(t, corner(60, 40))
	jfif := slices.Concat(plain[:2], []byte("\xFF\xE0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"), plain[2:])
	var pic bytes.Buffer
	if err := png.Encode(&pic, corner(60, 40)); err != nil {
		t.Fatal(err)
	}
	for name, photo := range map[string][]byte{
		"a.jpg": slices.Concat([]byte{0xFF, 0xD8}, app1(ifd(binary.BigEndian, "MM", first, inner)), []byte{0xFF, 0xD9}),
		"b.jpg": slices.Concat([]byte{0xFF, 0xD8}, app1(ifd(binary.LittleEndian, "II", first, inner)), []byte{0xFF, 0xD9}),
		"c.CR3": cr3With(box("CMT1", ifd(binary.LittleEndian, "II", slices.Concat(camera, author), nil)), box("CMT2", ifd(binary.LittleEndian, "II", inner, nil)), box("CMT4", ifd(binary.LittleEndian, "II", private, nil))),
	} {
		exif := open(t, a, name, photo)
		for out, body := range map[string][]byte{"x.jpg": jfif, "y.jpg": plain, "z.png": pic.Bytes()} {
			b := export(t, a, out, exif, body)
			// é a mesma imagem, em pé, com os dados da câmera
			if !bytes.Equal(jpegOf(t, pixels(t, b)), jpegOf(t, pixels(t, body))) {
				t.Errorf("%s em %s: a imagem mudou", name, out)
			}
			file := write(t, filepath.Join(t.TempDir(), out), b)
			got, want := readExif(file), r7
			if want.Size = int64(len(b)); got.Info != want || got.turn != 1 {
				t.Errorf("%s em %s:\n deu   %+v, orientação %d\n devia %+v", name, out, got.Info, got.turn, want)
			}
			// nem a localização, nem o dono, nem os números de série
			at := bytes.Index(b, []byte("II*\x00"))
			tags := tagsOf(t, b[at:])
			for id, v := range tags {
				if _, ok := carried[id]; !ok && !slices.Contains([]uint16{0x0112, 0x011A, 0x011B, 0x0128, 0x0131, 0x0213, 0x8769, 0x9000, 0x9101, 0xA000, 0xA001, 0xA002, 0xA003}, id) {
					t.Errorf("%s em %s: levou a etiqueta %04X, %q", name, out, id, v)
				}
			}
			for _, s := range []string{"DONO", "SERIE"} {
				if bytes.Contains(b, []byte(s)) {
					t.Errorf("%s em %s: levou %s", name, out, s)
				}
			}
			for id, want := range map[uint16]string{
				0x0112: "\x01\x00", 0x013B: "Ana & \"Zé\"\x00", 0x9011: "-03:00\x00", 0x9209: "\x00\x00", 0x9204: "\xFF\xFF\xFF\xFF\x03\x00\x00\x00",
				0xA002: "\x3C\x00\x00\x00", 0xA003: "\x28\x00\x00\x00", 0x8298: "",
			} {
				if tags[id] != want {
					t.Errorf("%s em %s: etiqueta %04X é %q, e não %q", name, out, id, tags[id], want)
				}
			}
			if out == "z.png" {
				checkPNG(t, b)
			} else if mark := b[2:4]; out == "x.jpg" && !bytes.Equal(mark, []byte{0xFF, 0xE0}) {
				t.Errorf("o JFIF tem de vir antes do EXIF: % X", mark)
			}
			// aberta de novo no app e exportada outra vez, continua com tudo
			again := readExif(write(t, filepath.Join(t.TempDir(), "de-novo.jpg"), export(t, a, "de-novo.jpg", open(t, a, out, b), plain)))
			if again.Size = want.Size; again.Info != want {
				t.Errorf("%s em %s, na segunda exportação: %+v", name, out, again.Info)
			}
		}
	}
}

// checkPNG confere os blocos novos de um PNG e o que o XMP diz.
func checkPNG(t *testing.T, b []byte) {
	t.Helper()
	order, xmp := []string{}, ""
	for p := 8; p < len(b); {
		n := int(binary.BigEndian.Uint32(b[p:]))
		if crc32.ChecksumIEEE(b[p+4:p+8+n]) != binary.BigEndian.Uint32(b[p+8+n:]) {
			t.Errorf("CRC errado em %s", b[p+4:p+8])
		}
		kind, data := string(b[p+4:p+8]), string(b[p+8:p+8+n])
		if order = append(order, kind); kind == "iTXt" {
			xmp = strings.TrimPrefix(data, "XML:com.adobe.xmp\x00\x00\x00\x00\x00")
		} else if kind == "tEXt" && data != "Creation Time\x002026:12:22 14:03:05" {
			t.Errorf("a data para o Windows saiu %q", data)
		}
		p += 12 + n
	}
	if s := strings.Join(order, " "); s != "IHDR eXIf iTXt tEXt IDAT IEND" {
		t.Errorf("blocos: %s", s)
	}
	seen := map[string]string{}
	for d, name := xml.NewDecoder(strings.NewReader(strings.TrimPrefix(xmp, "<?xpacket begin=\"\uFEFF\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>"))), ""; ; {
		k, err := d.Token()
		if k == nil {
			if err.Error() != "EOF" {
				t.Errorf("o XMP não é XML: %v", err)
			}
			break
		}
		switch k := k.(type) {
		case xml.StartElement:
			if k.Name.Local != "li" && k.Name.Local != "Seq" && k.Name.Local != "Alt" {
				name = k.Name.Local
			}
			for _, a := range k.Attr {
				seen[a.Name.Local] = a.Value
			}
		case xml.CharData:
			seen[name] += string(k)
		}
	}
	for name, want := range map[string]string{
		"Make": "Canon", "Model": "Canon EOS R7", "Orientation": "1", "ExposureTime": "1/3200", "FNumber": "110/10", "FocalLength": "120/1", "LensModel": "EF75-300mm f/4-5.6",
		"ISOSpeedRatings": "1600", "DateTimeOriginal": "2026-12-22T14:03:05.07-03:00", "creator": "Ana & \"Zé\"", "rights": "", "ExposureBiasValue": "-1/3",
	} {
		if seen[name] != want {
			t.Errorf("XMP: %s é %q, e não %q", name, seen[name], want)
		}
	}
}

// Sem nada para levar, ou com uma imagem que não é JPEG nem PNG, o arquivo sai como a página mandou.
func TestExportAsIs(t *testing.T) {
	a, plain := NewApp(t.TempDir(), t.TempDir()), jpegOf(t, corner(60, 40))
	if exif := open(t, a, "print.jpg", plain); exif != "" {
		t.Errorf("inventou %q", exif)
	}
	r7 := open(t, a, "r7.jpg", slices.Concat([]byte{0xFF, 0xD8}, app1(ifd(binary.BigEndian, "MM", camera, nil))))
	for _, c := range []struct{ exif, body string }{{"", string(plain)}, {"não é base64", string(plain)}, {"AAAA", string(plain)}, {r7, "imagem"}, {r7, "\xFF\xD8"}, {r7, pngMark}} {
		if b := export(t, a, "x.jpg", c.exif, []byte(c.body)); string(b) != c.body {
			t.Errorf("%q com %q virou %q", c.body[:2], c.exif, b)
		}
	}
}

// Um EXIF estragado não pode derrubar o app nem estragar a imagem exportada.
func TestExportBroken(t *testing.T) {
	good := ifd(binary.BigEndian, "MM", slices.Concat(camera, author, []tag{{0x8769, 4, "", 0, 0}}), slices.Concat(exposure, details))
	var pic bytes.Buffer
	if err := png.Encode(&pic, corner(6, 4)); err != nil {
		t.Fatal(err)
	}
	try := func(b []byte) {
		var x exif
		x.read(b)
		out := new(bytes.Buffer)
		if _, err := out.ReadFrom(x.annotate(bytes.NewReader(pic.Bytes()))); err != nil {
			t.Fatal(err)
		}
		if pixels(t, out.Bytes()); len(x.kept) > 0 {
			tagsOf(t, x.block(6, 4))
			if err := xml.Unmarshal([]byte(x.xmp()), new(struct{})); err != nil {
				t.Fatalf("XMP: %v", err)
			}
		}
	}
	for cut := range good {
		try(good[:cut])
	}
	for i := range good {
		for _, v := range []byte{0x00, 0x01, 0x03, 0x0A, 0x7F, 0x80, 0xFF} {
			b := slices.Clone(good)
			b[i] = v
			try(b)
		}
	}
}
