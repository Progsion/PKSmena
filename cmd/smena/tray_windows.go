//go:build windows

package main

import (
	"fmt"
	"time"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/display"
)

const menuWidth, menuHeight = 310, 214
const (
	openRow = iota
	repeatRow
	exitRow
)

var menuRows = [...]struct{ top, bottom int32 }{{56, 98}, {98, 156}, {164, 206}}

type trayPanel struct {
	hwnd   win.HWND
	active int
}

func (p *trayPanel) hide() {
	if p.hwnd != 0 && win.IsWindowVisible(p.hwnd) {
		win.ShowWindow(p.hwnd, win.SW_HIDE)
	}
}

func (p *trayPanel) refresh() {
	if p.hwnd != 0 && win.IsWindowVisible(p.hwnd) {
		win.InvalidateRect(p.hwnd, nil, false)
	}
}

func (h *host) initPanel() bool {
	if h.panel.hwnd != 0 {
		return true
	}
	class := ptr("SmenaTrayMenu")
	wc := win.WNDCLASSEX{LpfnWndProc: windows.NewCallback(h.menuProc), HInstance: win.GetModuleHandle(nil), HCursor: win.LoadCursor(0, win.MAKEINTRESOURCE(win.IDC_ARROW)), LpszClassName: class}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if win.RegisterClassEx(&wc) == 0 {
		return false
	}
	w, height := px(menuWidth), px(menuHeight)
	h.panel.hwnd = win.CreateWindowEx(win.WS_EX_TOOLWINDOW|win.WS_EX_TOPMOST, class, ptr("Смена · меню"), win.WS_POPUP, 0, 0, w, height, h.tray.HWnd, 0, wc.HInstance, nil)
	if h.panel.hwnd == 0 {
		return false
	}
	roundWindow(h.panel.hwnd, w, height)
	return true
}

func cursorWorkArea(pt win.POINT) win.RECT {
	r := win.RECT{Left: pt.X, Top: pt.Y, Right: pt.X + 1, Bottom: pt.Y + 1}
	m, _, _ := user.NewProc("MonitorFromRect").Call(uintptr(unsafe.Pointer(&r)), win.MONITOR_DEFAULTTONEAREST)
	var info win.MONITORINFO
	info.CbSize = uint32(unsafe.Sizeof(info))
	if win.GetMonitorInfo(win.HMONITOR(m), &info) {
		return info.RcWork
	}
	return workArea()
}

func (h *host) menu() {
	if !h.initPanel() {
		h.show()
		return
	}
	var pt win.POINT
	win.GetCursorPos(&pt)
	r := cursorWorkArea(pt)
	w, height, pad := px(menuWidth), px(menuHeight), px(8)
	x, y := display.PlaceTray(display.Rect(r), pt.X, pt.Y, w, height, pad)
	h.panel.active = -1
	hwnd := h.panel.hwnd
	win.SetForegroundWindow(h.tray.HWnd)
	win.SetWindowPos(hwnd, win.HWND_TOPMOST, x, y, w, height, win.SWP_SHOWWINDOW)
	win.SetForegroundWindow(hwnd)
	win.SetFocus(hwnd)
	h.panel.refresh()
}

func menuRowAt(lp uintptr) int {
	x, y := int32(int16(lp)), int32(int16(lp>>16))
	if x >= px(8) && x < px(menuWidth-8) {
		for i, r := range menuRows {
			if y >= px(r.top) && y < px(r.bottom) {
				return i
			}
		}
	}
	return -1
}

func (h *host) chooseMenuRow(row int) {
	switch row {
	case openRow:
		h.show()
	case repeatRow:
		if err := h.sess.SetIntervalEnabled(!h.sess.Plan.Interval.Enabled, time.Now()); err != nil {
			h.panel.hide()
			message("Не удалось изменить повтор уведомлений.\n" + err.Error())
			return
		}
		if !h.sess.Plan.Interval.Enabled {
			h.pop.cancelInterval()
		}
		h.panel.refresh()
		if h.publishInterval != nil {
			h.publishInterval()
		}
	case exitRow:
		h.exit()
	}
}

func (h *host) menuProc(hwnd win.HWND, msg uint32, wp, lp uintptr) uintptr {
	p := &h.panel
	switch msg {
	case win.WM_GETDLGCODE:
		return win.DLGC_WANTALLKEYS
	case win.WM_PAINT:
		var ps win.PAINTSTRUCT
		dc := win.BeginPaint(hwnd, &ps)
		h.drawPanel(dc)
		win.EndPaint(hwnd, &ps)
		return 0
	case win.WM_ERASEBKGND:
		return 1
	case win.WM_ACTIVATE:
		if wp&0xffff == win.WA_INACTIVE {
			p.hide()
		}
	case win.WM_CLOSE, win.WM_KILLFOCUS:
		p.hide()
		return 0
	case win.WM_MOUSEMOVE:
		if row := menuRowAt(lp); p.active != row {
			p.active = row
			p.refresh()
		}
		return 0
	case win.WM_LBUTTONUP:
		h.chooseMenuRow(menuRowAt(lp))
		return 0
	case win.WM_KEYDOWN:
		switch wp {
		case win.VK_ESCAPE:
			p.hide()
		case win.VK_UP:
			if p.active <= 0 {
				p.active = len(menuRows)
			}
			p.active--
		case win.VK_DOWN, win.VK_TAB:
			p.active = (p.active + 1) % len(menuRows)
		case win.VK_RETURN, win.VK_SPACE:
			if lp&(1<<30) == 0 {
				h.chooseMenuRow(p.active)
			}
		}
		p.refresh()
		return 0
	}
	return win.DefWindowProc(hwnd, msg, wp, lp)
}

func (h *host) drawPanel(target win.HDC) {
	w, height := px(menuWidth), px(menuHeight)
	dc := win.CreateCompatibleDC(target)
	defer win.DeleteDC(dc)
	bmp := win.CreateCompatibleBitmap(target, w, height)
	defer win.DeleteObject(win.HGDIOBJ(bmp))
	old := win.SelectObject(dc, win.HGDIOBJ(bmp))
	defer win.SelectObject(dc, old)
	c := panelPalette(h.sess.Plan.Theme == "dark", h.sess.Plan.AccentColor)
	paintSurface(dc, win.RECT{Right: w, Bottom: height}, c)
	win.DrawIconEx(dc, px(19), px(13), h.tray.HIcon, px(26), px(26), 0, 0, win.DI_NORMAL)
	textLine(dc, "Смена", 56, px(13), 17, 600, c.heading, false)
	for _, y := range []int32{51, 160} {
		fill(dc, win.RECT{Left: px(18), Top: px(y), Right: w - px(18), Bottom: px(y) + 1}, c.edge)
	}
	if i := h.panel.active; i >= 0 && i < len(menuRows) {
		row := menuRows[i]
		roundedFill(dc, px(8), px(row.top), w-px(16), px(row.bottom-row.top), px(20), c.hover)
	}
	// Calendar, bell, and power from the built-in Windows symbol font.
	for i, glyph := range []string{"\uE787", "\uEA8F", "\uE7E8"} {
		col := c.muted
		if i == exitRow {
			col = c.danger
		}
		row := menuRows[i]
		drawTextFace(dc, glyph, 23, px((row.top+row.bottom)/2-9), 18, 400, col, false, "Segoe MDL2 Assets")
	}
	textLine(dc, "Открыть календарь", 56, px(66), 15, 500, c.ink, false)
	textLine(dc, "Повтор уведомлений", 56, px(105), 15, 500, c.ink, false)
	r := h.sess.Plan.Interval
	state := "Выкл."
	track, thumb, dx := c.muted, win.RGB(255, 255, 255), int32(3)
	if r.Enabled {
		state = "Вкл."
		track, dx = c.accent, 23
		if 299*int(byte(track))+587*int(byte(track>>8))+114*int(byte(track>>16)) > 150000 {
			thumb = win.RGB(24, 28, 44)
		}
	}
	textLine(dc, fmt.Sprintf("%s · раз в %d мин", state, r.Minutes), 56, px(128), 13, 400, c.muted, false)
	roundedFill(dc, px(245), px(114), px(46), px(26), px(26), c.edge)
	roundedFill(dc, px(246), px(115), px(44), px(24), px(24), track)
	roundedFill(dc, px(246+dx), px(118), px(18), px(18), px(18), thumb)
	textLine(dc, "Выход", 56, px(174), 15, 500, c.danger, false)
	win.BitBlt(target, 0, 0, w, height, dc, 0, 0, win.SRCCOPY)
}

// Runs only in the isolated Windows smoke profile.
func (h *host) clickTestSwitch() {
	point := uintptr(px(265)) | uintptr(px(126))<<16
	win.SendMessage(h.panel.hwnd, win.WM_LBUTTONUP, 0, point)
}

func (h *host) verifyTrayPanel() bool {
	if !h.initPanel() || !hasRoundedCorners(h.panel.hwnd) {
		return false
	}
	dc := win.GetDC(h.panel.hwnd)
	h.drawPanel(dc)
	win.ReleaseDC(h.panel.hwnd, dc)
	h.clickTestSwitch()
	if !h.sess.Plan.Interval.Enabled || h.sess.Plan.Interval.StartedAt <= 0 || h.wantOpen {
		return false
	}
	h.clickTestSwitch()
	saved, err := h.store.Load(time.Now())
	return err == nil && !saved.Plan.Interval.Enabled && !h.sess.Plan.Interval.Enabled && !h.wantOpen
}
