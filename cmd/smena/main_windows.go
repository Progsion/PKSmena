//go:build windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"
	"unsafe"

	webview "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"github.com/lxn/win"
	"golang.org/x/sys/windows"

	"smena/internal/app"
	"smena/internal/page"
	"smena/internal/rota"
)

const title = "Смена — рабочий календарь"
const (
	trayMessage = win.WM_APP + 21
	wakeMessage = win.WM_APP + 22
	checkTimer  = 1728
)

var smoke = len(os.Args) == 2 && os.Args[1] == "--smoke-test"
var user = windows.NewLazySystemDLL("user32.dll")
var appendMenu = user.NewProc("AppendMenuW")

func ptr(s string) *uint16 { return windows.StringToUTF16Ptr(s) }
func message(s string) {
	if smoke {
		fmt.Fprintln(os.Stderr, s)
		os.Exit(1)
	}
	win.MessageBox(0, ptr(s), ptr("Смена"), win.MB_ICONERROR|win.MB_OK)
}

// Use the system dark caption on Windows versions that support it.
// Older versions may use the previous attribute number or ignore both.
func captionTheme(hwnd win.HWND, theme string) {
	attr := windows.NewLazySystemDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute")
	if attr.Find() != nil {
		return
	}
	var dark int32
	if theme == "dark" {
		dark = 1
	}
	for _, key := range []uintptr{20, 19} {
		r, _, _ := attr.Call(uintptr(hwnd), key, uintptr(unsafe.Pointer(&dark)), unsafe.Sizeof(dark))
		if r == 0 {
			break
		}
	}
}

type host struct {
	store    app.Store
	sess     *app.Session
	window   win.HWND
	previous uintptr
	taskbar  uint32
	tray     win.NOTIFYICONDATA
	inTray   bool
	pop      popup
}

func main() {
	runtime.LockOSThread()
	key := `Local\SmenaCalendar.62D2A516.1`
	if smoke {
		key += fmt.Sprint(os.Getpid())
	}
	mutex, err := windows.CreateMutex(nil, false, ptr(key))
	if mutex != 0 {
		defer windows.CloseHandle(mutex)
	}
	if err == windows.ERROR_ALREADY_EXISTS {
		if h := win.FindWindow(ptr("webview"), ptr(title)); h != 0 {
			win.PostMessage(h, wakeMessage, 0, 0)
		}
		return
	}
	if err != nil {
		message(err.Error())
		return
	}
	dir := os.Getenv("LOCALAPPDATA")
	if dir == "" {
		dir, err = os.UserConfigDir()
		if err != nil {
			message(err.Error())
			return
		}
	}
	if smoke {
		dir, err = os.MkdirTemp("", "SmenaSmoke-")
		if err != nil {
			message(err.Error())
			return
		}
		defer os.RemoveAll(dir)
	}
	h := &host{store: app.Store{Dir: filepath.Join(dir, "Smena")}}
	h.sess, err = h.store.Load(time.Now())
	if err != nil {
		message(fmt.Sprintf("Ошибка профиля %s\n%s", h.store.Dir, err))
		return
	}
	if version, err := webviewloader.GetInstalledVersion(); err != nil || version == "" {
		message("Для запуска нужен Microsoft Edge WebView2 Runtime. Установите его с сайта Microsoft и повторите запуск. Ссылка приведена в инструкции.")
		return
	}
	work := workArea()
	width, height := min(px(1370), work.Right-work.Left), min(px(875), work.Bottom-work.Top)
	w := webview.NewWithOptions(webview.WebViewOptions{
		DataPath: filepath.Join(h.store.Dir, "WebView2"), AutoFocus: true,
		WindowOptions: webview.WindowOptions{Title: title, Width: uint(width), Height: uint(height), IconId: 2, Center: true},
	})
	if w == nil {
		message("Не удалось запустить WebView2. Проверьте установку Microsoft Edge WebView2 Runtime.")
		return
	}
	h.window = win.HWND(uintptr(w.Window()))
	captionTheme(h.window, h.sess.Plan.Theme)
	win.MoveWindow(h.window, work.Left+(work.Right-work.Left-width)/2, work.Top+(work.Bottom-work.Top-height)/2, width, height, true)
	w.SetSize(int(min(width, px(790))), int(min(height, px(560))), webview.HintMin)
	h.taskbar = win.RegisterWindowMessage(ptr("TaskbarCreated"))
	h.previous = win.SetWindowLongPtr(h.window, win.GWLP_WNDPROC, windows.NewCallback(h.proc))
	if h.previous == 0 {
		message("Не удалось подключить обработчик окна.")
		return
	}
	h.tray = win.NOTIFYICONDATA{HWnd: h.window, UID: 1, UFlags: win.NIF_ICON | win.NIF_TIP | win.NIF_MESSAGE, UCallbackMessage: trayMessage,
		HIcon: win.LoadIcon(win.GetModuleHandle(nil), win.MAKEINTRESOURCE(2))}
	h.tray.CbSize = uint32(unsafe.Sizeof(h.tray))
	copy(h.tray.SzTip[:], windows.StringToUTF16("Смена · рабочий календарь"))
	h.inTray = win.Shell_NotifyIcon(win.NIM_ADD, &h.tray)
	defer win.Shell_NotifyIcon(win.NIM_DELETE, &h.tray)
	if err = h.pop.init(h.tray.HIcon); err != nil {
		message(err.Error())
		return
	}
	defer h.pop.cleanup()
	h.sess.Monitors = monitorChoices
	h.sess.Test = func(c rota.Config, data []byte) error {
		if len(h.pop.queue) > 0 && h.pop.queue[0].notice.Title == "Проверка уведомлений" {
			h.pop.dismiss()
		}
		path, err := h.store.Audio(c, data, true)
		if err != nil {
			return err
		}
		return h.pop.add(alert{rota.Notice{Title: "Проверка уведомлений", Detail: "Так выглядит напоминание о смене."}, c, path})
	}
	passed := false
	if err = w.Bind("smenaCall", func(method, body string) string {
		if method == "smoke" && smoke {
			c := h.sess.Plan.Config
			c.Sound = "mute"
			c.Transparency = 35
			passed = body == "ok" && h.sess.Test(c, nil) == nil && win.IsWindowVisible(h.pop.hwnd) && h.pop.checkOpacity(c.Transparency)
			w.Dispatch(func() { win.DestroyWindow(h.window) })
			return "ok"
		}
		result := h.sess.Handle(method, body)
		if method == "theme" {
			captionTheme(h.window, h.sess.Plan.Theme)
			for i := range h.pop.queue {
				h.pop.queue[i].cfg.Theme = h.sess.Plan.Theme
			}
			win.InvalidateRect(h.pop.hwnd, nil, false)
		}
		if method == "save" {
			win.PostMessage(h.window, win.WM_TIMER, checkTimer, 0)
		}
		return result
	}); err != nil {
		message(err.Error())
		return
	}
	bootstrap := "window.startApp()"
	if h.sess.Plan.Theme == "dark" {
		bootstrap = "document.documentElement.dataset.theme='dark';" + bootstrap
	}
	if smoke {
		bootstrap += `.then(()=>window.smenaCall("smoke",document.querySelectorAll(".cell").length>=28 && document.querySelector(".today") && document.querySelector("#countdown") && document.documentElement.scrollHeight<=innerHeight+1 ? "ok" : "failed"))`
	}
	w.SetHtml(page.HTML(bootstrap))
	if win.SetTimer(h.window, checkTimer, 3000, 0) == 0 {
		message("Не удалось запустить проверку напоминаний.")
		return
	}
	h.check()
	w.Run()
	if smoke && !passed {
		message("Windows smoke test failed")
	}
}

func (h *host) check() {
	due := h.sess.Plan.Due(time.Now(), h.sess.Seen)
	if len(due) == 0 {
		return
	}
	c := h.sess.Plan.Config
	for _, n := range due {
		_ = h.pop.add(alert{n, c, h.store.SoundPath(c, false)})
	}
	if err := h.store.SaveHistory(h.sess.Seen); err != nil {
		message("Не удалось сохранить историю уведомлений. При следующем запуске возможны повторы.\n" + err.Error())
	}
}

func (h *host) show() {
	if win.IsIconic(h.window) {
		win.ShowWindow(h.window, win.SW_RESTORE)
	} else {
		win.ShowWindow(h.window, win.SW_SHOW)
	}
	win.SetForegroundWindow(h.window)
}
func (h *host) menu() {
	menu := win.CreatePopupMenu()
	if menu == 0 {
		h.show()
		return
	}
	defer win.DestroyMenu(menu)
	for i, label := range []string{"Открыть календарь", "Выход"} {
		appendMenu.Call(uintptr(menu), 0, uintptr(i+1), uintptr(unsafe.Pointer(ptr(label))))
	}
	var pt win.POINT
	win.GetCursorPos(&pt)
	win.SetForegroundWindow(h.window)
	id := win.TrackPopupMenu(menu, win.TPM_RETURNCMD|win.TPM_RIGHTBUTTON, pt.X, pt.Y, 0, h.window, nil)
	win.PostMessage(h.window, 0, 0, 0)
	switch id {
	case 1:
		h.show()
	case 2:
		win.DestroyWindow(h.window)
	}
}

// Timers and WebView callbacks run on the same thread. No JS timers or
// network services are needed to deliver notifications while hidden.
func (h *host) proc(hwnd win.HWND, msg uint32, wp, lp uintptr) uintptr {
	switch msg {
	case win.WM_DISPLAYCHANGE:
		if len(h.pop.queue) > 0 {
			_ = h.pop.present(false)
		}
	case win.WM_TIMER:
		if wp == checkTimer {
			h.check()
			return 0
		}
	case win.WM_CLOSE:
		if h.inTray {
			win.ShowWindow(hwnd, win.SW_HIDE)
			return 0
		}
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
		h.inTray = win.Shell_NotifyIcon(win.NIM_ADD, &h.tray)
		if !h.inTray {
			h.show()
		}
		return 0
	}
	return win.CallWindowProc(h.previous, hwnd, msg, wp, lp)
}
