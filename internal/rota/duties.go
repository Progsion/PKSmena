package rota

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

// Duties belong to worked shifts. Their order is independent of the roster.
type Duty struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Tasks []Task `json:"tasks"`
}
type Task struct {
	ID      string `json:"id"`
	Text    string `json:"text"`
	Time    string `json:"time"`
	Enabled bool   `json:"enabled"`
}
type Occurrence struct {
	Task
	NextDay bool `json:"nextDay"`
}

func (c Config) validateDuties(shifts map[string]Shift) error {
	if !oneOf(c.Theme, "", "light", "dark") {
		return errors.New("Неизвестная тема.")
	}
	if !oneOf(c.DutyMode, "", "rotate", "shift") {
		return errors.New("Выберите способ назначения дежурств.")
	}
	if c.DutyStart != "" && !validDate(c.DutyStart) {
		return errors.New("Проверьте дату начала дежурств.")
	}
	if len(c.Duties) > 100 {
		return errors.New("Можно создать до 100 дежурств.")
	}
	duties := map[string]bool{}
	names := map[string]bool{}
	for _, d := range c.Duties {
		name := strings.ToLower(strings.TrimSpace(d.Name))
		if !idPattern.MatchString(d.ID) || duties[d.ID] || !validText(d.Name, 40) || names[name] {
			return errors.New("Задайте каждому дежурству уникальное название длиной до 40 символов.")
		}
		duties[d.ID] = true
		names[name] = true
		if len(d.Tasks) > 64 {
			return fmt.Errorf("Для дежурства «%s» можно добавить до 64 задач.", d.Name)
		}
		ids := map[string]bool{}
		for _, task := range d.Tasks {
			if !idPattern.MatchString(task.ID) || ids[task.ID] || !validText(task.Text, 120) || Minutes(task.Time) < 0 {
				return fmt.Errorf("Проверьте текст и время задач для дежурства «%s».", d.Name)
			}
			ids[task.ID] = true
		}
	}
	for id, duty := range c.DutyMap {
		if _, ok := shifts[id]; !ok || !duties[duty] {
			return errors.New("Проверьте соответствие смен и дежурств.")
		}
	}
	return nil
}

// Calendar day ordinals in [start,end). Merging intervals prevents counting
// the same absence twice when personal vacations overlap.
type span struct{ start, end int }
type rotation struct {
	prefix []int
	away   []span
	start  int
	duties map[string]Duty
}

func (p *Plan) prepareRotation() {
	r := &p.rotation
	r.duties = map[string]Duty{}
	for _, d := range p.Duties {
		r.duties[d.ID] = d
	}
	if len(r.duties) == 0 || p.DutyMode == "shift" {
		return
	}
	r.prefix = make([]int, len(p.Cycle)+1)
	for i, id := range p.Cycle {
		r.prefix[i+1] = r.prefix[i]
		if id != "" {
			r.prefix[i+1]++
		}
	}
	var periods []span
	for _, l := range p.Leaves {
		if l.Name != "" {
			continue
		}
		a, _ := time.Parse(Date, l.From)
		b, _ := time.Parse(Date, l.To)
		periods = append(periods, span{ordinal(a), ordinal(b) + 1})
	}
	sort.Slice(periods, func(i, j int) bool { return periods[i].start < periods[j].start })
	for _, s := range periods {
		n := len(r.away)
		if n > 0 && s.start <= r.away[n-1].end {
			r.away[n-1].end = max(r.away[n-1].end, s.end)
		} else {
			r.away = append(r.away, s)
		}
	}
	origin := p.anchor
	if p.DutyStart != "" {
		t, _ := time.Parse(Date, p.DutyStart)
		origin = ordinal(t)
	}
	r.start = p.workedBefore(origin)
}

// Signed count relative to the roster anchor, including dates before it.
func (p *Plan) scheduledBefore(day int) int {
	n := len(p.Cycle)
	delta := day - p.anchor
	mod := ((delta % n) + n) % n
	return ((delta-mod)/n)*p.rotation.prefix[n] + p.rotation.prefix[mod]
}
func (p *Plan) workedBefore(day int) int {
	count := p.scheduledBefore(day)
	for _, s := range p.rotation.away {
		if s.start >= day {
			break
		}
		count -= p.scheduledBefore(min(s.end, day)) - p.scheduledBefore(s.start)
	}
	return count
}
func (p *Plan) assignDuty(day *Day, date int) {
	n := len(p.Duties)
	if day.ID == "" || n == 0 {
		return
	}
	var d Duty
	if p.DutyMode == "shift" {
		d = p.rotation.duties[p.DutyMap[day.ID]]
	} else {
		i := p.workedBefore(date) - p.rotation.start
		d = p.Duties[((i%n)+n)%n]
	}
	day.Duty = d.ID
	s := p.shifts[day.ID]
	for _, task := range d.Tasks {
		// Resolve the clock time to the actual working interval. For a night
		// shift, hours after midnight belong to the following calendar date.
		next := task.Time < s.Start
		if next && s.End > s.Start {
			continue
		}
		if (next || s.End > s.Start) && task.Time > s.End {
			continue
		}
		day.Tasks = append(day.Tasks, Occurrence{Task: task, NextDay: next})
	}
	sort.SliceStable(day.Tasks, func(i, j int) bool {
		a, b := day.Tasks[i], day.Tasks[j]
		if a.NextDay != b.NextDay {
			return !a.NextDay
		}
		return a.Time < b.Time
	})
}
