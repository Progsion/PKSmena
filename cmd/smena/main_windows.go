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
	store              app.Store
	sess               *app.Session
	window             win.HWND
	previous           uintptr
	taskbar            uint32
	tray               win.NOTIFYICONDATA
	inTray             bool
	wantOpen, quitting bool
	trayRetries        int
	pop                popup
	panel              trayPanel
	publishInterval    func()
}

func main() {
	runtime.LockOSThread()
	trayStart := len(os.Args) == 2 && os.Args[1] == "--tray"
	key := `Local\SmenaCalendar.62D2A516.1`
	if smoke {
		key += fmt.Sprint(os.Getpid())
	}
	mutex, err := windows.CreateMutex(nil, false, ptr(key))
	if mutex != 0 {
		defer windows.CloseHandle(mutex)
	}
	if err == windows.ERROR_ALREADY_EXISTS {
		if trayStart {
			return
		}
		h := win.FindWindow(ptr(trayClass), ptr(title))
		if h == 0 {
			h = win.FindWindow(ptr("webview"), ptr(title))
		}
		if h != 0 {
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
	if !smoke {
		h.setupStartup()
	}
	defer h.stopBackground()
	if err = h.startBackground(); err != nil {
		message(err.Error())
		return
	}
	if smoke {
		if win.IsWindowVisible(h.tray.HWnd) || h.window != 0 {
			message("Visible calendar at sign-in")
		}
		if !h.verifyTrayPanel() {
			message("Tray panel failed before WebView initialization")
		}
		if !h.verifyBackgroundAlarm() {
			message("Background alarm failed before WebView initialization")
		}
		if win.PostMessage(h.tray.HWnd, wakeMessage, 0, 0) == 0 {
			message("Cannot open from tray")
		}
	}
	if (trayStart || smoke) && !h.waitForOpen() {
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

	h.previous = win.SetWindowLongPtr(h.window, win.GWLP_WNDPROC, windows.NewCallback(h.proc))
	if h.previous == 0 {
		message("Не удалось подключить обработчик окна.")
		return
	}
	h.sess.Monitors = monitorChoices
	h.sess.Test = func(c rota.Config, n rota.Notice, data []byte) error {
		if len(h.pop.queue) > 0 && h.pop.queue[0].preview {
			h.pop.dismiss()
		}
		path, err := h.store.Audio(c, n.Alarm, data, true)
		if err != nil {
			return err
		}
		return h.pop.add(alert{notice: n, cfg: c, path: path, preview: true})
	}
	h.publishInterval = func() {
		w.Dispatch(func() {
			if h.quitting {
				return
			}
			r := h.sess.Plan.Interval
			w.Eval(fmt.Sprintf("window.syncInterval?.(%t,%d)", r.Enabled, r.StartedAt))
		})
	}
	passed := false
	if err = w.Bind("smenaCall", func(method, body string) string {
		if method == "smokeToggle" && smoke {
			h.clickTestSwitch()
			return "ok"
		}
		if method == "smoke" && smoke {
			c := h.sess.Plan.Config
			c.Sound = "mute"
			c.Transparency = 35
			passed = body == "ok" && h.sess.Test(c, rota.Notice{Title: "Проверка уведомлений", Detail: "Проверка окна."}, nil) == nil && win.IsWindowVisible(h.pop.hwnd) && h.pop.checkOpacity(c.Transparency) && hasRoundedCorners(h.pop.hwnd)
			w.Dispatch(func() { win.DestroyWindow(h.window) })
			return "ok"
		}
		result := h.sess.Handle(method, body)
		if method == "save" || method == "appearance" || method == "theme" {
			h.panel.refresh()
		}
		if method == "theme" || method == "appearance" {
			captionTheme(h.window, h.sess.Plan.Theme)
			for i := range h.pop.queue {
				h.pop.queue[i].cfg.Theme = h.sess.Plan.Theme
				h.pop.queue[i].cfg.Appearance = h.sess.Plan.Appearance
			}
			win.InvalidateRect(h.pop.hwnd, nil, false)
		}
		if method == "save" {
			if !h.sess.Plan.Interval.Enabled {
				h.pop.cancelInterval()
			}
			win.PostMessage(h.tray.HWnd, win.WM_TIMER, checkTimer, 0)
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
		bootstrap += `.then(async () => {
 const toggle = document.querySelector("#quickInterval");
 let ok = document.querySelectorAll(".cell").length >= 28 && document.querySelector(".today") &&
   document.querySelector("#countdown") && document.documentElement.scrollHeight <= innerHeight+1 &&
   toggle && !toggle.checked;
 for (const enabled of [true,false]){
   await window.smenaCall("smokeToggle","");
   for(let i=0; toggle && toggle.checked!==enabled && i<100; i++){
     await new Promise(resolve=>setTimeout(resolve,30));
   }
   ok = ok && toggle.checked===enabled;
 }
 await window.smenaCall("smoke",ok?"ok":"failed");
})`
	}
	w.SetHtml(page.HTML(bootstrap))
	w.Run()
	if smoke && !passed {
		message("Windows smoke test failed")
	}
}

func (h *host) check() { h.checkAt(time.Now()) }
func (h *host) checkAt(now time.Time) {
	due := h.sess.Plan.Due(now, h.sess.Seen)
	if len(due) == 0 {
		return
	}
	c := h.sess.Plan.Config
	c.Prioritize(due)
	batch := make([]alert, len(due))
	for i, n := range due {
		batch[i] = alert{notice: n, cfg: c, path: h.store.SoundPath(c, n.Alarm, false)}
	}
	_ = h.pop.add(batch...)
	if err := h.store.SaveHistory(h.sess.Seen); err != nil {
		message("Не удалось сохранить историю уведомлений. При следующем запуске возможны повторы.\n" + err.Error())
	}
}

func (h *host) show() {
	h.panel.hide()
	if h.window == 0 {
		h.wantOpen = true
		return
	}
	if win.IsIconic(h.window) {
		win.ShowWindow(h.window, win.SW_RESTORE)
	} else {
		win.ShowWindow(h.window, win.SW_SHOW)
	}
	win.SetForegroundWindow(h.window)
}
func (h *host) proc(hwnd win.HWND, msg uint32, wp, lp uintptr) uintptr {
	if msg == win.WM_CLOSE && h.inTray {
		win.ShowWindow(hwnd, win.SW_HIDE)
		return 0
	}
	return win.CallWindowProc(h.previous, hwnd, msg, wp, lp)
}

// Only used by --smoke-test in its temporary profile.
func (h *host) verifyBackgroundAlarm() bool {
	old := h.sess.Plan
	defer func() { h.sess.Plan = old; h.pop.clear() }()
	now := time.Now()
	c := old.Config
	c.Enabled = true
	c.Sound, c.AlarmSound = "mute", "mute"
	c.Shifts = append([]rota.Shift(nil), c.Shifts...)
	for i := range c.Shifts {
		c.Shifts[i].Open = -1
		c.Shifts[i].Close = -1
	}
	c.Personal = []rota.PersonalAlarm{{ID: "smoke", Text: "Проверка работы в трее", Time: now.Format("15:04"), From: now.Format(rota.Date), Repeat: "once", Enabled: true}}
	p, err := rota.New(c)
	if err != nil {
		return false
	}
	h.sess.Plan = p
	h.checkAt(now)
	h.checkAt(now)
	if len(h.pop.queue) != 1 || !h.pop.queue[0].notice.Alarm || !win.IsWindowVisible(h.pop.hwnd) || win.IsWindowVisible(h.tray.HWnd) || h.window != 0 {
		return false
	}
	// A repeat should work before WebView starts, with other alarms disabled.
	p.Enabled = false
	p.Interval = rota.DefaultInterval()
	p.Interval.Enabled = true
	p.Interval.Apply(rota.IntervalReminder{}, now.Add(-30*time.Minute))
	h.checkAt(now)
	h.checkAt(now)
	h.checkAt(now.Add(30 * time.Minute))
	if len(h.pop.queue) != 2 || h.pop.queue[0].notice != p.Interval.Notice() || !win.IsWindowVisible(h.pop.hwnd) {
		return false
	}
	h.pop.cancelInterval()
	return len(h.pop.queue) == 1 && h.pop.queue[0].notice.Alarm && win.IsWindowVisible(h.pop.hwnd)
}
