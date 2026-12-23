package main

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"fmt"
	"hash/crc32"
	"io"
	"maps"
	"slices"
	"strings"
)

// Na exportação, a página manda uma imagem só com os pontos. Aqui ela ganha o
// que a câmera anotou na original: em EXIF e, no PNG, também em XMP, que é onde
// o Windows 11 e os programas da Adobe procuram.

// carried são as etiquetas que vão junto. true: ficam no primeiro diretório, e
// não no do EXIF. Ficam de fora a localização, os números de série, o nome do
// dono e a orientação, porque a imagem que a página manda já está em pé.
var carried = map[uint16]bool{
	0x010F: true, 0x0110: true, 0x013B: true, 0x8298: true, // marca, modelo, autor, direitos autorais
	0x829A: false, 0x829D: false, 0x8822: false, 0x9201: false, 0x9202: false, 0x9203: false, 0x9204: false, 0x9205: false, // exposição
	0x8827: false, 0x8830: false, 0x8831: false, 0x8832: false, // ISO
	0x9003: false, 0x9004: false, 0x9011: false, 0x9012: false, 0x9291: false, 0x9292: false, // data
	0x9206: false, 0x9207: false, 0x9208: false, 0x9209: false, 0xA402: false, 0xA403: false, 0xA404: false, 0xA406: false, // medição, luz, flash, balanço
	0x920A: false, 0xA405: false, 0xA432: false, 0xA433: false, 0xA434: false, // distância focal e lente
}

// field é o valor de uma etiqueta, com os bytes na ordem "II".
type field struct {
	kind uint16
	val  []byte
}

func text(s string) field       { return field{2, append([]byte(s), 0)} }
func short(v uint16) field      { return field{3, binary.LittleEndian.AppendUint16(nil, v)} }
func long(v uint32) field       { return field{4, binary.LittleEndian.AppendUint32(nil, v)} }
func (f field) at(i int) uint32 { return binary.LittleEndian.Uint32(f.val[i*4:]) }

// keep guarda uma etiqueta que vai junto na exportação. Um texto vazio, que a
// Canon grava no autor e nos direitos autorais, não conta.
func (x *exif) keep(id, kind uint16, v []byte, o binary.ByteOrder) {
	if _, ok := carried[id]; !ok || len(v) > 512 {
		return
	}
	f := field{kind, slices.Clone(v)}
	switch {
	case kind == 2 || kind == 129:
		s, _, _ := strings.Cut(string(v), "\x00")
		if s = strings.TrimSpace(s); s == "" {
			return
		}
		f = text(s)
	case o == binary.BigEndian && kind == 3:
		for i := 0; i+2 <= len(v); i += 2 {
			slices.Reverse(f.val[i : i+2])
		}
	case o == binary.BigEndian && sizeOf[kind] >= 4: // uma fração são dois números de 4 bytes
		for i := 0; i+4 <= len(v); i += 4 {
			slices.Reverse(f.val[i : i+4])
		}
	}
	if x.kept == nil {
		x.kept = map[uint16]field{}
	}
	x.kept[id] = f
}

// block monta o EXIF de uma imagem de w × h, ou nil se não há o que levar.
func (x *exif) block(w, h uint32) []byte {
	if len(x.kept) == 0 {
		return nil
	}
	dpi := field{5, []byte{72, 0, 0, 0, 1, 0, 0, 0}}
	first := map[uint16]field{0x0112: short(1), 0x011A: dpi, 0x011B: dpi, 0x0128: short(2), 0x0131: text("glitchyPixel " + Version), 0x0213: short(1), 0x8769: long(0)}
	inner := map[uint16]field{0x9000: {7, []byte("0232")}, 0x9101: {7, []byte{1, 2, 3, 0}}, 0xA000: {7, []byte("0100")}, 0xA001: short(1), 0xA002: long(w), 0xA003: long(h)} // 0xA001: sRGB
	for id, f := range x.kept {
		if carried[id] {
			first[id] = f
		} else {
			inner[id] = f
		}
	}
	at := 8 + len(tiffDir(first, 8))
	first[0x8769] = long(uint32(at))
	return slices.Concat([]byte("II*\x00\x08\x00\x00\x00"), tiffDir(first, 8), tiffDir(inner, at))
}

// tiffDir escreve um diretório que começa em at. Os valores que não cabem na
// etiqueta, de mais de 4 bytes, vêm logo depois dele.
func tiffDir(list map[uint16]field, at int) []byte {
	o := binary.LittleEndian
	b, extra := o.AppendUint16(nil, uint16(len(list))), []byte{}
	at += 2 + len(list)*12 + 4
	for _, id := range slices.Sorted(maps.Keys(list)) {
		f := list[id]
		b = o.AppendUint16(o.AppendUint16(b, id), f.kind)
		b = o.AppendUint32(b, uint32(int64(len(f.val))/sizeOf[f.kind]))
		if len(f.val) <= 4 {
			b = append(append(b, f.val...), make([]byte, 4-len(f.val))...)
			continue
		}
		b = o.AppendUint32(b, uint32(at+len(extra)))
		if extra = append(extra, f.val...); len(extra)%2 == 1 {
			extra = append(extra, 0)
		}
	}
	return slices.Concat(b, make([]byte, 4), extra)
}

// annotate põe o que foi guardado dentro da imagem que vem da página. Se ela não
// for um JPEG nem um PNG, passa como veio.
func (x *exif) annotate(img io.Reader) io.Reader {
	if len(x.kept) == 0 {
		return img
	}
	r := bufio.NewReaderSize(img, 64<<10)
	head, _ := r.Peek(64 << 10)
	at, more := 0, []byte{}
	switch {
	case len(head) > 33 && string(head[:8]) == pngMark: // a marca e o bloco IHDR, sempre do mesmo tamanho
		at = 33
		t := x.block(binary.BigEndian.Uint32(head[16:]), binary.BigEndian.Uint32(head[20:]))
		more = append(pngChunk("eXIf", t), pngChunk("iTXt", []byte("XML:com.adobe.xmp\x00\x00\x00\x00\x00"+x.xmp()))...)
		if x.Taken != "" { // é só isto que um Windows mais antigo lê num PNG, e só neste formato
			more = append(more, pngChunk("tEXt", []byte("Creation Time\x00"+x.Taken))...)
		}
	case len(head) > 4 && string(head[:2]) == "\xFF\xD8":
		at = 2
		var w, h uint32
		eachSegment(head, func(kind byte, from, to int) bool {
			if kind == 0xE0 && at == 2 { // depois do JFIF
				at = to
			}
			size := kind >= 0xC0 && kind <= 0xC2 && from+5 <= len(head)
			if size {
				h, w = uint32(binary.BigEndian.Uint16(head[from+1:])), uint32(binary.BigEndian.Uint16(head[from+3:]))
			}
			return !size
		})
		t := append([]byte(exifMark), x.block(w, h)...)
		more = append(binary.BigEndian.AppendUint16([]byte{0xFF, 0xE1}, uint16(len(t)+2)), t...)
	}
	return io.MultiReader(io.LimitReader(r, int64(at)), bytes.NewReader(more), r)
}

func pngChunk(kind string, data []byte) []byte {
	b := append(binary.BigEndian.AppendUint32(nil, uint32(len(data))), kind...)
	b = append(b, data...)
	return binary.BigEndian.AppendUint32(b, crc32.ChecksumIEEE(b[4:]))
}

// xmp escreve as mesmas anotações em XMP.
func (x *exif) xmp() string {
	var attrs, lists strings.Builder
	clean := func(s string) string {
		var b strings.Builder
		_ = xml.EscapeText(&b, []byte(s))
		return b.String()
	}
	attr := func(name, s string) {
		if s != "" {
			fmt.Fprintf(&attrs, ` %s="%s"`, name, clean(s))
		}
	}
	list := func(name, kind, lang, s string) {
		if s != "" {
			fmt.Fprintf(&lists, "<%s><rdf:%s><rdf:li%s>%s</rdf:li></rdf:%s></%s>", name, kind, lang, clean(s), kind, name)
		}
	}
	date := func(at, part, zone uint16) string { // "2026:12:22 14:03:05" vira "2026-12-22T14:03:05.12-03:00"
		day, hour, ok := strings.Cut(x.kept[at].String(), " ")
		if !ok {
			return ""
		}
		if s := x.kept[part].String(); s != "" {
			hour += "." + s
		}
		return strings.ReplaceAll(day, ":", "-") + "T" + hour + x.kept[zone].String()
	}
	attr("xmp:CreatorTool", "glitchyPixel "+Version)
	attr("tiff:Orientation", "1")
	attr("exif:DateTimeOriginal", date(0x9003, 0x9291, 0x9011))
	attr("xmp:CreateDate", date(0x9004, 0x9292, 0x9012))
	for _, p := range []struct {
		id   uint16
		name string
	}{
		{0x010F, "tiff:Make"}, {0x0110, "tiff:Model"}, {0xA434, "aux:Lens"}, {0xA434, "exifEX:LensModel"}, {0x920A, "exif:FocalLength"}, {0xA405, "exif:FocalLengthIn35mmFilm"},
		{0x829A, "exif:ExposureTime"}, {0x829D, "exif:FNumber"}, {0x9201, "exif:ShutterSpeedValue"}, {0x9202, "exif:ApertureValue"}, {0x9205, "exif:MaxApertureValue"},
		{0x8822, "exif:ExposureProgram"}, {0x9204, "exif:ExposureBiasValue"}, {0x9207, "exif:MeteringMode"}, {0xA402, "exif:ExposureMode"}, {0xA403, "exif:WhiteBalance"}, {0xA406, "exif:SceneCaptureType"},
	} {
		attr(p.name, x.kept[p.id].String())
	}
	list("exif:ISOSpeedRatings", "Seq", "", x.kept[0x8827].String())
	list("dc:creator", "Seq", "", x.kept[0x013B].String())
	list("dc:rights", "Alt", ` xml:lang="x-default"`, x.kept[0x8298].String())
	return `<?xpacket begin="` + "\uFEFF" + `" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""` +
		` xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:exifEX="http://cipa.jp/exif/1.0/" xmlns:aux="http://ns.adobe.com/exif/1.0/aux/"` +
		` xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"` + attrs.String() + `>` + lists.String() + `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
}

// String é o valor como o XMP o escreve: um texto, um número inteiro ou uma fração.
func (f field) String() string {
	switch {
	case f.kind == 2:
		return string(f.val[:len(f.val)-1])
	case f.kind == 3 && len(f.val) >= 2:
		return fmt.Sprint(binary.LittleEndian.Uint16(f.val))
	case f.kind == 4 && len(f.val) >= 4:
		return fmt.Sprint(f.at(0))
	case f.kind == 5 && len(f.val) >= 8:
		return fmt.Sprintf("%d/%d", f.at(0), f.at(1))
	case f.kind == 10 && len(f.val) >= 8:
		return fmt.Sprintf("%d/%d", int32(f.at(0)), int32(f.at(1)))
	}
	return ""
}
