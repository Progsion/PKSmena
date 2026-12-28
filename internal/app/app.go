// Package app connects the Windows host and the browser preview to the same calendar.
package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"smena/internal/rota"
)

type Monitor struct {
	ID      string `json:"id"`
	Label   string `json:"label"`
	Primary bool   `json:"primary"`
}
type AudioFiles struct {
	Audio      []byte `json:"audio"`
	AlarmAudio []byte `json:"alarmAudio"`
}

func (a AudioFiles) For(alarm bool) []byte {
	if alarm {
		return a.AlarmAudio
	}
	return a.Audio
}

type Session struct {
	// Startup is written only on an explicit settings change. Undo on failed profile saves.
	Startup  func(enabled bool) (undo func() error, err error)
	Monitors func() []Monitor
	Plan     *rota.Plan
	Seen     rota.History
	Save     func(c rota.Config, files AudioFiles) error
	Test     func(c rota.Config, n rota.Notice, audio []byte) error
}
type update struct {
	Config rota.Config `json:"config"`
	AudioFiles
	Alarm           bool `json:"alarm"`
	PreviewInterval bool `json:"previewInterval"`
}

func (s *Session) Call(method, body string) (any, error) {
	switch method {
	case "load":
		return s.Plan.Config, nil
	case "monitors":
		if s.Monitors != nil {
			return s.Monitors(), nil
		}
		return []Monitor{}, nil
	case "complete":
		var cmd struct {
			Key  string `json:"key"`
			Done bool   `json:"done"`
		}
		if err := json.Unmarshal([]byte(body), &cmd); err != nil {
			return nil, err
		}
		c, err := s.Plan.Completion(cmd.Key, cmd.Done)
		if err != nil {
			return nil, err
		}
		if err := s.Save(c, AudioFiles{}); err != nil {
			return nil, err
		}
		s.Plan.Completed = c.Completed
		return c.Completed, nil
	case "appearance":
		// Save just the colors, leaving the current tab's unsaved edits in the UI.
		c := s.Plan.Config
		if len(body) > 512 || json.Unmarshal([]byte(body), &c.Appearance) != nil {
			return nil, errors.New("Не удалось прочитать настройки оформления.")
		}
		if err := c.Validate(); err != nil {
			return nil, err
		}
		if err := s.Save(c, AudioFiles{}); err != nil {
			return nil, err
		}
		s.Plan.Appearance = c.Appearance
		return c.Appearance, nil
	case "theme":
		// Only persist the theme. An unsaved editor draft stays in the UI.
		c := s.Plan.Config
		c.Theme = body
		if body != "light" && body != "dark" {
			return nil, errors.New("Неизвестная тема.")
		}
		if err := s.Save(c, AudioFiles{}); err != nil {
			return nil, err
		}
		s.Plan.Theme = body
		return body, nil
	case "month":
		return s.Plan.View(body, time.Now())
	case "save", "test":
		var u update
		if len(body) > 36<<20 || json.Unmarshal([]byte(body), &u) != nil {
			return nil, errors.New("Не удалось прочитать настройки. Проверьте размер звукового файла.")
		}
		u.Config.Interval.Apply(s.Plan.Interval, time.Now())
		// One preview should work even if the other picker is empty.
		if method == "test" {
			if u.Alarm {
				u.Config.Sound = "mute"
			} else {
				u.Config.AlarmSound = "mute"
			}
		}
		plan, err := rota.New(u.Config)
		if err != nil {
			return nil, err
		}
		if len(u.Audio) > 12<<20 || len(u.AlarmAudio) > 12<<20 {
			return nil, errors.New("Размер звукового файла не может превышать 12 МБ.")
		}
		if method == "test" {
			n := rota.Notice{Title: "Проверка уведомлений", Detail: "Так выглядит напоминание о смене."}
			if u.PreviewInterval {
				n = plan.Interval.Notice()
			} else if u.Alarm {
				n = rota.Notice{Title: "Проверка будильника", Detail: "Так выглядит напоминание о задаче.", Alarm: true}
			}
			return nil, s.Test(plan.Config, n, u.For(n.Alarm))
		}
		var undo func() error
		if s.Startup != nil && plan.AutoStart != s.Plan.AutoStart {
			undo, err = s.Startup(plan.AutoStart)
			if err != nil {
				return nil, fmt.Errorf("Не удалось изменить автозапуск. %w", err)
			}
		}
		if err := s.Save(plan.Config, u.AudioFiles); err != nil {
			if undo != nil {
				if rollbackErr := undo(); rollbackErr != nil {
					return nil, fmt.Errorf("Не удалось сохранить профиль и вернуть прежние настройки автозапуска. %w", rollbackErr)
				}
			}
			return nil, fmt.Errorf("Не удалось сохранить изменения. %w", err)
		}
		s.Plan = plan
		return plan.Config, nil
	default:
		return nil, errors.New("Неизвестная команда.")
	}
}
func (s *Session) Handle(method, body string) string {
	v, err := s.Call(method, body)
	result := map[string]any{"value": v}
	if err != nil {
		result = map[string]any{"error": err.Error()}
	}
	b, _ := json.Marshal(result)
	return string(b)
}

// SetIntervalEnabled is also available before the calendar WebView exists.
// Leave unrelated settings and any unsaved form edits alone.
func (s *Session) SetIntervalEnabled(enabled bool, now time.Time) error {
	c := s.Plan.Config
	c.Interval.Enabled = enabled
	c.Interval.Apply(s.Plan.Interval, now)
	if err := s.Save(c, AudioFiles{}); err != nil {
		return err
	}
	s.Plan.Interval = c.Interval
	return nil
}
