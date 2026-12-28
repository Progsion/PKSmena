//go:build windows

package main

import (
	"errors"
	"unsafe"

	"github.com/lxn/win"
	"golang.org/x/sys/windows"
)

const trayClass = "SmenaCalendarTray"

// The tray and scheduler have a dedicated, never-shown owner. It remains alive
// when the calendar is opened, hidden, or not yet created on sign-in.
func (h *host) startBackground() error {
	h.taskbar = win.RegisterWindowMessage(ptr("TaskbarCreated"))
	class := ptr(trayClass)
	wc := win.WNDCLASSEX{LpfnWndProc: windows.NewCallback(h.backgroundProc), HInstance: win.GetModuleHandle(nil), LpszClassName: class}
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	if win.RegisterClassEx(&wc) == 0 {
		return errors.New("Не удалось зарегистрировать фоновое окно.")
	}
	owner := win.CreateWindowEx(win.WS_EX_TOOLWINDOW, class, ptr(title), win.WS_POPUP, 0, 0, 0, 0, 0, 0, wc.HInstance, nil)
	if owner == 0 {
		return errors.New("Не удалось запустить фоновое окно.")
	}
	h.tray = win.NOTIFYICONDATA{HWnd: owner, UID: 1, UFlags: win.NIF_ICON | win.NIF_TIP | win.NIF_MESSAGE, UCallbackMessage: trayMessage, HIcon: win.LoadIcon(wc.HInstance, win.MAKEINTRESOURCE(2))}
	h.tray.CbSize = uint32(unsafe.Sizeof(h.tray))
	copy(h.tray.SzTip[:], windows.StringToUTF16("Смена · рабочий календарь"))
	if err := h.pop.init(h.tray.HIcon); err != nil {
		return err
	}
	h.inTray = win.Shell_NotifyIcon(win.NIM_ADD, &h.tray)
	if win.SetTimer(owner, checkTimer, 3000, 0) == 0 {
		return errors.New("Не удалось запустить проверку напоминаний.")
	}
	h.check()
	return nil
}
func (h *host) stopBackground() {
	if h.tray.HWnd != 0 {
		win.KillTimer(h.tray.HWnd, checkTimer)
		win.Shell_NotifyIcon(win.NIM_DELETE, &h.tray)
		if h.pop.hwnd != 0 {
			h.pop.cleanup()
		}
		if h.panel.hwnd != 0 {
			win.DestroyWindow(h.panel.hwnd)
		}
		win.DestroyWindow(h.tray.HWnd)
	}
}

// Lazy creation avoids a WebView flash and keeps the sign-in path lightweight.
func (h *host) waitForOpen() bool {
	for !h.wantOpen && !h.quitting {
		var msg win.MSG
		if win.GetMessage(&msg, 0, 0, 0) <= 0 {
			return false
		}
		win.TranslateMessage(&msg)
		win.DispatchMessage(&msg)
	}
	return !h.quitting
}
func (h *host) exit() {
	h.panel.hide()
	h.quitting = true
	if h.window != 0 {
		win.DestroyWindow(h.window)
	}
}
func (h *host) backgroundProc(hwnd win.HWND, msg uint32, wp, lp uintptr) uintptr {
	switch msg {
	case win.WM_TIMER:
		if wp == checkTimer {
			// Explorer may still be starting at sign-in. Keep checking alarms either way.
			if !h.inTray {
				h.inTray = win.Shell_NotifyIcon(win.NIM_ADD, &h.tray)
				h.trayRetries++
				if !h.inTray && h.trayRetries == 4 && (h.window == 0 || !win.IsWindowVisible(h.window)) {
					h.show()
				}
			}
			h.check()
			return 0
		}
	case win.WM_DISPLAYCHANGE:
		h.panel.hide()
		if len(h.pop.queue) > 0 {
			_ = h.pop.present(false)
		}
	case win.WM_CLOSE:
		h.exit()
		return 0
	case wakeMessage:
		h.show()
		return 0
	case trayMessage:
		switch lp {
		case win.WM_LBUTTONUP:
			h.show()
		case win.WM_RBUTTONUP:
			h.menu()
		}
		return 0
	case h.taskbar:
		if h.taskbar != 0 && h.tray.HWnd != 0 {
			h.inTray = win.Shell_NotifyIcon(win.NIM_ADD, &h.tray)
			h.trayRetries = 0
			return 0
		}
	}
	return win.DefWindowProc(hwnd, msg, wp, lp)
}
