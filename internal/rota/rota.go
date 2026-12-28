// Package rota works with calendar dates in the user's local time zone.
// A shift belongs to the date on which it starts, even if it ends tomorrow.
package rota

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const Date = "2006-01-02"
const Month = "2006-01"

type Alarm struct {
	Time   string `json:"time"`
	Offset int    `json:"offset"` // -1, 0, +1 relative to the shift's start date
}

type Shift struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Color  string  `json:"color"`
	Start  string  `json:"start"`
	End    string  `json:"end"`
	Open   int     `json:"open"` // lead in minutes, -1 disables
	Close  int     `json:"close"`
	Alarms []Alarm `json:"alarms"`
}

type Leave struct {
	Name string `json:"name"` // empty means the owner's vacation
	From string `json:"from"`
	To   string `json:"to"`
}

// Empty colors follow the theme. The embedded fields retain 0.6's flat JSON
// layout, including any previously selected border for the current day.
type Appearance struct {
	AccentColor   string `json:"accentColor"`
	RestColor     string `json:"restColor"`
	VacationColor string `json:"vacationColor"`
	TodayColor    string `json:"todayColor"`
}

type Config struct {
	Appearance
	Interval     IntervalReminder  `json:"interval"`
	AutoStart    bool              `json:"autoStart"`
	Volume       int               `json:"volume"`
	AlarmSound   string            `json:"alarmSound"`
	AlarmFile    string            `json:"alarmFile"`
	AlarmVolume  int               `json:"alarmVolume"`
	Personal     []PersonalAlarm   `json:"personal"`
	Completed    map[string]bool   `json:"completed"`
	Monitor      string            `json:"monitor"`
	Transparency int               `json:"transparency"`
	Theme        string            `json:"theme"`
	Duties       []Duty            `json:"duties"`
	DutyMode     string            `json:"dutyMode"`
	DutyStart    string            `json:"dutyStart"`
	DutyMap      map[string]string `json:"dutyMap"`
	Anchor       string            `json:"anchor"`
	Shifts       []Shift           `json:"shifts"`
	Cycle        []string          `json:"cycle"` // "" means rest
	Leaves       []Leave           `json:"leaves"`
	Enabled      bool              `json:"enabled"`
	Position     string            `json:"position"`
	Sound        string            `json:"sound"`
	File         string            `json:"file"`
	Timeout      int               `json:"timeout"`
}

func Default(now time.Time) Config {
	return Config{
		Interval: DefaultInterval(),
		Personal: []PersonalAlarm{}, Completed: map[string]bool{}, Anchor: now.Format(Date), Theme: "light", Duties: []Duty{}, DutyMode: "rotate", DutyMap: map[string]string{},
		Shifts: []Shift{
			{"day", "Дневная", "amber", "08:00", "20:00", 5, 5, []Alarm{}},
			{"night", "Ночная", "indigo", "20:00", "08:00", 5, 5, []Alarm{}},
		},
		Cycle: []string{"day", "night", "", ""}, Leaves: []Leave{},
		Position: "br", Sound: "beep", Volume: 80, AlarmSound: "beep", AlarmVolume: 80, Timeout: 30,
	}
}

func Minutes(hhmm string) int {
	t, err := time.Parse("15:04", hhmm)
	if err != nil || len(hhmm) != 5 {
		return -1
	}
	return t.Hour()*60 + t.Minute()
}
func (s Shift) Duration() int {
	n := Minutes(s.End) - Minutes(s.Start)
	if n <= 0 {
		n += 1440
	}
	return n
}
func validDate(d string) bool {
	_, err := time.Parse(Date, d)
	return err == nil && d >= "1900-01-01" && d <= "2199-12-31"
}
func oneOf(s string, allowed ...string) bool {
	for _, v := range allowed {
		if v == s {
			return true
		}
	}
	return false
}

var hexColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")
var idPattern = regexp.MustCompile("^[a-zA-Z0-9_-]{1,32}$")

func validText(s string, limit int) bool {
	return utf8.RuneCountInString(s) <= limit && strings.TrimSpace(s) != "" && !strings.ContainsAny(s, "\x00\r\n")
}
func (c Config) Validate() error {
	for _, color := range []string{c.AccentColor, c.RestColor, c.VacationColor, c.TodayColor} {
		if color != "" && !hexColor.MatchString(color) {
			return errors.New("Укажите цвет в формате #RRGGBB.")
		}
	}
	if !validDate(c.Anchor) {
		return errors.New("Выберите дату начала цикла с 1900 по 2199 год.")
	}
	if len(c.Shifts) < 1 || len(c.Shifts) > 24 {
		return errors.New("Нужно от 1 до 24 видов смен.")
	}
	if len(c.Cycle) < 1 || len(c.Cycle) > 366 {
		return errors.New("Длина цикла — от 1 до 366 дней.")
	}
	shifts := map[string]Shift{}
	for _, s := range c.Shifts {
		if !idPattern.MatchString(s.ID) || shifts[s.ID].ID != "" || !validText(s.Name, 40) {
			return errors.New("У каждой смены должно быть своё название длиной до 40 символов.")
		}
		if !hexColor.MatchString(s.Color) && !oneOf(s.Color, "amber", "indigo", "blue", "rose", "teal", "purple") {
			return errors.New("Выберите цвет смены.")
		}
		if Minutes(s.Start) < 0 || Minutes(s.End) < 0 {
			return fmt.Errorf("Укажите начало и конец смены «%s».", s.Name)
		}
		if s.Open < -1 || s.Open > 1440 || s.Close < -1 || s.Close >= s.Duration() {
			return fmt.Errorf("«%s». До начала можно выбрать до 1440 минут. Напоминание о закрытии должно приходить после начала смены.", s.Name)
		}
		if len(s.Alarms) > 12 {
			return errors.New("Можно задать до 12 будильников на вид смены.")
		}
		seen := map[Alarm]bool{}
		for _, a := range s.Alarms {
			if a.Offset < -1 || a.Offset > 1 || Minutes(a.Time) < 0 || seen[a] {
				return fmt.Errorf("Проверьте время и повторы будильников для смены «%s».", s.Name)
			}
			seen[a] = true
		}
		shifts[s.ID] = s
	}
	work := false
	for i, id := range c.Cycle {
		if id == "" {
			continue
		}
		s, ok := shifts[id]
		if !ok {
			return errors.New("Цикл содержит неизвестную смену.")
		}
		work = true
		next := shifts[c.Cycle[(i+1)%len(c.Cycle)]]
		if next.ID != "" && Minutes(s.Start)+s.Duration() > 1440+Minutes(next.Start) {
			return fmt.Errorf("Дни %d и %d пересекаются. Смена «%s» ещё идёт, когда начинается «%s».", i+1, (i+1)%len(c.Cycle)+1, s.Name, next.Name)
		}
	}
	if !work {
		return errors.New("Добавьте в цикл хотя бы одну рабочую смену.")
	}
	if len(c.Leaves) > 1000 {
		return errors.New("Слишком много периодов отпуска.")
	}
	for _, v := range c.Leaves {
		if !validDate(v.From) || !validDate(v.To) || v.From > v.To || (v.Name != "" && !validText(v.Name, 60)) {
			return errors.New("Проверьте имя и даты отпуска. Конец не может быть раньше начала.")
		}
	}
	if !oneOf(c.Position, "tl", "tr", "bl", "br", "center") || c.Timeout < 0 || c.Timeout > 600 {
		return errors.New("Проверьте параметры уведомлений.")
	}
	if err := c.Interval.validate(); err != nil {
		return err
	}
	if err := c.validateSounds(); err != nil {
		return err
	}
	if err := c.validateReminders(shifts); err != nil {
		return err
	}
	return c.validateDuties(shifts)
}
func fileExt(s string) string {
	if i := strings.LastIndexByte(s, '.'); i >= 0 {
		return s[i:]
	}
	return ""
}

// Civil dates are converted to UTC midnights only for counting calendar days.
// Subtracting local midnights directly would shift the cycle at DST changes.
func ordinal(t time.Time) int {
	y, m, d := t.Date()
	return int(time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix() / 86400)
}

type Plan struct {
	Config
	anchor   int
	rotation rotation
	shifts   map[string]Shift
}

func New(c Config) (*Plan, error) {
	if c.Interval == (IntervalReminder{}) {
		c.Interval = DefaultInterval()
	}
	// Older profiles only had one sound, with no volume setting.
	if c.AlarmSound == "" {
		c.Volume = 100
		c.AlarmSound, c.AlarmFile, c.AlarmVolume = c.Sound, c.File, 100
	}
	if err := c.Validate(); err != nil {
		return nil, err
	}
	// Normalize older profiles without resetting the schedule or alarms.
	if c.Theme == "" {
		c.Theme = "light"
	}
	if c.DutyMode == "" {
		c.DutyMode = "rotate"
	}
	if c.Duties == nil {
		c.Duties = []Duty{}
	}
	if c.DutyMap == nil {
		c.DutyMap = map[string]string{}
	}
	for i, d := range c.Duties {
		if d.Tasks == nil {
			c.Duties[i].Tasks = []Task{}
		}
	}
	if c.Personal == nil {
		c.Personal = []PersonalAlarm{}
	}
	if c.Completed == nil {
		c.Completed = map[string]bool{}
	}
	if c.Leaves == nil {
		c.Leaves = []Leave{}
	}
	for i, s := range c.Shifts {
		if s.Alarms == nil {
			c.Shifts[i].Alarms = []Alarm{}
		}
	}
	t, _ := time.Parse(Date, c.Anchor)
	p := &Plan{Config: c, anchor: ordinal(t), shifts: map[string]Shift{}}
	for _, s := range c.Shifts {
		p.shifts[s.ID] = s
	}
	p.prepareRotation()
	return p, nil
}

type Day struct {
	Checks   []Check              `json:"checks"`
	Personal []PersonalOccurrence `json:"personal"`
	Duty     string               `json:"duty"`
	Tasks    []Occurrence         `json:"tasks"`
	Date     string               `json:"date"`
	ID       string               `json:"id"`
	Vacation bool                 `json:"vacation"`
	Absent   []string             `json:"absent"`
}

func (p *Plan) Day(t time.Time) Day {
	n := len(p.Cycle)
	i := ((ordinal(t)-p.anchor)%n + n) % n
	day := Day{Checks: []Check{}, Personal: []PersonalOccurrence{}, Tasks: []Occurrence{}, Date: t.Format(Date), ID: p.Cycle[i], Absent: []string{}}
	for _, v := range p.Leaves {
		if day.Date < v.From || day.Date > v.To {
			continue
		}
		if v.Name == "" {
			day.Vacation = true
			day.ID = ""
			continue
		}
		if !oneOf(v.Name, day.Absent...) {
			day.Absent = append(day.Absent, v.Name)
		}
	}
	p.assignDuty(&day, ordinal(t))
	p.prepareDay(&day)
	return day
}
func at(t time.Time, hhmm string) time.Time {
	m := Minutes(hhmm)
	return time.Date(t.Year(), t.Month(), t.Day(), m/60, m%60, 0, 0, t.Location())
}
func (s Shift) Interval(t time.Time) (time.Time, time.Time) {
	a := at(t, s.Start)
	if s.End <= s.Start {
		t = t.AddDate(0, 0, 1)
	}
	return a, at(t, s.End)
}

type View struct {
	NextStart int64  `json:"nextStart"`
	ActiveEnd int64  `json:"activeEnd"`
	Today     string `json:"today"`
	Days      []Day  `json:"days"`
	Upcoming  []Day  `json:"upcoming"`
	Active    bool   `json:"active"`
}

func (p *Plan) View(month string, now time.Time) (View, error) {
	first, err := time.ParseInLocation(Month, month, now.Location())
	if err != nil || first.Year() < 1900 || first.Year() > 2199 {
		return View{}, errors.New("Выберите месяц с 1900 по 2199 год.")
	}
	v := View{Today: now.Format(Date), Upcoming: []Day{}}
	start := first.AddDate(0, 0, -((int(first.Weekday()) + 6) % 7))
	end := first.AddDate(0, 1, 0)
	for t := start; t.Before(end) || len(v.Days)%7 != 0; t = t.AddDate(0, 0, 1) {
		v.Days = append(v.Days, p.Day(t))
	}
	// A validated cycle contains at least one shift and every leave has an end.
	// Jump over whole leave blocks, even when they span several years.
	for i := -1; len(v.Upcoming) < 3; i++ {
		t := now.AddDate(0, 0, i)
		d := p.Day(t)
		if d.Vacation {
			for _, l := range p.Leaves {
				if l.Name == "" && l.From <= d.Date && l.To >= d.Date {
					last, _ := time.Parse(Date, l.To)
					i = max(i, ordinal(last)-ordinal(now))
				}
			}
		}
		if d.ID == "" {
			continue
		}
		a, b := p.shifts[d.ID].Interval(t)
		if !now.Before(b) {
			continue
		}
		if !now.Before(a) {
			v.Active = true
			v.ActiveEnd = b.UnixMilli()
		} else if v.NextStart == 0 {
			v.NextStart = a.UnixMilli()
		}
		v.Upcoming = append(v.Upcoming, d)
	}
	return v, nil
}
