package main

import (
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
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

// readInfo lê só o começo do arquivo. Um arquivo estragado dá uma Info vazia.
func readInfo(file string) Info {
	f, err := os.Open(file)
	if err != nil {
		return Info{}
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return Info{}
	}
	var x exif
	if strings.EqualFold(filepath.Ext(file), ".cr3") {
		x = cr3Exif(f, st.Size())
	} else {
		x = jpegExif(f)
	}
	if maker, _, _ := strings.Cut(x.maker, " "); !strings.HasPrefix(strings.ToLower(x.Camera), strings.ToLower(maker)) {
		x.Camera = strings.TrimSpace(x.maker + " " + x.Camera) // "Canon EOS R7" já diz a marca; "ILCE-7M3" não
	}
	x.Size = st.Size()
	return x.Info
}

// exif junta o que interessa dos blocos TIFF de uma foto. O JPEG tem um só, e o
// CR3 separa cada diretório num bloco.
type exif struct {
	Info
	maker string
	turn  int // a orientação, de 1 a 8
}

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
		kind, from := o.Uint16(t[e+2:]), e+8
		size := int64(o.Uint32(t[e+4:])) * map[uint16]int64{2: 1, 3: 2, 4: 4, 5: 8}[kind]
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
		switch o.Uint16(t[e:]) {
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

// jpegExif acha o EXIF no começo de um JPEG. Outros arquivos não dizem nada.
func jpegExif(f io.ReaderAt) exif {
	x, b := exif{turn: 1}, make([]byte, 128<<10)
	n, _ := f.ReadAt(b, 0)
	b = b[:n]
	if n < 4 || b[0] != 0xFF || b[1] != 0xD8 {
		return x
	}
	for p := 2; p+10 <= len(b) && b[p] == 0xFF && b[p+1] != 0xDA; {
		end := p + 2 + int(binary.BigEndian.Uint16(b[p+2:]))
		if b[p+1] == 0xE1 && string(b[p+4:p+10]) == "Exif\x00\x00" {
			x.read(b[p+10 : max(p+10, min(end, len(b)))])
			break
		}
		p = end
	}
	return x
}

// cr3Exif lê os blocos em que a Canon guarda o que o EXIF teria.
func cr3Exif(f io.ReaderAt, size int64) exif {
	x := exif{turn: 1}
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
	return x
}
