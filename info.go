package main

import (
	"bytes"
	"encoding/binary"
	"io"
	"os"
	"strings"
)

// Info é o que a câmera anotou na foto, para a aba Info. O que o arquivo não
// diz fica vazio ou zero.
type Info struct {
	Camera   string  `json:"camera"`
	Lens     string  `json:"lens"`
	Focal    float64 `json:"focal"`    // em mm
	Shutter  float64 `json:"shutter"`  // em segundos
	Aperture float64 `json:"aperture"` // o número f
	ISO      int     `json:"iso"`
	Taken    string  `json:"taken"` // "2026:12:22 14:03:05", no relógio da câmera
	Size     int64   `json:"size"`  // do arquivo, em bytes
}

// readExif lê só o começo do arquivo. Um arquivo estragado não diz nada.
func readExif(file string) exif {
	f, err := os.Open(file)
	if err != nil {
		return exif{turn: 1}
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return exif{turn: 1}
	}
	x := photoExif(f, st.Size())
	if maker, _, _ := strings.Cut(x.maker, " "); !strings.HasPrefix(strings.ToLower(x.Camera), strings.ToLower(maker)) {
		x.Camera = strings.TrimSpace(x.maker + " " + x.Camera) // "Canon EOS R7" já diz a marca; "ILCE-7M3" não
	}
	x.Size = st.Size()
	return x
}

// exif junta o que interessa dos blocos TIFF de uma foto. O JPEG tem um só, e o
// CR3 separa cada diretório num bloco.
type exif struct {
	Info
	maker string
	turn  int              // a orientação, de 1 a 8
	kept  map[uint16]field // o que vai junto na exportação (meta.go)
}

// quantos bytes ocupa um valor de cada tipo do TIFF: 2 e 129 são texto, 3 e 4
// números, 5 e 10 frações, 1 e 7 bytes soltos
var sizeOf = map[uint16]int64{1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 129: 1}

func (x *exif) read(t []byte) {
	if len(t) < 8 {
		return
	}
	var o binary.ByteOrder = binary.LittleEndian
	if t[0] == 'M' {
		o = binary.BigEndian
	}
	x.dir(t, o, int64(o.Uint32(t[4:])), true)
}

// dir lê o diretório que começa em at. inner: seguir a etiqueta que aponta para
// o diretório do EXIF.
func (x *exif) dir(t []byte, o binary.ByteOrder, at int64, inner bool) {
	if at+2 > int64(len(t)) {
		return
	}
	for i, n := int64(0), int64(o.Uint16(t[at:])); i < n; i++ {
		e := at + 2 + i*12
		if e+12 > int64(len(t)) {
			return
		}
		id, kind, from := o.Uint16(t[e:]), o.Uint16(t[e+2:]), e+8
		size := int64(o.Uint32(t[e+4:])) * sizeOf[kind]
		if size > 4 {
			from = int64(o.Uint32(t[e+8:]))
		}
		if size == 0 || from+size > int64(len(t)) {
			continue
		}
		v, num := t[from:from+size], 0.0
		switch kind { // o primeiro número, se houver mais de um
		case 3:
			num = float64(o.Uint16(v))
		case 4:
			num = float64(o.Uint32(v))
		case 5:
			if under := o.Uint32(v[4:]); under > 0 {
				num = float64(o.Uint32(v)) / float64(under)
			}
		}
		text := func() string {
			s, _, _ := strings.Cut(string(v), "\x00")
			return strings.TrimSpace(strings.ToValidUTF8(s, ""))
		}
		x.keep(id, kind, v, o)
		switch id {
		case 0x010F:
			x.maker = text()
		case 0x0110:
			x.Camera = text()
		case 0x0112:
			if num >= 1 && num <= 8 {
				x.turn = int(num)
			}
		case 0x829A:
			x.Shutter = num
		case 0x829D:
			x.Aperture = num
		case 0x8827:
			x.ISO = int(num)
		case 0x8832: // o ISO que não coube na etiqueta de cima, que só vai até 65535
			if x.ISO == 65535 {
				x.ISO = int(num)
			}
		case 0x9003:
			x.Taken = text()
		case 0x920A:
			x.Focal = num
		case 0xA434:
			x.Lens = text()
		case 0x8769:
			if inner {
				x.dir(t, o, int64(num), false)
			}
		}
	}
}

const (
	exifMark = "Exif\x00\x00" // vem antes do EXIF no JPEG, e às vezes no WebP
	pngMark  = "\x89PNG\r\n\x1a\n"
)

// photoExif olha o conteúdo, e não a extensão, como o navegador faz.
func photoExif(f io.ReaderAt, size int64) exif {
	x, h := exif{turn: 1}, make([]byte, 12)
	_, _ = f.ReadAt(h, 0)
	switch {
	case string(h[:2]) == "\xFF\xD8":
		x.jpeg(f)
	case string(h[:8]) == pngMark:
		x.png(f)
	case string(h[:4]) == "RIFF" && string(h[8:]) == "WEBP":
		x.webp(f, size)
	case string(h[4:8]) == "ftyp":
		x.cr3(f, size)
	}
	return x
}

func (x *exif) jpeg(f io.ReaderAt) {
	b := make([]byte, 128<<10)
	n, _ := f.ReadAt(b, 0)
	eachSegment(b[:n], func(kind byte, from, to int) bool {
		t, ok := bytes.CutPrefix(b[from:min(to, n)], []byte(exifMark))
		if ok = ok && kind == 0xE1; ok {
			x.read(t)
		}
		return !ok
	})
}

// eachSegment percorre as partes que vêm antes da imagem num JPEG e passa o tipo
// e o miolo de cada uma, até fn devolver false.
func eachSegment(b []byte, fn func(kind byte, from, to int) bool) {
	for p := 2; p+4 <= len(b) && b[p] == 0xFF && b[p+1] != 0xDA; {
		end := p + 2 + int(binary.BigEndian.Uint16(b[p+2:]))
		if end < p+4 || !fn(b[p+1], p+4, end) {
			return
		}
		p = end
	}
}

// No PNG, o EXIF fica num bloco só dele, antes da imagem.
func (x *exif) png(f io.ReaderAt) {
	h := make([]byte, 8)
	for at := int64(len(pngMark)); ; {
		if n, _ := f.ReadAt(h, at); n < len(h) || string(h[4:]) == "IDAT" {
			return
		}
		end := at + 8 + int64(binary.BigEndian.Uint32(h))
		if string(h[4:]) == "eXIf" {
			x.read(readBox(f, at+8, end))
			return
		}
		at = end + 4 // pula o CRC
	}
}

func (x *exif) webp(f io.ReaderAt, size int64) {
	h := make([]byte, 8)
	for at := int64(12); at+8 <= size; {
		if _, err := f.ReadAt(h, at); err != nil {
			return
		}
		n := int64(binary.LittleEndian.Uint32(h[4:]))
		if string(h[:4]) == "EXIF" {
			x.read(bytes.TrimPrefix(readBox(f, at+8, at+8+n), []byte(exifMark)))
			return
		}
		at += 8 + n + n%2
	}
}

// cr3 lê os blocos em que a Canon guarda o que o EXIF teria.
func (x *exif) cr3(f io.ReaderAt, size int64) {
	eachBox(f, 0, size, func(kind string, from, to int64) {
		if kind != "moov" {
			return
		}
		eachBox(f, from, to, func(kind string, from, to int64) {
			if kind != canonMeta {
				return
			}
			eachBox(f, from, to, func(kind string, from, to int64) {
				if kind == "CMT1" || kind == "CMT2" {
					x.read(readBox(f, from, to))
				}
			})
		})
	})
}
