package rota

import (
	"errors"
	"fmt"
	"time"
)

// IntervalReminder runs on the host's clock, including when the UI is hidden.
// StartedAt is an absolute Unix timestamp in milliseconds, not a local clock hour.
type IntervalReminder struct {
	Enabled   bool   `json:"enabled"`
	Minutes   int    `json:"minutes"`
	Text      string `json:"text"`
	Scope     string `json:"scope"`
	From      string `json:"from"`
	To        string `json:"to"`
	StartedAt int64  `json:"startedAt"`
}

func DefaultInterval() IntervalReminder {
	return IntervalReminder{
		Minutes: 30, Text: "Пора сделать короткий перерыв.", Scope: "any", From: "09:00", To: "18:00",
	}
}

// Only the host chooses a start time. Editing text, sound, or unrelated settings
// leaves the active schedule intact.
func (r *IntervalReminder) Apply(previous IntervalReminder, now time.Time) {
	switch {
	case !r.Enabled:
		r.StartedAt = 0
	case !previous.Enabled || previous.Minutes != r.Minutes:
		r.StartedAt = now.UnixMilli()
	default:
		r.StartedAt = previous.StartedAt
	}
}

func (r IntervalReminder) validate() error {
	// Profiles predating 0.5 have no interval field.
	if r == (IntervalReminder{}) {
		return nil
	}
	if r.Minutes < 1 || r.Minutes > 1440 {
		return errors.New("Интервал повтора должен быть от 1 до 1440 минут.")
	}
	if !validText(r.Text, 120) {
		return errors.New("Введите текст напоминания до 120 символов.")
	}
	if !oneOf(r.Scope, "any", "shift", "hours") {
		return errors.New("Выберите время работы повтора.")
	}
	if Minutes(r.From) < 0 || Minutes(r.To) < 0 || r.Scope == "hours" && r.From == r.To {
		return errors.New("Укажите разные часы начала и окончания повтора.")
	}
	if r.Enabled && r.StartedAt <= 0 {
		return errors.New("Включите повтор заново.")
	}
	return nil
}

// Windows are half-open. Check yesterday too for shifts spanning midnight.
func (p *Plan) intervalAllowed(t time.Time) bool {
	d := p.Day(t)
	if d.Vacation {
		return false
	}
	switch r := p.Interval; r.Scope {
	case "hours":
		hm := t.Format("15:04")
		if r.From < r.To {
			return hm >= r.From && hm < r.To
		}
		return hm >= r.From || hm < r.To
	case "shift":
		for _, date := range []time.Time{t, t.AddDate(0, 0, -1)} {
			if date != t {
				d = p.Day(date)
			}
			if s, ok := p.shifts[d.ID]; ok {
				start, end := s.Interval(date)
				if !t.Before(start) && t.Before(end) {
					return true
				}
			}
		}
		return false
	default:
		return true
	}
}

func (r IntervalReminder) Notice() Notice {
	return Notice{Interval: true, Title: fmt.Sprintf("Напоминание · %d мин", r.Minutes), Detail: r.Text}
}

func (p *Plan) intervalDue(now time.Time, seen History) bool {
	r := p.Interval
	if !r.Enabled {
		return false
	}
	elapsed := now.UnixMilli() - r.StartedAt
	step := int64(r.Minutes) * 60000
	if elapsed < step {
		return false
	}
	// Never replay a backlog after sleep. Only the current tick is eligible,
	// with a short tolerance for the native scheduler's three-second polling.
	lag := elapsed % step
	if lag >= 15000 {
		return false
	}
	due := now.Add(-time.Duration(lag) * time.Millisecond)
	key := fmt.Sprintf("interval/%d", r.StartedAt)
	if seen[key] >= due.Unix() || !p.intervalAllowed(due) || !p.intervalAllowed(now) {
		return false
	}
	seen[key] = now.Unix()
	return true
}
