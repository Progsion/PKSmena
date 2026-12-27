package rota

import (
	"fmt"
	"strings"
	"time"
)

// History is private to the local profile, including across app restarts.
type History map[string]int64
type Notice struct {
	Interval bool   `json:"interval,omitempty"`
	Alarm    bool   `json:"alarm"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
}

func (p *Plan) Due(now time.Time, seen History) []Notice {
	var result []Notice
	today := p.Day(now)
	if (!p.Enabled && !p.Interval.Enabled) || today.Vacation {
		return nil
	}
	for key, ts := range seen {
		if now.Unix()-ts > 7*86400 {
			delete(seen, key)
		}
	}
	// This switch is separate so turning it on does not enable other alarms.
	if p.intervalDue(now, seen) {
		result = append(result, p.Interval.Notice())
	}
	if !p.Enabled {
		return result
	}
	for _, alarm := range today.Personal {
		if alarm.Done {
			continue
		}
		a := p.Personal[alarm.Index]
		key := alarm.Key
		if elapsed := now.Sub(at(now, a.Time)); elapsed < 0 || elapsed >= time.Minute {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = now.Unix()
		result = append(result, Notice{Alarm: true, Title: "Будильник · " + a.Time, Detail: a.Text})
	}
	// Include yesterday's night shift, tomorrow's early notice, and ±1-day alarms.
	for delta := -1; delta <= 1; delta++ {
		date := now.AddDate(0, 0, delta)
		d := p.Day(date)
		if d.ID == "" {
			continue
		}
		s := p.shifts[d.ID]
		start, end := s.Interval(date)
		prefix := d.Date + "/" + s.ID + "/" + s.Start + "/" + s.End + "/"
		detail := s.Name + "  ·  " + s.Start + " – " + s.End
		if s.End <= s.Start {
			detail += " (+1)"
		}
		send := func(alarm bool, key, title, body string) {
			if _, ok := seen[prefix+key]; ok {
				return
			}
			seen[prefix+key] = now.Unix()
			result = append(result, Notice{Alarm: alarm, Title: title, Detail: body})
		}
		closing := s.Close >= 0 && !now.Before(end.Add(-time.Duration(s.Close)*time.Minute))
		if s.Open >= 0 && !now.Before(start.Add(-time.Duration(s.Open)*time.Minute)) && now.Before(end) && !closing {
			title := "Откройте смену"
			if now.After(start.Add(59 * time.Second)) {
				title = "Проверьте открытие смены"
			}
			send(false, "open", title, detail)
		}
		// An exact end-time reminder must survive a timer tick just after the boundary.
		if closing && now.Before(end.Add(time.Minute)) {
			title := "Закройте смену"
			if !now.Before(end) && s.Close > 0 {
				title = "Проверьте закрытие смены"
			}
			send(false, "close", title, detail)
		}
		for _, item := range d.Checks {
			if item.Done || !item.Enabled {
				continue
			}
			target := at(date.AddDate(0, 0, item.Offset), item.Time)
			if elapsed := now.Sub(target); elapsed < 0 || elapsed >= time.Minute {
				continue
			}
			if item.Task {
				// Preserve the history keys used by version 0.2.
				taskID := item.Key[strings.LastIndexByte(item.Key, '/')+1:]
				send(true, "duty/"+d.Duty+"/"+taskID+"/"+item.Time, item.Time+" · "+p.rotation.duties[d.Duty].Name, item.Text)
			} else {
				send(true, fmt.Sprintf("alarm/%d/%s", item.Offset, item.Time), "Будильник · "+item.Time, date.Format("02.01")+"  ·  "+detail)
			}
		}
	}
	return result
}
