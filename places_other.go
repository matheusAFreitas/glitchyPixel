//go:build !windows

package main

import (
	"os"
	"path/filepath"
)

func picturesDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, "Pictures")
}

func cameraCards() []string { return nil }

func onlyInCloud(os.FileInfo) bool { return false }

func showFile(string) error { return nil }
