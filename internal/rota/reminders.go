package rota

import (
	"errors"
	"fmt"
	"maps"
	"sort"
	"strings"
	"time"
)

// PersonalAlarm is independent of working hours. From is the first date
// on which the rule applies, or the only date for a one-time reminder.
type PersonalAlarm struct {
	ID      string `json:"id"`
	From    string `json:"from"`
	Time    string `json:"time"`
	Text    string `json:"text"`
	Repeat  string `json:"repeat"`
	Shift   string `json:"shift"`
	Enabled bool   `json:"enabled"`
}

func (a PersonalAlarm) Matches(d Day) bool {
	if !a.Enabled || d.Vacation || d.Date < a.From {
		return false
	}
	switch a.Repeat {
	case "once":
		return d.Date == a.From
	case "rest":
		return d.ID == ""
	case "daily":
		return true
	case "shift":
		return d.ID != "" && d.ID == a.Shift
	}
	return false
}

func (c Config) validateReminders(shifts map[string]Shift) error {
	if c.Transparency < 0 || c.Transparency > 80 {
		return errors.New("Прозрачность должна быть от 0 до 80 %.")
	}
	if c.Monitor != "" && !validText(c.Monitor, 100) {
		return errors.New("Проверьте выбранный монитор.")
	}
	ids := map[string]bool{}
	for _, a := range c.Personal {
		if !idPattern.MatchString(a.ID) || ids[a.ID] || !validDate(a.From) || Minutes(a.Time) < 0 || !validText(a.Text, 120) || !oneOf(a.Repeat, "once", "rest", "daily", "shift") {
			return errors.New("Проверьте дату, время и текст отдельного будильника.")
		}
		if a.Repeat == "shift" && shifts[a.Shift].ID == "" {
			return fmt.Errorf("Выберите смену для будильника «%s».", a.Text)
		}
		ids[a.ID] = true
	}
	return nil
}

// Check is a single alarm on a single shift. Its key always uses the
// shift's START date, even if the notification itself is after midnight.
type Check struct {
	Key     string `json:"key"`
	Time    string `json:"time"`
	Offset  int    `json:"offset"`
	Text    string `json:"text"`
	Task    bool   `json:"task"`
	Enabled bool   `json:"enabled"`
	Done    bool   `json:"done"`
}

type PersonalOccurrence struct {
	Index int    `json:"index"`
	Key   string `json:"key"`
	Done  bool   `json:"done"`
}

func (p *Plan) prepareDay(d *Day) {
	for i, a := range p.Personal {
		if a.Matches(*d) {
			key := d.Date + "/personal/" + a.ID + "/" + a.Time
			d.Personal = append(d.Personal, PersonalOccurrence{i, key, p.Completed[key]})
		}
	}
	sort.SliceStable(d.Personal, func(i, j int) bool {
		return p.Personal[d.Personal[i].Index].Time < p.Personal[d.Personal[j].Index].Time
	})
	if d.ID == "" {
		return
	}
	prefix := d.Date + "/" + d.ID + "/"
	for _, task := range d.Tasks {
		off := 0
		if task.NextDay {
			off = 1
		}
		key := prefix + "duty/" + d.Duty + "/" + task.ID
		d.Checks = append(d.Checks, Check{key, task.Time, off, task.Text, true, task.Enabled, p.Completed[key]})
	}
	for _, a := range p.shifts[d.ID].Alarms {
		key := prefix + fmt.Sprintf("alarm/%d/%s", a.Offset, a.Time)
		d.Checks = append(d.Checks, Check{key, a.Time, a.Offset, "Будильник смены", false, true, p.Completed[key]})
	}
	sort.SliceStable(d.Checks, func(i, j int) bool {
		a, b := d.Checks[i], d.Checks[j]
		if a.Offset != b.Offset {
			return a.Offset < b.Offset
		}
		return a.Time < b.Time
	})
}

// Completion returns a new config. The caller commits it only after
// persistence succeeds. Never change a recurring task's Enabled flag here.
func (p *Plan) Completion(key string, done bool) (Config, error) {
	date, _, _ := strings.Cut(key, "/")
	t, err := time.Parse(Date, date)
	if err != nil {
		return Config{}, errors.New("Некорректная дата смены.")
	}
	d := p.Day(t)
	exists := false
	for _, c := range d.Checks {
		if c.Key == key {
			exists = true
			break
		}
	}
	for _, item := range d.Personal {
		if item.Key == key {
			exists = true
			break
		}
	}
	if !exists {
		return Config{}, errors.New("Это напоминание больше не назначено на выбранную дату.")
	}
	c := p.Config
	c.Completed = maps.Clone(p.Completed)
	if done {
		c.Completed[key] = true
	} else {
		delete(c.Completed, key)
	}
	return c, nil
}
