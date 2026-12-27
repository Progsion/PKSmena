//go:build windows

package main

import (
	"fmt"
	"sort"
	"strings"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/app"
	"smena/internal/display"
)

type monitorInfoEx struct {
	win.MONITORINFO
	Device [32]uint16
}
type screenInfo struct {
	display.Screen
	Label string
}

var (
	enumDisplays = user.NewProc("EnumDisplayMonitors")
	monitorInfo  = user.NewProc("GetMonitorInfoW")
	setOpacity   = user.NewProc("SetLayeredWindowAttributes")
	// Windows enumerates synchronously on the locked UI thread. Register the
	// callback only once, including when settings poll for monitor changes.
	enumerated     []screenInfo
	collectDisplay = windows.NewCallback(func(handle, dc, rect, param uintptr) uintptr {
		var m monitorInfoEx
		m.CbSize = uint32(unsafe.Sizeof(m))
		ok, _, _ := monitorInfo.Call(handle, uintptr(unsafe.Pointer(&m)))
		if ok == 0 {
			return 1
		}
		id := windows.UTF16ToString(m.Device[:])
		name := strings.TrimPrefix(id, `\\.\DISPLAY`)
		primary := m.DwFlags&1 != 0
		r := m.RcMonitor
		label := fmt.Sprintf("Экран %s · %d × %d", name, r.Right-r.Left, r.Bottom-r.Top)
		if primary {
			label += " · основной"
		}
		enumerated = append(enumerated, screenInfo{display.Screen{ID: id, Area: display.Rect(m.RcWork), Primary: primary}, label})
		return 1
	})
)

func screens() []screenInfo {
	enumerated = nil
	enumDisplays.Call(0, 0, collectDisplay, 0)
	result := enumerated
	enumerated = nil
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return result
}
func monitorChoices() []app.Monitor {
	list := []app.Monitor{}
	for _, s := range screens() {
		list = append(list, app.Monitor{ID: s.ID, Label: s.Label, Primary: s.Primary})
	}
	return list
}
func popupArea(id string) display.Rect {
	var list []display.Screen
	for _, s := range screens() {
		list = append(list, s.Screen)
	}
	return display.Select(list, id, display.Rect(workArea()))
}
