package rota

import (
	"fmt"
	"time"
)

// History is private to the local profile, including across app restarts.
type History map[string]int64
type Notice struct {
	Title  string `json:"title"`
	Detail string `json:"detail"`
}

func (p *Plan) Due(now time.Time, seen History) []Notice {
	var result []Notice
	if !p.Enabled || p.Day(now).Vacation {
		return nil
	}
	for key, ts := range seen {
		if now.Unix()-ts > 7*86400 {
			delete(seen, key)
		}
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
		send := func(key, title, body string) {
			if _, ok := seen[prefix+key]; ok {
				return
			}
			seen[prefix+key] = now.Unix()
			result = append(result, Notice{title, body})
		}
		closing := s.Close >= 0 && !now.Before(end.Add(-time.Duration(s.Close)*time.Minute))
		if s.Open >= 0 && !now.Before(start.Add(-time.Duration(s.Open)*time.Minute)) && now.Before(end) && !closing {
			title := "Откройте смену"
			if now.After(start.Add(59 * time.Second)) {
				title = "Проверьте открытие смены"
			}
			send("open", title, detail)
		}
		// An exact end-time reminder must survive a timer tick just after the boundary.
		if closing && now.Before(end.Add(time.Minute)) {
			title := "Закройте смену"
			if !now.Before(end) && s.Close > 0 {
				title = "Проверьте закрытие смены"
			}
			send("close", title, detail)
		}
		for _, o := range d.Tasks {
			if !o.Enabled {
				continue
			}
			day := date
			if o.NextDay {
				day = day.AddDate(0, 0, 1)
			}
			target := at(day, o.Time)
			if elapsed := now.Sub(target); elapsed >= 0 && elapsed < time.Minute {
				send("duty/"+d.Duty+"/"+o.ID+"/"+o.Time, o.Time+" · "+p.rotation.duties[d.Duty].Name, o.Text)
			}
		}
		for _, a := range s.Alarms {
			target := at(date.AddDate(0, 0, a.Offset), a.Time)
			if elapsed := now.Sub(target); elapsed >= 0 && elapsed < time.Minute {
				send(fmt.Sprintf("alarm/%d/%s", a.Offset, a.Time), "Будильник · "+a.Time, date.Format("02.01")+"  ·  "+detail)
			}
		}
	}
	return result
}
