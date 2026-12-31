package main

import (
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Cópias de uma foto: a mesma foto, mais de uma vez na lista, cada uma com a sua
// edição. O arquivo da foto não é duplicado. A cópia 2 da foto K é a chave "K-2":
// a edição dela fica em edits/K-2.json, como a de qualquer foto, e um arquivo
// vazio, edits/K-2.clone, diz que a cópia existe, mesmo ainda sem edição.

const cloneExt = ".clone"

// Clone é o que muda de uma cópia para a foto de onde ela saiu.
type Clone struct {
	Key    string `json:"key"`
	Copy   int    `json:"copy"`
	Edited int64  `json:"edited"`
}

func copyKey(key string, n int) string {
	if n < 1 {
		return key
	}
	return key + "-" + strconv.Itoa(n)
}

// splitKey separa a chave da foto e o número da cópia, que é 0 na própria foto.
// Só aceita o que copyKey escreve: a chave vira nome de arquivo.
func splitKey(id string) (key string, n int, ok bool) {
	key, num, copied := strings.Cut(id, "-")
	if b, err := hex.DecodeString(key); err != nil || len(b) != 16 {
		return "", 0, false
	}
	if copied {
		n, _ = strconv.Atoi(num)
	}
	return key, n, copyKey(key, n) == id
}

func (a *App) isClone(id string) bool {
	_, err := os.Stat(a.editFile(id, cloneExt))
	return err == nil
}

// ClonePhoto cria mais uma cópia da foto. Ela começa com a edição guardada de id,
// que pode ser outra cópia, ou, com clean, sem edição.
func (a *App) ClonePhoto(id string, clean bool) (*Clone, error) {
	key, _, ok := splitKey(id)
	if !ok {
		return nil, errors.New("foto desconhecida")
	}
	if err := os.MkdirAll(filepath.Join(a.dataDir, "edits"), 0o755); err != nil {
		return nil, err
	}
	_, copies := a.edits()
	n := 1
	if had := copies[key]; len(had) > 0 {
		n = had[len(had)-1] + 1
	}
	c := &Clone{Key: copyKey(key, n), Copy: n}
	// O_EXCL: se outra janela do app criou esta mesma agora, dá erro em vez de juntar as duas
	mark, err := os.OpenFile(a.editFile(c.Key, cloneExt), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return nil, err
	}
	_ = mark.Close()
	if clean {
		return c, nil
	}
	for _, ext := range []string{".jpg", ".json"} {
		if err := a.copyEdit(id, c.Key, ext); err != nil {
			_ = a.DeleteClone(c.Key)
			return nil, err
		}
	}
	if st, err := os.Stat(a.editFile(c.Key, ".json")); err == nil {
		c.Edited = st.ModTime().UnixMilli()
	}
	return c, nil
}

// copyEdit copia um dos arquivos da edição, se ele existir.
func (a *App) copyEdit(from, to, ext string) error {
	f, err := os.Open(a.editFile(from, ext))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()
	return writeFile(a.editFile(to, ext), f)
}

// DeleteClone apaga uma cópia e a edição dela. A foto e as outras cópias ficam.
func (a *App) DeleteClone(id string) error {
	if _, n, ok := splitKey(id); !ok || n == 0 {
		return fmt.Errorf("%q não é uma cópia", id)
	}
	// a marca sai por último: se algo falhar no meio, a cópia continua na lista
	for _, ext := range []string{".json", ".jpg", cloneExt} {
		if err := os.Remove(a.editFile(id, ext)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}
