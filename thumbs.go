package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	_ "image/png" // image.Decode
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

// Miniaturas do navegador. São feitas uma vez e guardadas na pasta de cache.

const (
	thumbLong = 400  // lado maior, em px
	thumbsMax = 6000 // quantas ficam guardadas, uns 20 KB cada
)

// thumbSlots limita quantas fotos são decodificadas ao mesmo tempo: cada uma
// de 32 MP ocupa uns 50 MB enquanto é lida.
var thumbSlots = make(chan struct{}, max(1, min(4, runtime.NumCPU()/2)))

// thumb devolve a miniatura de uma foto e o tipo dela. Se a foto tem uma edição
// guardada, é a dela.
func (a *App) thumb(file string) ([]byte, string, error) {
	st, err := os.Stat(file)
	if err != nil {
		return nil, "", err
	}
	key := photoKey(st)
	saved := filepath.Join(a.cacheDir, "thumbs", key+".jpg")
	for _, f := range []string{a.editFile(key, ".jpg"), saved} {
		if b, err := os.ReadFile(f); err == nil {
			return b, "image/jpeg", nil
		}
	}
	if mimeOf(file) == "image/webp" { // o Go não lê WebP; o navegador reduz sozinho
		b, err := os.ReadFile(file)
		return b, "image/webp", err
	}
	thumbSlots <- struct{}{}
	defer func() { <-thumbSlots }()
	b, err := makeThumb(file)
	if err != nil {
		return nil, "", err
	}
	if err := os.MkdirAll(filepath.Dir(saved), 0o755); err == nil {
		_ = writeFile(saved, bytes.NewReader(b)) // sem cache, só fica mais lento
	}
	return b, "image/jpeg", nil
}

// pruneThumbs apaga as miniaturas mais antigas quando a pasta passa do limite.
func (a *App) pruneThumbs() {
	dir := filepath.Join(a.cacheDir, "thumbs")
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) <= thumbsMax {
		return
	}
	age := func(e os.DirEntry) int64 {
		if st, err := e.Info(); err == nil {
			return st.ModTime().UnixNano()
		}
		return 0
	}
	sort.Slice(entries, func(i, j int) bool { return age(entries[i]) < age(entries[j]) })
	for _, e := range entries[:len(entries)-thumbsMax*3/4] {
		_ = os.Remove(filepath.Join(dir, e.Name()))
	}
}

func makeThumb(file string) ([]byte, error) {
	f, err := os.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var src io.Reader = f
	turn := 1
	if strings.EqualFold(filepath.Ext(file), ".cr3") {
		st, err := f.Stat()
		if err != nil {
			return nil, err
		}
		jpg, t, err := cr3Preview(f, st.Size())
		if err != nil {
			return nil, err
		}
		src, turn = bytes.NewReader(jpg), t
	} else {
		head := make([]byte, 128<<10)
		n, _ := io.ReadFull(f, head)
		turn = jpegTurn(head[:n])
		if _, err := f.Seek(0, io.SeekStart); err != nil {
			return nil, err
		}
	}
	img, _, err := image.Decode(src)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	err = jpeg.Encode(&out, shrink(img, turn, thumbLong), &jpeg.Options{Quality: 82})
	return out.Bytes(), err
}

// shrink reduz pela média de até 4 × 4 pontos e já vira a foto. turn é a
// orientação do EXIF, de 1 a 8.
func shrink(src image.Image, turn, long int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	k := min(1, float64(long)/float64(max(w, h)))
	tw, th := max(1, int(float64(w)*k+0.5)), max(1, int(float64(h)*k+0.5))
	size := image.Rect(0, 0, tw, th)
	if turn >= 5 {
		size = image.Rect(0, 0, th, tw)
	}
	out, n := image.NewRGBA(size), max(1, min(4, int(1/k)))
	at := func(x, y int) (r, g, b uint32) { // de 0 a 255
		r, g, b, _ = src.At(x, y).RGBA()
		return r >> 8, g >> 8, b >> 8
	}
	if y, ok := src.(*image.YCbCr); ok { // o caso comum, sem passar pela interface a cada ponto
		at = func(px, py int) (uint32, uint32, uint32) {
			c := y.YCbCrAt(px, py)
			r, g, b := color.YCbCrToRGB(c.Y, c.Cb, c.Cr)
			return uint32(r), uint32(g), uint32(b)
		}
	}
	for y := 0; y < th; y++ {
		for x := 0; x < tw; x++ {
			var r, g, bl uint32
			for j := 0; j < n; j++ {
				sy := b.Min.Y + min(h-1, int((float64(y)+(float64(j)+0.5)/float64(n))/k))
				for i := 0; i < n; i++ {
					sx := b.Min.X + min(w-1, int((float64(x)+(float64(i)+0.5)/float64(n))/k))
					cr, cg, cb := at(sx, sy)
					r, g, bl = r+cr, g+cg, bl+cb
				}
			}
			q := uint32(n * n)
			dx, dy := turned(x, y, tw, th, turn)
			out.SetRGBA(dx, dy, color.RGBA{uint8(r / q), uint8(g / q), uint8(bl / q), 255})
		}
	}
	return out
}

// turned diz onde o ponto x, y de uma imagem w × h fica depois de virada.
func turned(x, y, w, h, turn int) (int, int) {
	switch turn {
	case 2:
		return w - 1 - x, y
	case 3:
		return w - 1 - x, h - 1 - y
	case 4:
		return x, h - 1 - y
	case 5:
		return y, x
	case 6:
		return h - 1 - y, x
	case 7:
		return h - 1 - y, w - 1 - x
	case 8:
		return y, w - 1 - x
	}
	return x, y
}

// tiffTurn lê a orientação (etiqueta 0x0112) no primeiro diretório de um bloco
// TIFF, que é como o EXIF e o CR3 a guardam.
func tiffTurn(t []byte) int {
	if len(t) < 8 {
		return 1
	}
	var o binary.ByteOrder = binary.LittleEndian
	if t[0] == 'M' {
		o = binary.BigEndian
	}
	at := int64(o.Uint32(t[4:]))
	if at+2 > int64(len(t)) {
		return 1
	}
	for i, n := int64(0), int64(o.Uint16(t[at:])); i < n; i++ {
		e := at + 2 + i*12
		if e+12 > int64(len(t)) {
			break
		}
		if o.Uint16(t[e:]) == 0x0112 {
			if v := int(o.Uint16(t[e+8:])); v >= 1 && v <= 8 {
				return v
			}
		}
	}
	return 1
}

// jpegTurn acha o EXIF no começo de um JPEG. Em qualquer outro arquivo, dá 1.
func jpegTurn(b []byte) int {
	if len(b) < 4 || b[0] != 0xFF || b[1] != 0xD8 {
		return 1
	}
	for p := 2; p+10 <= len(b) && b[p] == 0xFF && b[p+1] != 0xDA; {
		end := p + 2 + int(binary.BigEndian.Uint16(b[p+2:]))
		if b[p+1] == 0xE1 && string(b[p+4:p+10]) == "Exif\x00\x00" {
			return tiffTurn(b[p+10 : max(p+10, min(end, len(b)))])
		}
		p = end
	}
	return 1
}

/* ---------- CR3 ----------
   O arquivo é uma sequência de caixas, como um MP4. O JPEG de 1620 px que a
   câmera usa na telinha fica perto do começo, então nem é preciso ler o resto. */

const (
	canonMeta    = "85c0b687820f11e08111f4ce462b6a48" // dentro de moov
	canonPreview = "eaf42b5e1c984b88b9fbb7dc406e4d16"
)

var errCR3 = errors.New("o CR3 não traz a prévia da câmera")

func cr3Preview(f io.ReaderAt, size int64) (jpg []byte, turn int, err error) {
	turn = 1
	read := func(from, to int64) []byte {
		if to-from > 16<<20 {
			return nil
		}
		b := make([]byte, to-from)
		if _, err := f.ReadAt(b, from); err != nil {
			return nil
		}
		return b
	}
	eachBox(f, 0, size, func(kind string, from, to int64) {
		switch kind {
		case "moov":
			eachBox(f, from, to, func(kind string, from, to int64) {
				if kind != canonMeta {
					return
				}
				eachBox(f, from, to, func(kind string, from, to int64) {
					if kind == "CMT1" {
						turn = tiffTurn(read(from, to))
					}
				})
			})
		case canonPreview:
			eachBox(f, from+8, to, func(kind string, from, to int64) {
				b := read(from, to) // 12 bytes de cabeçalho, 4 de tamanho e o JPEG
				if kind != "PRVW" || len(b) < 16 {
					return
				}
				if n := int64(binary.BigEndian.Uint32(b[12:])); n <= int64(len(b)-16) {
					jpg = b[16 : 16+n]
				}
			})
		}
	})
	if len(jpg) == 0 {
		return nil, 1, errCR3
	}
	return jpg, turn, nil
}

// eachBox percorre as caixas entre at e end e passa o tipo (ou o UUID) e o
// miolo de cada uma. Para na primeira que não fizer sentido.
func eachBox(f io.ReaderAt, at, end int64, fn func(kind string, from, to int64)) {
	for at+8 <= end {
		var h [32]byte
		if n, _ := f.ReadAt(h[:], at); n < 8 {
			return
		}
		size, head, kind := int64(binary.BigEndian.Uint32(h[:])), int64(8), string(h[4:8])
		switch size {
		case 0: // vai até o fim
			size = end - at
		case 1: // tamanho em 64 bits
			size, head = int64(binary.BigEndian.Uint64(h[8:])), 16
		}
		if kind == "uuid" {
			kind = hex.EncodeToString(h[head : head+16])
			head += 16
		}
		if size < head || size > end-at {
			return
		}
		fn(kind, at+head, at+size)
		at += size
	}
}
