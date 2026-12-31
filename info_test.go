package main

import (
	"bytes"
	"encoding/binary"
	"path/filepath"
	"slices"
	"testing"
)

type tag struct {
	id, kind uint16 // 2: texto, 3: 16 bits, 4: 32 bits, 5: fração, 10: fração com sinal
	text     string
	a, b     uint32
}

// ifd é um bloco TIFF com um diretório. A etiqueta 0x8769 recebe sozinha o
// endereço de `inner`, que vem logo depois.
func ifd(o binary.AppendByteOrder, mark string, tags, inner []tag) []byte {
	b := o.AppendUint32(o.AppendUint16([]byte(mark), 42), 8)
	dir := func(tags []tag, next int) {
		extra := []byte{}
		at := len(b) + 2 + len(tags)*12 + 4
		b = o.AppendUint16(b, uint16(len(tags)))
		for _, t := range tags {
			v, n := []byte{}, 1
			switch t.kind {
			case 2:
				v = append([]byte(t.text), 0)
				n = len(v)
			case 3:
				v = o.AppendUint16(nil, uint16(t.a))
			case 4:
				v = o.AppendUint32(nil, t.a)
			case 5, 10:
				v = o.AppendUint32(o.AppendUint32(nil, t.a), t.b)
			}
			if t.id == 0x8769 {
				v = o.AppendUint32(nil, uint32(next))
			}
			b = o.AppendUint32(o.AppendUint16(o.AppendUint16(b, t.id), t.kind), uint32(n))
			if len(v) > 4 {
				b = o.AppendUint32(b, uint32(at+len(extra)))
				extra = append(extra, v...)
			} else {
				b = append(b, append(v, make([]byte, 4-len(v))...)...)
			}
		}
		b = append(append(b, 0, 0, 0, 0), extra...)
	}
	size := func(tags []tag) int {
		n := 2 + len(tags)*12 + 4
		for _, t := range tags {
			if t.kind == 2 && len(t.text) > 3 {
				n += len(t.text) + 1
			} else if t.kind == 5 || t.kind == 10 {
				n += 8
			}
		}
		return n
	}
	dir(tags, 8+size(tags))
	if inner != nil {
		dir(inner, 0)
	}
	return b
}

var (
	camera   = []tag{{0x010F, 2, "Canon", 0, 0}, {0x0110, 2, "Canon EOS R7", 0, 0}, {0x0112, 3, "", 8, 0}}
	exposure = []tag{
		{0x829A, 5, "", 1, 3200}, {0x829D, 5, "", 110, 10}, {0x8827, 3, "", 1600, 0}, {0x9003, 2, "2026:12:22 14:03:05", 0, 0},
		{0x920A, 5, "", 120, 1}, {0xA434, 2, "EF75-300mm f/4-5.6", 0, 0},
	}
	r7 = Info{Camera: "Canon EOS R7", Lens: "EF75-300mm f/4-5.6", Focal: 120, Shutter: 1.0 / 3200, Aperture: 11, ISO: 1600, Taken: "2026:12:22 14:03:05"}
)

func app1(t []byte) []byte {
	body := append([]byte("Exif\x00\x00"), t...)
	return append(binary.BigEndian.AppendUint16([]byte{0xFF, 0xE1}, uint16(len(body)+2)), body...)
}

func cr3With(blocks ...[]byte) []byte {
	return bytes.Join([][]byte{box("ftyp", []byte("crx isom")), box("moov", box(canonMeta, blocks...)), box("mdat", make([]byte, 64))}, nil)
}

func TestInfo(t *testing.T) {
	dir := t.TempDir()
	link := append(append([]tag{}, camera...), tag{0x8769, 4, "", 0, 0})
	jpg := func(b []byte) []byte { return bytes.Join([][]byte{{0xFF, 0xD8}, b, {0xFF, 0xD9}}, nil) }
	whole := ifd(binary.LittleEndian, "II", link, exposure)
	high := []tag{{0x8827, 3, "", 65535, 0}, {0x8832, 4, "", 102400, 0}}
	for _, c := range []struct {
		name string
		body []byte
		want Info
	}{
		{"r7.CR3", cr3With(box("CMT1", ifd(binary.LittleEndian, "II", camera, nil)), box("CMT2", ifd(binary.LittleEndian, "II", exposure, nil))), r7},
		{"motorola.jpg", jpg(app1(ifd(binary.BigEndian, "MM", link, exposure))), r7},
		{"intel.JPEG", jpg(app1(whole)), r7},
		{"iso.jpg", jpg(app1(ifd(binary.BigEndian, "MM", []tag{{0x8769, 4, "", 0, 0}}, high))), Info{ISO: 102400}},
		{"sony.jpg", jpg(app1(ifd(binary.BigEndian, "MM", []tag{{0x010F, 2, "SONY", 0, 0}, {0x0110, 2, "ILCE-7M3", 0, 0}}, nil))), Info{Camera: "SONY ILCE-7M3"}},
		{"nikon.jpg", jpg(app1(ifd(binary.BigEndian, "MM", []tag{{0x010F, 2, "NIKON CORPORATION", 0, 0}, {0x0110, 2, "NIKON D750", 0, 0}}, nil))), Info{Camera: "NIKON D750"}},
		{"fracao.jpg", jpg(app1(ifd(binary.BigEndian, "MM", []tag{{0x829A, 5, "", 1, 0}}, nil))), Info{}},
		{"print.jpg", jpegOf(t, corner(60, 40)), Info{}},
		{"desenho.png", []byte(pngMark), Info{}},
		{"editada.png", slices.Concat([]byte(pngMark), pngChunk("IHDR", make([]byte, 13)), pngChunk("eXIf", whole)), r7},
		{"trocada.jpg", slices.Concat([]byte(pngMark), pngChunk("eXIf", whole)), r7}, // um PNG com nome de JPEG
		{"web.webp", slices.Concat([]byte("RIFF\x00\x00\x00\x00WEBPVP8 \x03\x00\x00\x00abc\x00EXIF"), binary.LittleEndian.AppendUint32(nil, uint32(len(whole))), whole), r7},
		{"vazio.cr3", nil, Info{}},
	} {
		c.want.Size = int64(len(c.body))
		if got := readExif(write(t, filepath.Join(dir, c.name), c.body)).Info; got != c.want {
			t.Errorf("%s:\n deu   %+v\n devia %+v", c.name, got, c.want)
		}
	}
	if got := readExif(filepath.Join(dir, "sumiu.jpg")).Info; got != (Info{}) {
		t.Errorf("arquivo que sumiu: %+v", got)
	}
	// a foto aberta já traz tudo
	a := NewApp(t.TempDir(), t.TempDir())
	if p, err := a.OpenPhoto(filepath.Join(dir, "r7.CR3"), 0); err != nil || p.Info.Lens != r7.Lens {
		t.Errorf("OpenPhoto: %+v, %v", p, err)
	}
}

// Um arquivo estragado não pode derrubar o app nem inventar uma orientação.
func TestInfoBroken(t *testing.T) {
	link := append(append([]tag{}, camera...), tag{0x8769, 4, "", 0, 0})
	good := ifd(binary.LittleEndian, "II", link, exposure)
	try := func(b []byte) {
		x := exif{turn: 1}
		if x.read(b); x.turn < 1 || x.turn > 8 {
			t.Errorf("orientação %d", x.turn)
		}
		for _, f := range [][]byte{
			cr3With(box("CMT1", b), box("CMT2", b)), append([]byte{0xFF, 0xD8}, app1(b)...),
			append([]byte(pngMark), pngChunk("eXIf", b)...), append([]byte("RIFF\x00\x00\x00\x00WEBPEXIF\xFF\xFF\x00\x00"), b...),
		} {
			photoExif(bytes.NewReader(f), int64(len(f)))
		}
	}
	for cut := range good {
		try(good[:cut])
	}
	for i := range good {
		for _, v := range []byte{0x00, 0x01, 0x7F, 0x80, 0xFF} {
			b := append([]byte{}, good...)
			b[i] = v
			try(b)
		}
	}
}
