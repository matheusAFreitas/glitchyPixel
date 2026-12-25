package main

import (
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func main() {
	runtime.LockOSThread()
	if os.Args[1] == "cmd" {
		c := exec.Command("explorer.exe")
		c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + os.Args[2] + `"`}
		println("cmd", c.Run().Error())
		return
	}
	_ = windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	s := windows.NewLazySystemDLL("shell32.dll")
	p, _ := windows.UTF16PtrFromString(os.Args[2])
	id, _, _ := s.NewProc("ILCreateFromPathW").Call(uintptr(unsafe.Pointer(p)))
	hr, _, _ := s.NewProc("SHOpenFolderAndSelectItems").Call(id, 0, 0, 0)
	println("api id", id != 0, "hr", hr)
}
