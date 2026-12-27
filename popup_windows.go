//go:build windows

package main

import (
	"errors"
	"strings"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/rota"
)

var (
	fillRect = user.NewProc("FillRect")
	beep     = user.NewProc("MessageBeep")
	mciSend  = windows.NewLazySystemDLL("winmm.dll").NewProc("mciSendStringW")
	dpi      int32
)

func px(n int32) int32 {
	if dpi == 0 {
		dc := win.GetDC(0)
		dpi = win.GetDeviceCaps(dc, win.LOGPIXELSX)
		win.ReleaseDC(0, dc)
		if dpi < 48 {
			dpi = 96
		}
	}
	return (n*dpi + 48) / 96
}
func workArea() win.RECT {
	var m win.MONITORINFO
	m.CbSize = uint32(unsafe.Sizeof(m))
	if win.GetMonitorInfo(win.MonitorFromWindow(0, win.MONITOR_DEFAULTTOPRIMARY), &m) {
		return m.RcWork
	}
	return win.RECT{Right: win.GetSystemMetrics(0), Bottom: win.GetSystemMetrics(1)}
}
func mci(s string) bool {
	r, _, _ := mciSend.Call(uintptr(unsafe.Pointer(ptr(s))), 0, 0, 0)
	return r == 0
}
func play(sound, path string) error {
	mci("close smena_audio")
	if sound == "mute" {
		return nil
	}
	if sound == "file" {
		kind := "waveaudio"
		if strings.HasSuffix(path, ".mp3") {
			kind = "mpegvideo"
		}
		// path points to an app-owned copy. Never insert an uploaded filename.
		if mci(`open "`+path+`" type `+kind+" alias smena_audio") && mci("play smena_audio") {
			return nil
		}
		beep.Call(0x40)
		return errors.New("Не удалось воспроизвести файл. Использован системный звук.")
	}
	beep.Call(0x40)
	return nil
}

type alert struct {
	notice rota.Notice
	cfg    rota.Config
	path   string
}
type popup struct {
	hwnd  win.HWND
	icon  win.HICON
	queue []alert
}

func (p *popup) init(icon win.HICON) error {
	p.icon = icon
	class := ptr("SmenaReminder")
	wc := win.WNDCLASSEX{LpfnWndProc: windows.NewCallback(p.proc), HInstance: win.GetModuleHandle(nil), HCursor: win.LoadCursor(0, win.MAKEINTRESOURCE(win.IDC_HAND)), LpszClassName: class}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if win.RegisterClassEx(&wc) == 0 {
		return errors.New("Не удалось зарегистрировать окно напоминаний.")
	}
	p.hwnd = win.CreateWindowEx(win.WS_EX_TOOLWINDOW|win.WS_EX_TOPMOST|win.WS_EX_NOACTIVATE, class, ptr("Смена · уведомление"), win.WS_POPUP|win.WS_BORDER, 0, 0, px(400), px(146), 0, 0, wc.HInstance, nil)
	if p.hwnd == 0 {
		return errors.New("Не удалось создать окно напоминаний.")
	}
	return nil
}
func (p *popup) cleanup() { p.clear(); win.DestroyWindow(p.hwnd) }
func (p *popup) clear() {
	win.KillTimer(p.hwnd, 1)
	mci("close smena_audio")
	p.queue = nil
	win.ShowWindow(p.hwnd, win.SW_HIDE)
}
func (p *popup) add(a alert) error {
	// A pending manual notification must not hide a new alert.
	win.KillTimer(p.hwnd, 1)
	p.queue = append([]alert{a}, p.queue...)
	return p.present(true)
}
func (p *popup) present(withSound bool) error {
	a := p.queue[0]
	work := workArea()
	w, h, pad := px(406), px(150), px(18)
	x, y := work.Right-w-pad, work.Bottom-h-pad
	pos := a.cfg.Position
	if pos == "tl" || pos == "bl" {
		x = work.Left + pad
	}
	if pos == "tl" || pos == "tr" {
		y = work.Top + pad
	}
	if pos == "center" {
		x = (work.Left + work.Right - w) / 2
		y = (work.Top + work.Bottom - h) / 2
	}
	win.SetWindowPos(p.hwnd, win.HWND_TOPMOST, x, y, w, h, win.SWP_SHOWWINDOW|win.SWP_NOACTIVATE)
	win.InvalidateRect(p.hwnd, nil, false)
	if a.cfg.Timeout > 0 {
		win.SetTimer(p.hwnd, 1, uint32(a.cfg.Timeout*1000), 0)
	}
	if withSound {
		return play(a.cfg.Sound, a.path)
	}
	return nil
}
func (p *popup) dismiss() {
	win.KillTimer(p.hwnd, 1)
	if len(p.queue) <= 1 {
		p.clear()
		return
	}
	p.queue = p.queue[1:]
	mci("close smena_audio")
	_ = p.present(false)
}
func (p *popup) proc(hwnd win.HWND, msg uint32, wp, lp uintptr) uintptr {
	switch msg {
	case win.WM_PAINT:
		var ps win.PAINTSTRUCT
		dc := win.BeginPaint(hwnd, &ps)
		if len(p.queue) > 0 {
			p.paint(dc)
		}
		win.EndPaint(hwnd, &ps)
		return 0
	case win.WM_CLOSE, win.WM_LBUTTONUP, win.WM_RBUTTONUP:
		p.dismiss()
		return 0
	case win.WM_TIMER:
		if wp == 1 {
			p.dismiss()
			return 0
		}
	}
	return win.DefWindowProc(hwnd, msg, wp, lp)
}
func fill(dc win.HDC, r win.RECT, color win.COLORREF) {
	b := win.CreateBrushIndirect(&win.LOGBRUSH{LbStyle: win.BS_SOLID, LbColor: color})
	fillRect.Call(uintptr(dc), uintptr(unsafe.Pointer(&r)), uintptr(b))
	win.DeleteObject(win.HGDIOBJ(b))
}
func draw(dc win.HDC, s string, x, y, size, weight int32, color win.COLORREF) {
	lf := win.LOGFONT{LfHeight: -px(size), LfWeight: weight, LfQuality: 5}
	copy(lf.LfFaceName[:], windows.StringToUTF16("Segoe UI"))
	f := win.CreateFontIndirect(&lf)
	old := win.SelectObject(dc, win.HGDIOBJ(f))
	win.SetTextColor(dc, color)
	r := win.RECT{Left: px(x), Top: px(y), Right: px(388), Bottom: px(y + size + 13)}
	win.DrawTextEx(dc, ptr(s), -1, &r, win.DT_END_ELLIPSIS|win.DT_SINGLELINE|win.DT_NOPREFIX, nil)
	win.SelectObject(dc, old)
	win.DeleteObject(win.HGDIOBJ(f))
}
func (p *popup) paint(dc win.HDC) {
	n := p.queue[0].notice
	var r win.RECT
	win.GetClientRect(p.hwnd, &r)
	fill(dc, r, win.RGB(255, 255, 255))
	accent := win.RGB(86, 76, 229)
	r.Right = px(5)
	fill(dc, r, accent)
	win.SetBkMode(dc, win.TRANSPARENT)
	win.DrawIconEx(dc, px(21), px(14), p.icon, px(26), px(26), 0, 0, win.DI_NORMAL)
	draw(dc, "Смена", 56, 16, 15, 600, accent)
	draw(dc, "×", 369, 10, 23, 400, win.RGB(110, 116, 139))
	draw(dc, n.Title, 21, 48, 20, 600, win.RGB(28, 35, 58))
	draw(dc, n.Detail, 21, 80, 16, 400, win.RGB(67, 76, 99))
	hint := "Нажмите, чтобы закрыть"
	if len(p.queue) > 1 {
		hint = "Нажмите для следующего напоминания"
	}
	draw(dc, hint, 21, 114, 14, 400, win.RGB(111, 120, 143))
}
