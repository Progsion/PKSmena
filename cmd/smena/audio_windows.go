//go:build windows

package main

import (
	"errors"
	"runtime"
	"syscall"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/rota"
	"smena/internal/signal"
)

var playSound = windows.NewLazySystemDLL("winmm.dll").NewProc("PlaySoundW")

// The WebView host initializes a COM STA on the locked UI thread before main.
// Each local WAV/MP3 gets its own DirectShow graph and gain. The interface
// prefixes below follow IUnknown, IGraphBuilder and the two IDispatch interfaces.
type graphVtbl struct {
	win.IUnknownVtbl
	FilterGraph                 [8]uintptr
	Connect, Render, RenderFile uintptr
}
type dispatchVtbl struct {
	win.IUnknownVtbl
	Dispatch [4]uintptr
}
type controlVtbl struct {
	dispatchVtbl
	Run, Pause, Stop uintptr
}
type basicAudioVtbl struct {
	dispatchVtbl
	PutVolume uintptr
}
type mediaControl struct{ vt *controlVtbl }
type basicAudio struct{ vt *basicAudioVtbl }
type filterGraph struct{ vt *graphVtbl }

func guid(s string) windows.GUID {
	id, err := windows.GUIDFromString(s)
	if err != nil {
		panic(err)
	}
	return id
}

var (
	clsGraph   = win.CLSID(guid("{E436EBB3-524F-11CE-9F53-0020AF0BA770}"))
	iidGraph   = win.IID(guid("{56A868A9-0AD4-11CE-B03A-0020AF0BA770}"))
	iidControl = win.IID(guid("{56A868B1-0AD4-11CE-B03A-0020AF0BA770}"))
	iidAudio   = win.IID(guid("{56A868B3-0AD4-11CE-B03A-0020AF0BA770}"))
)

func (g *filterGraph) query(iid *win.IID, dst unsafe.Pointer) bool {
	hr, _, _ := syscall.SyscallN(g.vt.QueryInterface, uintptr(unsafe.Pointer(g)), uintptr(unsafe.Pointer(iid)), uintptr(dst))
	return int32(hr) >= 0
}

type player struct {
	active *mediaControl
	pin    runtime.Pinner
	tone   []byte
}

func (p *player) stop() {
	if c := p.active; c != nil {
		syscall.SyscallN(c.vt.Stop, uintptr(unsafe.Pointer(c)))
		syscall.SyscallN(c.vt.Release, uintptr(unsafe.Pointer(c)))
		p.active = nil
	}
	if p.tone != nil {
		playSound.Call(0, 0, 0)
		p.pin.Unpin()
		p.tone = nil
	}
}
func (p *player) file(path string, volume int) bool {
	var graph *filterGraph
	hr := win.CoCreateInstance(&clsGraph, nil, win.CLSCTX_INPROC_SERVER, &iidGraph, (*unsafe.Pointer)(unsafe.Pointer(&graph)))
	if win.FAILED(hr) {
		return false
	}
	defer syscall.SyscallN(graph.vt.Release, uintptr(unsafe.Pointer(graph)))
	result, _, _ := syscall.SyscallN(graph.vt.RenderFile, uintptr(unsafe.Pointer(graph)), uintptr(unsafe.Pointer(ptr(path))), 0)
	if int32(result) < 0 {
		return false
	}
	var audio *basicAudio
	if !graph.query(&iidAudio, unsafe.Pointer(&audio)) {
		return false
	}
	defer syscall.SyscallN(audio.vt.Release, uintptr(unsafe.Pointer(audio)))
	result, _, _ = syscall.SyscallN(audio.vt.PutVolume, uintptr(unsafe.Pointer(audio)), uintptr(signal.HundredthsDB(volume)))
	if int32(result) < 0 {
		return false
	}
	var ctl *mediaControl
	if !graph.query(&iidControl, unsafe.Pointer(&ctl)) {
		return false
	}
	p.active = ctl
	result, _, _ = syscall.SyscallN(ctl.vt.Run, uintptr(unsafe.Pointer(ctl)))
	if int32(result) < 0 {
		p.stop()
		return false
	}
	return true
}
func (p *player) play(t rota.Tone, alarm bool, path string) error {
	p.stop()
	if t.Mode == "mute" || t.Volume <= 0 {
		return nil
	}
	if t.Mode == "beep" {
		return p.systemSound(t.Volume)
	}
	if t.Mode == "file" && p.file(path, t.Volume) {
		return nil
	}
	p.tone = signal.WAV(t.Volume, alarm)
	p.pin.Pin(&p.tone[0])
	const asyncMemoryNoDefault = 1 | 4 | 2 // SND_ASYNC | SND_MEMORY | SND_NODEFAULT
	ok, _, _ := playSound.Call(uintptr(unsafe.Pointer(&p.tone[0])), 0, asyncMemoryNoDefault)
	if ok == 0 {
		p.stop()
		return errors.New("Не удалось воспроизвести сигнал. Проверьте устройство вывода звука.")
	}
	if t.Mode == "file" {
		return errors.New("Не удалось проиграть файл. Использован встроенный сигнал с выбранной громкостью.")
	}
	return nil
}
