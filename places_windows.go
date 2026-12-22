package main

import (
	"os"
	"path/filepath"
	"syscall"

	"golang.org/x/sys/windows"
)

// picturesDir é a pasta Imagens do Windows, mesmo que esteja no OneDrive ou em
// outro disco.
func picturesDir() string {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_Pictures, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return ""
	}
	return dir
}

// cameraCards acha os cartões de câmera: discos deste computador com DCIM na
// raiz. Os de rede ficam de fora, porque um que caiu faria o app esperar.
func cameraCards() []string {
	var list []string
	mask, err := windows.GetLogicalDrives()
	if err != nil {
		return nil
	}
	for i := 0; i < 26; i++ {
		root := string(rune('A'+i)) + `:\`
		if mask&(1<<i) == 0 {
			continue
		}
		p, err := windows.UTF16PtrFromString(root)
		if err != nil {
			continue
		}
		if t := windows.GetDriveType(p); t != windows.DRIVE_REMOVABLE && t != windows.DRIVE_FIXED {
			continue
		}
		if dir := filepath.Join(root, "DCIM"); isDir(dir) {
			list = append(list, dir)
		}
	}
	return list
}

// onlyInCloud diz se a foto está no OneDrive sem ter sido baixada.
func onlyInCloud(st os.FileInfo) bool {
	d, ok := st.Sys().(*syscall.Win32FileAttributeData)
	return ok && d.FileAttributes&(windows.FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS|windows.FILE_ATTRIBUTE_RECALL_ON_OPEN) != 0
}
