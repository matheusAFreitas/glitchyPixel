package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Atualização pelo GitHub. O app olha a última release; se a pessoa confirmar,
// baixa o .exe para a mesma pasta, confere com o SHA256SUMS.txt da release,
// abre a versão nova e fecha. A nova espera esta sair e apaga o arquivo dela.

const (
	sumsName = "SHA256SUMS.txt"
	prevFlag = "--anterior=" // arquivo que a versão nova deve apagar
	pidFlag  = "--pid="      // processo que ela deve esperar sair
)

// endereço da última release (os testes trocam)
var updateAPI = "https://api.github.com/repos/matheusAFreitas/glitchyPixel/releases/latest"

// UpdateInfo é o que a tela mostra sobre a versão nova.
type UpdateInfo struct {
	Current   string `json:"current"`
	Latest    string `json:"latest"`
	Available bool   `json:"available"`
	Notes     string `json:"notes"`
	URL       string `json:"url"`
}

type release struct {
	Tag    string `json:"tag_name"`
	Body   string `json:"body"`
	URL    string `json:"html_url"`
	Assets []struct {
		Name string `json:"name"`
		URL  string `json:"browser_download_url"`
	} `json:"assets"`
}

func (r release) asset(name string) (string, error) {
	for _, a := range r.Assets {
		if a.Name == name {
			return a.URL, nil
		}
	}
	return "", fmt.Errorf("a versão %s não tem o arquivo %s", r.Tag, name)
}

// newer diz se a versão X.Y.Z a é mais nova que b.
func newer(a, b string) bool {
	pa, pb := strings.Split(a, "."), strings.Split(b, ".")
	if len(pa) != 3 || len(pb) != 3 {
		return false
	}
	for i := range pa {
		x, err1 := strconv.Atoi(pa[i])
		y, err2 := strconv.Atoi(pb[i])
		if err1 != nil || err2 != nil {
			return false
		}
		if x != y {
			return x > y
		}
	}
	return false
}

func get(url string, limit time.Duration) (*http.Response, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "glitchyPixel/"+Version)
	res, err := (&http.Client{Timeout: limit}).Do(req)
	if err != nil {
		return nil, errors.New("sem resposta do GitHub; confira a internet")
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, fmt.Errorf("o GitHub respondeu %s", res.Status)
	}
	return res, nil
}

func latestRelease() (release, error) {
	var r release
	res, err := get(updateAPI, 20*time.Second)
	if err != nil {
		return r, err
	}
	defer res.Body.Close()
	return r, json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&r)
}

// CheckUpdate olha a última release, sem baixar nada.
func (a *App) CheckUpdate() (UpdateInfo, error) {
	r, err := latestRelease()
	if err != nil {
		return UpdateInfo{Current: Version}, err
	}
	latest := strings.TrimPrefix(r.Tag, "v")
	return UpdateInfo{
		Current: Version, Latest: latest, Available: newer(latest, Version),
		Notes: strings.TrimSpace(strings.ReplaceAll(r.Body, "\r\n", "\n")), URL: r.URL,
	}, nil
}

// StartUpdate baixa, confere, troca o .exe, abre a versão nova e fecha esta.
func (a *App) StartUpdate() error {
	if !a.updating.CompareAndSwap(false, true) {
		return errors.New("a atualização já está em andamento")
	}
	defer a.updating.Store(false)
	self, err := os.Executable()
	if err != nil {
		return err
	}
	exe, old, err := installLatest(self, func(pct int) { runtime.EventsEmit(a.ctx, "update-progress", pct) })
	if err != nil {
		return err
	}
	if err := exec.Command(exe, prevFlag+old, pidFlag+strconv.Itoa(os.Getpid())).Start(); err != nil {
		return fmt.Errorf("a versão nova está em %s, mas não consegui abri-la: %w", exe, err)
	}
	runtime.Quit(a.ctx)
	return nil
}

// targetFor é onde a versão nova fica: na mesma pasta e com o mesmo nome, para
// os atalhos continuarem valendo. Só o nome com versão, que é o do download,
// vira glitchyPixel.exe, senão ele mentiria depois da primeira atualização.
func targetFor(self string) string {
	if isVersioned(self) {
		return filepath.Join(filepath.Dir(self), "glitchyPixel.exe")
	}
	return self
}

func isVersioned(file string) bool {
	return strings.HasPrefix(strings.ToLower(filepath.Base(file)), "glitchypixel-v")
}

// installLatest põe a última release no lugar de self. Devolve o caminho dela
// e o arquivo que sobrou da versão atual.
func installLatest(self string, progress func(int)) (exe, old string, err error) {
	r, err := latestRelease()
	if err != nil {
		return "", "", err
	}
	latest := strings.TrimPrefix(r.Tag, "v")
	if !newer(latest, Version) {
		return "", "", errors.New("não há versão nova")
	}
	name := "glitchyPixel-v" + latest + ".exe"
	exeURL, err := r.asset(name)
	if err != nil {
		return "", "", err
	}
	sumsURL, err := r.asset(sumsName)
	if err != nil {
		return "", "", err
	}
	want, err := expectedSum(sumsURL, name)
	if err != nil {
		return "", "", err
	}

	target := targetFor(self)
	part := target + ".part"
	defer os.Remove(part)
	if err := download(exeURL, part, want, progress); err != nil {
		return "", "", err
	}

	// O Windows não deixa sobrescrever um .exe aberto, mas deixa renomear.
	backup := target + ".old"
	_ = os.Remove(backup)
	moved := false
	if _, err := os.Stat(target); err == nil {
		if err := os.Rename(target, backup); err != nil {
			return "", "", err
		}
		moved = true
	}
	if err := os.Rename(part, target); err != nil {
		if moved {
			_ = os.Rename(backup, target)
		}
		return "", "", err
	}
	if target != self {
		if moved {
			_ = os.Remove(backup)
		}
		return target, self, nil
	}
	return target, backup, nil
}

// expectedSum acha a linha "<sha256>  <arquivo>" no SHA256SUMS.txt.
func expectedSum(url, name string) (string, error) {
	res, err := get(url, 20*time.Second)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return "", err
	}
	for _, line := range strings.Split(string(b), "\n") {
		f := strings.Fields(line)
		if len(f) == 2 && strings.TrimPrefix(f[1], "*") == name {
			return strings.ToLower(f[0]), nil
		}
	}
	return "", fmt.Errorf("o %s não traz o arquivo %s", sumsName, name)
}

func download(url, file, want string, progress func(int)) error {
	f, err := os.OpenFile(file, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return fmt.Errorf("não consigo gravar na pasta do app: %w", err)
	}
	defer f.Close()
	res, err := get(url, 15*time.Minute)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	sum := sha256.New()
	p := &progressWriter{total: res.ContentLength, last: -1, report: progress}
	if _, err := io.Copy(io.MultiWriter(f, sum, p), res.Body); err != nil {
		return fmt.Errorf("o download foi interrompido: %w", err)
	}
	if got := hex.EncodeToString(sum.Sum(nil)); got != want {
		return errors.New("o arquivo baixado não confere com o da release; nada foi trocado")
	}
	return f.Close()
}

type progressWriter struct {
	n, total int64
	last     int
	report   func(int)
}

func (p *progressWriter) Write(b []byte) (int, error) {
	p.n += int64(len(b))
	if p.total > 0 {
		if pct := int(p.n * 100 / p.total); pct != p.last {
			p.last = pct
			p.report(pct)
		}
	}
	return len(b), nil
}

// finishUpdate roda ao abrir: se esta cópia foi aberta por uma atualização,
// espera a anterior sair e devolve o arquivo dela, para ser apagado.
func finishUpdate(self string, args []string) string {
	old := ""
	for _, arg := range args {
		if v, ok := strings.CutPrefix(arg, pidFlag); ok {
			if pid, err := strconv.Atoi(v); err == nil {
				waitExit(pid, 15*time.Second)
			}
		}
		if v, ok := strings.CutPrefix(arg, prevFlag); ok {
			old = v
		}
	}
	// Só apaga o que uma atualização deixa: na pasta do app, com esses nomes.
	if old == "" || old == self || filepath.Dir(old) != filepath.Dir(self) || (old != self+".old" && !isVersioned(old)) {
		return ""
	}
	return old
}

func waitExit(pid int, limit time.Duration) {
	p, err := os.FindProcess(pid)
	if err != nil {
		return // já saiu
	}
	done := make(chan struct{})
	go func() { _, _ = p.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(limit):
	}
}

// removeOld insiste um pouco: o antivírus às vezes segura o arquivo.
func removeOld(file string) {
	for i := 0; i < 20; i++ {
		if err := os.Remove(file); err == nil || errors.Is(err, os.ErrNotExist) {
			return
		}
		time.Sleep(500 * time.Millisecond)
	}
}
