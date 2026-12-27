//go:build js && wasm

package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"syscall/js"
	"time"

	"smena/internal/app"
	"smena/internal/rota"
)

func main() {
	g := js.Global()
	cfg := rota.Default(time.Now())
	history := rota.History{}
	var stored rota.Config
	if json.Unmarshal([]byte(g.Call("previewRead", "config").String()), &stored) == nil && stored.Validate() == nil {
		cfg = stored
	}
	if json.Unmarshal([]byte(g.Call("previewRead", "seen").String()), &history) != nil || history == nil {
		history = rota.History{}
	}
	plan, _ := rota.New(cfg)
	sess := app.Session{Plan: plan, Seen: history}
	sess.Save = func(c rota.Config, files app.AudioFiles) error {
		b, _ := json.Marshal(c)
		if !g.Call("previewWrite", string(b), base64.StdEncoding.EncodeToString(files.Audio), base64.StdEncoding.EncodeToString(files.AlarmAudio)).Bool() {
			return fmt.Errorf("Недостаточно места в браузере для настроек или звука.")
		}
		return nil
	}
	show := func(n rota.Notice, c rota.Config, audio []byte) {
		b, _ := json.Marshal(c)
		g.Call("previewNotice", n.Title, n.Detail, string(b), base64.StdEncoding.EncodeToString(audio), n.Alarm)
	}
	sess.Test = func(c rota.Config, alarm bool, audio []byte) error {
		if alarm {
			show(rota.Notice{Alarm: true, Title: "Проверка будильника", Detail: "Так выглядит напоминание о задаче."}, c, audio)
			return nil
		}
		show(rota.Notice{Title: "Проверка уведомлений", Detail: "Так выглядит напоминание о смене."}, c, audio)
		return nil
	}
	g.Set("smenaCall", js.FuncOf(func(_ js.Value, args []js.Value) any { return sess.Handle(args[0].String(), args[1].String()) }))
	g.Call("startApp")
	for {
		due := sess.Plan.Due(time.Now(), history)
		if len(due) > 0 {
			b, _ := json.Marshal(history)
			g.Call("previewSeen", string(b))
			for _, n := range due {
				show(n, sess.Plan.Config, nil)
			}
		}
		time.Sleep(3 * time.Second)
	}
}
