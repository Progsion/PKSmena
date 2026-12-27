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
type Session struct {
	Monitors func() []Monitor
	Plan     *rota.Plan
	Seen     rota.History
	Save     func(c rota.Config, audio []byte) error
	Test     func(c rota.Config, audio []byte) error
}
type update struct {
	Config rota.Config `json:"config"`
	Audio  []byte      `json:"audio"`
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
		if err := s.Save(c, nil); err != nil {
			return nil, err
		}
		s.Plan.Completed = c.Completed
		return c.Completed, nil
	case "theme":
		// Only persist the theme. An unsaved editor draft stays in the UI.
		c := s.Plan.Config
		c.Theme = body
		if body != "light" && body != "dark" {
			return nil, errors.New("Неизвестная тема.")
		}
		if err := s.Save(c, nil); err != nil {
			return nil, err
		}
		s.Plan.Theme = body
		return body, nil
	case "month":
		return s.Plan.View(body, time.Now())
	case "save", "test":
		var u update
		if len(body) > 18<<20 || json.Unmarshal([]byte(body), &u) != nil {
			return nil, errors.New("Не удалось прочитать настройки. Проверьте размер звукового файла.")
		}
		plan, err := rota.New(u.Config)
		if err != nil {
			return nil, err
		}
		if len(u.Audio) > 12<<20 {
			return nil, errors.New("Размер звукового файла не может превышать 12 МБ.")
		}
		if method == "test" {
			return nil, s.Test(u.Config, u.Audio)
		}
		if err := s.Save(plan.Config, u.Audio); err != nil {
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
