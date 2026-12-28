//go:build windows

package main

import (
	"errors"
	"slices"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/display"
	"smena/internal/rota"
)

var (
	fillRect = user.NewProc("FillRect")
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

type alert struct {
	preview bool
	notice  rota.Notice
	cfg     rota.Config
	path    string
}
type popup struct {
	player player
	hwnd   win.HWND
	icon   win.HICON
	queue  []alert
}

func (p *popup) init(icon win.HICON) error {
	p.icon = icon
	class := ptr("SmenaReminder")
	wc := win.WNDCLASSEX{LpfnWndProc: windows.NewCallback(p.proc), HInstance: win.GetModuleHandle(nil), HCursor: win.LoadCursor(0, win.MAKEINTRESOURCE(win.IDC_HAND)), LpszClassName: class}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if win.RegisterClassEx(&wc) == 0 {
		return errors.New("Не удалось зарегистрировать окно напоминаний.")
	}
	p.hwnd = win.CreateWindowEx(win.WS_EX_TOOLWINDOW|win.WS_EX_TOPMOST|win.WS_EX_NOACTIVATE|win.WS_EX_LAYERED, class, ptr("Смена · уведомление"), win.WS_POPUP, 0, 0, px(400), px(146), 0, 0, wc.HInstance, nil)
	if p.hwnd == 0 {
		return errors.New("Не удалось создать окно напоминаний.")
	}
	return nil
}
func (p *popup) cleanup() { p.clear(); win.DestroyWindow(p.hwnd) }
func (p *popup) clear() {
	win.KillTimer(p.hwnd, 1)
	p.player.stop()
	p.queue = nil
	win.ShowWindow(p.hwnd, win.SW_HIDE)
}
func regular(a alert) bool { return a.notice.Interval && !a.preview }

// Never build up old repeats when the popup stays visible until clicked.
// Other alerts keep their order and are not sounded a second time.
func (p *popup) cancelInterval() {
	if len(p.queue) == 0 {
		return
	}
	visible := regular(p.queue[0])
	p.queue = slices.DeleteFunc(p.queue, regular)
	if visible {
		if len(p.queue) == 0 {
			p.clear()
			return
		}
		win.KillTimer(p.hwnd, 1)
		p.player.stop()
		_ = p.present(false)
	}
}
func (p *popup) add(batch ...alert) error {
	if slices.ContainsFunc(batch, regular) {
		p.queue = slices.DeleteFunc(p.queue, regular)
	}
	// A pending manual notification must not hide a new alert.
	win.KillTimer(p.hwnd, 1)
	p.queue = append(batch, p.queue...)
	return p.present(true)
}
func (p *popup) present(withSound bool) error {
	a := p.queue[0]
	work := popupArea(a.cfg.Monitor)
	w, pad := px(406), px(18)
	dc := win.GetDC(p.hwnd)
	contentBottom := noticeText(dc, a.notice, true, a.cfg.Theme == "dark")
	win.ReleaseDC(p.hwnd, dc)
	h := contentBottom + px(52)
	x, y := display.Place(work, a.cfg.Position, w, h, pad)
	// LWA_ALPHA applies to the whole window, including text and the icon.
	setOpacity.Call(uintptr(p.hwnd), 0, uintptr(display.Alpha(a.cfg.Transparency)), 2)
	roundWindow(p.hwnd, w, h)
	win.SetWindowPos(p.hwnd, win.HWND_TOPMOST, x, y, w, h, win.SWP_SHOWWINDOW|win.SWP_NOACTIVATE)
	win.InvalidateRect(p.hwnd, nil, false)
	if a.cfg.Timeout > 0 {
		win.SetTimer(p.hwnd, 1, uint32(a.cfg.Timeout*1000), 0)
	}
	if withSound {
		return p.player.play(a.cfg.Tone(a.notice.Alarm), a.notice.Alarm, a.path)
	}
	return nil
}

// Used by the Windows integration test on the packaged executable.
func (p *popup) checkOpacity(percent int) bool {
	var alpha byte
	ok, _, _ := user.NewProc("GetLayeredWindowAttributes").Call(uintptr(p.hwnd), 0, uintptr(unsafe.Pointer(&alpha)), 0)
	return ok != 0 && alpha == display.Alpha(percent)
}

func (p *popup) dismiss() {
	win.KillTimer(p.hwnd, 1)
	if len(p.queue) <= 1 {
		p.clear()
		return
	}
	p.queue = p.queue[1:]
	p.player.stop()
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

// Use the same width, font and wrapping flags when measuring and painting.
// Task descriptions can span several lines, and the window grows to fit.
func textLine(dc win.HDC, s string, x, y, size, weight int32, color win.COLORREF, measure bool) int32 {
	return drawTextFace(dc, s, x, y, size, weight, color, measure, "Segoe UI")
}
func drawTextFace(dc win.HDC, s string, x, y, size, weight int32, color win.COLORREF, measure bool, face string) int32 {
	lf := win.LOGFONT{LfHeight: -px(size), LfWeight: weight, LfQuality: 5}
	copy(lf.LfFaceName[:], windows.StringToUTF16(face))
	f := win.CreateFontIndirect(&lf)
	old := win.SelectObject(dc, win.HGDIOBJ(f))
	win.SetTextColor(dc, color)
	r := win.RECT{Left: px(x), Top: y, Right: px(388), Bottom: y + px(400)}
	flags := uint32(win.DT_WORDBREAK | win.DT_NOPREFIX | win.DT_EDITCONTROL)
	if measure {
		flags |= win.DT_CALCRECT
	}
	height := win.DrawTextEx(dc, ptr(s), -1, &r, flags, nil)
	win.SelectObject(dc, old)
	win.DeleteObject(win.HGDIOBJ(f))
	return y + max(height, px(size+3))
}
func noticeText(dc win.HDC, n rota.Notice, measure, dark bool) int32 {
	fg, body := win.RGB(28, 35, 58), win.RGB(67, 76, 99)
	if dark {
		fg = win.RGB(240, 242, 255)
		body = win.RGB(204, 211, 235)
	}
	y := textLine(dc, n.Title, 21, px(48), 20, 600, fg, measure)
	return textLine(dc, n.Detail, 21, y+px(7), 16, 400, body, measure)
}
func (p *popup) paint(dc win.HDC) {
	a := p.queue[0]
	dark := a.cfg.Theme == "dark"
	var r win.RECT
	win.GetClientRect(p.hwnd, &r)
	c := panelPalette(dark, a.cfg.AccentColor)
	paintSurface(dc, r, c)
	roundedFill(dc, px(7), px(20), px(4), r.Bottom-px(40), px(4), c.accent)
	win.DrawIconEx(dc, px(21), px(14), p.icon, px(26), px(26), 0, 0, win.DI_NORMAL)
	textLine(dc, "Смена", 56, px(16), 15, 600, c.heading, false)
	textLine(dc, "×", 369, px(10), 23, 400, c.muted, false)
	y := noticeText(dc, a.notice, false, dark)
	hint := "Нажмите, чтобы закрыть"
	if len(p.queue) > 1 {
		hint = "Нажмите для следующего напоминания"
	}
	textLine(dc, hint, 21, y+px(14), 14, 400, c.muted, false)
}
