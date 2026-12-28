//go:build windows

package main

import (
	"strconv"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"
)

var (
	gdi                 = windows.NewLazySystemDLL("gdi32.dll")
	createRoundedRegion = gdi.NewProc("CreateRoundRectRgn")
	setWindowRegion     = user.NewProc("SetWindowRgn")
)

// A real window region clips the hit area as well as the pixels of a layered
// notification. On success Windows takes ownership and replaces the old region.
func roundWindow(hwnd win.HWND, w, h int32) {
	r, _, _ := createRoundedRegion.Call(0, 0, uintptr(w+1), uintptr(h+1), uintptr(px(32)), uintptr(px(32)))
	if r == 0 {
		return
	}
	if ok, _, _ := setWindowRegion.Call(uintptr(hwnd), r, 0); ok == 0 {
		win.DeleteObject(win.HGDIOBJ(r))
	}
}

func hasRoundedCorners(hwnd win.HWND) bool {
	r := win.CreateRectRgn(0, 0, 1, 1)
	if r == 0 {
		return false
	}
	defer win.DeleteObject(win.HGDIOBJ(r))
	ok, _, _ := user.NewProc("GetWindowRgn").Call(uintptr(hwnd), uintptr(r))
	pt := gdi.NewProc("PtInRegion")
	corner, _, _ := pt.Call(uintptr(r), 0, 0)
	inside, _, _ := pt.Call(uintptr(r), uintptr(px(20)), uintptr(px(20)))
	return ok != 0 && corner == 0 && inside != 0
}

type panelColors struct{ surface, ink, muted, edge, hover, accent, heading, danger win.COLORREF }

func panelPalette(dark bool, value string) panelColors {
	c := panelColors{
		surface: win.RGB(255, 255, 255), ink: win.RGB(28, 35, 58), muted: win.RGB(99, 109, 134),
		edge: win.RGB(215, 220, 234), hover: win.RGB(241, 243, 250),
		accent: win.RGB(88, 75, 217), danger: win.RGB(184, 52, 77),
	}
	if dark {
		c = panelColors{
			surface: win.RGB(25, 29, 45), ink: win.RGB(240, 242, 255), muted: win.RGB(171, 180, 207),
			edge: win.RGB(63, 70, 95), hover: win.RGB(42, 48, 69),
			accent: win.RGB(171, 165, 255), danger: win.RGB(255, 151, 167),
		}
	}
	c.heading = c.accent
	if len(value) == 7 {
		if code, err := strconv.ParseUint(value[1:], 16, 24); err == nil {
			c.accent = win.RGB(byte(code>>16), byte(code>>8), byte(code))
			c.heading = c.ink
		}
	}
	return c
}

func roundedFill(dc win.HDC, x, y, w, h, diameter int32, color win.COLORREF) {
	b := win.CreateBrushIndirect(&win.LOGBRUSH{LbStyle: win.BS_SOLID, LbColor: color})
	oldBrush := win.SelectObject(dc, win.HGDIOBJ(b))
	oldPen := win.SelectObject(dc, win.GetStockObject(win.NULL_PEN))
	win.RoundRect(dc, x, y, x+w+1, y+h+1, diameter, diameter)
	win.SelectObject(dc, oldPen)
	win.SelectObject(dc, oldBrush)
	win.DeleteObject(win.HGDIOBJ(b))
}

func paintSurface(dc win.HDC, r win.RECT, c panelColors) {
	fill(dc, r, c.edge)
	n := px(1)
	roundedFill(dc, n, n, r.Right-2*n, r.Bottom-2*n, px(30), c.surface)
	win.SetBkMode(dc, win.TRANSPARENT)
}
