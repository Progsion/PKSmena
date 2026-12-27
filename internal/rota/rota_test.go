package rota

import (
	"strings"
	"testing"
	"time"
	_ "time/tzdata"
)

func clock(value string) time.Time {
	t, err := time.Parse("2006-01-02 15:04:05", value)
	if err != nil {
		panic(err)
	}
	return t
}
func fixture() Config {
	c := Default(clock("2026-12-27 00:00:00"))
	c.Enabled = true
	return c
}
func plan(t *testing.T, c Config) *Plan {
	t.Helper()
	p, err := New(c)
	if err != nil {
		t.Fatal(err)
	}
	return p
}
func TestCycleAcrossYear(t *testing.T) {
	p := plan(t, fixture())
	for d, id := range map[string]string{
		"2026-12-23": "day", "2026-12-24": "night", "2026-12-25": "", "2026-12-26": "",
		"2026-12-27": "day", "2026-12-28": "night", "2026-12-29": "", "2026-12-30": "",
		"2026-12-31": "day", "2027-01-01": "night"} {
		if got := p.Day(clock(d + " 23:59:59")).ID; got != id {
			t.Errorf("%s = %s, expected %s", d, got, id)
		}
	}
}
func TestCustomThreeShifts(t *testing.T) {
	c := fixture()
	c.Shifts = append(c.Shifts, Shift{ID: "mix", Name: "Отгрузка", Start: "14:30", End: "21:45", Color: "teal", Open: 10, Close: 0})
	c.Cycle = []string{"day", "mix", "night", "", ""}
	p := plan(t, c)
	for _, day := range []string{"2026-12-28", "2027-01-02", "2027-01-07"} {
		if d := p.Day(clock(day + " 03:00:00")); d.ID != "mix" {
			t.Error(d)
		}
	}
	if n := c.Shifts[2].Duration(); n != 435 {
		t.Error(n)
	}
}
func TestLeavePriorityInclusive(t *testing.T) {
	c := fixture()
	c.Leaves = []Leave{{"", "2026-12-27", "2026-12-30"}, {"Ира", "2026-12-28", "2027-01-01"}, {"Ира", "2026-12-31", "2027-01-01"}, {"Лев", "2026-12-31", "2026-12-31"}}
	p := plan(t, c)
	for _, date := range []string{"27", "28", "29", "30"} {
		d := p.Day(clock("2026-12-" + date + " 14:00:00"))
		if !d.Vacation || d.ID != "" {
			t.Error(d)
		}
	}
	if d := p.Day(clock("2026-12-31 06:00:00")); d.Vacation || d.ID != "day" || len(d.Absent) != 2 {
		t.Error(d)
	}
	if d := p.Day(clock("2027-01-01 06:00:00")); d.ID != "night" || len(d.Absent) != 1 {
		t.Error(d)
	}
}
func TestMonthLayoutAndUpcoming(t *testing.T) {
	p := plan(t, fixture())
	for m, want := range map[string]int{"2026-12": 35, "2021-02": 28, "2026-03": 42, "2024-02": 35} {
		v, err := p.View(m, clock("2026-12-29 04:00:00"))
		if err != nil || len(v.Days) != want || !v.Active || v.Upcoming[0].ID != "night" {
			t.Error(m, v, err)
		}
		if clock(v.Days[0].Date+" 10:00:00").Weekday() != time.Monday {
			t.Errorf("week does not start on Monday")
		}
	}
	v, _ := p.View("2026-12", clock("2026-12-29 08:00:00"))
	if v.Active || v.Upcoming[0].Date != "2026-12-31" {
		t.Error(v)
	}
}
func TestDST(t *testing.T) {
	loc, err := time.LoadLocation("Europe/Amsterdam")
	if err != nil {
		t.Fatal(err)
	}
	c := fixture()
	c.Anchor = "2026-03-28"
	p := plan(t, c)
	for i, id := range c.Cycle {
		x := time.Date(2026, 3, 28+i, 0, 0, 0, 0, loc)
		if p.Day(x).ID != id {
			t.Error(x)
		}
	}
	a, b := c.Shifts[1].Interval(time.Date(2026, 3, 28, 12, 0, 0, 0, loc))
	if b.Hour() != 8 || b.Sub(a) != 11*time.Hour {
		t.Error(a, b)
	}
}
func TestInvalidInput(t *testing.T) {
	tests := []func(*Config){
		func(c *Config) { c.Anchor = "2026-02-29" },
		func(c *Config) { c.Shifts[0].Name = " " },
		func(c *Config) { c.Cycle = []string{""} },
		func(c *Config) { c.Cycle = []string{"missing"} },
		func(c *Config) { c.Shifts[1].ID = "day" },
		func(c *Config) { c.Shifts[0].Start = "25:10" },
		func(c *Config) { c.Shifts[0].End = "8:00" },
		func(c *Config) { c.Shifts[0].Open = 1441 },
		func(c *Config) { c.Shifts[0].Close = 720 },
		func(c *Config) { c.Shifts[0].Alarms = []Alarm{{"11:00", 0}, {"11:00", 0}} },
		func(c *Config) { c.Leaves = []Leave{{"", "2026-12-31", "2026-12-01"}} },
		func(c *Config) { c.Shifts[0].Start = "07:00"; c.Cycle = []string{"day", "night"} },
		func(c *Config) { c.Sound = "file"; c.File = "not-a-sound.txt" },
	}
	for i, f := range tests {
		c := fixture()
		f(&c)
		if c.Validate() == nil {
			t.Errorf("case %d was accepted", i)
		}
	}
}
func expect(t *testing.T, p *Plan, h History, date, title string) {
	t.Helper()
	n := p.Due(clock(date), h)
	if title == "" && len(n) == 0 {
		return
	}
	if title == "" || len(n) != 1 || !strings.Contains(n[0].Title, title) {
		t.Errorf("%s: got %v, want %q", date, n, title)
	}
}
func TestStartAndEnd(t *testing.T) {
	p, h := plan(t, fixture()), History{}
	expect(t, p, h, "2026-12-27 07:00:00", "")
	expect(t, p, h, "2026-12-27 07:54:59", "")
	expect(t, p, h, "2026-12-27 07:55:02", "Откройте")
	expect(t, p, h, "2026-12-27 08:45:00", "")
	expect(t, p, h, "2026-12-27 19:55:00", "Закройте")
	expect(t, p, h, "2026-12-27 19:56:00", "")
	expect(t, p, h, "2026-12-27 20:05:00", "")
}
func TestLaunchDuringShift(t *testing.T) {
	p := plan(t, fixture())
	expect(t, p, History{}, "2026-12-27 11:38:00", "Проверьте открытие")
	expect(t, p, History{}, "2026-12-27 19:57:30", "Закройте")
	expect(t, p, History{}, "2026-12-27 22:00:00", "")
}
func TestOvernight(t *testing.T) {
	p := plan(t, fixture())
	h := History{}
	expect(t, p, h, "2026-12-28 19:55:00", "Откройте")
	expect(t, p, h, "2026-12-29 02:00:00", "")
	expect(t, p, History{}, "2026-12-29 01:00:00", "Проверьте открытие")
	expect(t, p, h, "2026-12-29 07:55:00", "Закройте")
	expect(t, p, h, "2026-12-29 20:00:00", "")
}
func TestCustomAlarms(t *testing.T) {
	c := fixture()
	c.Shifts[1].Open = -1
	c.Shifts[1].Alarms = []Alarm{{"19:15", -1}, {"17:23", 0}, {"03:40", 1}}
	p, h := plan(t, c), History{}
	expect(t, p, h, "2026-12-27 11:30:00", "Проверьте открытие")
	expect(t, p, h, "2026-12-27 19:15:00", "Будильник")
	expect(t, p, h, "2026-12-28 17:23:02", "Будильник")
	expect(t, p, h, "2026-12-28 17:23:06", "")
	expect(t, p, h, "2026-12-29 03:40:00", "Будильник")
	expect(t, p, History{}, "2026-12-29 03:41:00", "")
}
func TestAlarmAndReminderTogether(t *testing.T) {
	c := fixture()
	c.Shifts[0].Alarms = []Alarm{{"07:55", 0}}
	p := plan(t, c)
	if got := len(p.Due(clock("2026-12-27 07:55:01"), History{})); got != 2 {
		t.Error(got)
	}
}
func TestSuppression(t *testing.T) {
	c := fixture()
	c.Enabled = false
	expect(t, plan(t, c), History{}, "2026-12-27 07:55:00", "")
	c.Enabled = true
	c.Leaves = []Leave{{"", "2026-12-27", "2026-12-28"}}
	c.Shifts[0].Alarms = []Alarm{{"22:41", -1}}
	p := plan(t, c)
	expect(t, p, History{}, "2026-12-26 22:41:00", "")
	expect(t, p, History{}, "2026-12-27 08:00:00", "")
	expect(t, p, History{}, "2026-12-29 07:55:00", "")
	c.Leaves[0].Name = "Антон"
	expect(t, plan(t, c), History{}, "2026-12-27 07:55:00", "Откройте")
}
func TestMidnightAndExactEnd(t *testing.T) {
	c := fixture()
	c.Shifts[0].Start = "00:02"
	c.Shifts[0].End = "00:02"
	c.Shifts[0].Close = 0
	p := plan(t, c)
	h := History{}
	expect(t, p, h, "2026-12-26 23:57:02", "Откройте")
	expect(t, p, h, "2026-12-28 00:02:02", "Закройте")
}
