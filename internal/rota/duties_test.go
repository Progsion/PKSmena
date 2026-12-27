package rota

import (
	"testing"
	"time"
)

func dutyConfig() Config {
	c := fixture()
	for i := range c.Shifts {
		c.Shifts[i].Open = -1
		c.Shifts[i].Close = -1
	}
	c.Duties = []Duty{
		{ID: "hot", Name: "Плита", Tasks: []Task{
			{"stove", "Проверить плиту", "10:30", true},
			{"water", "Поставить воду", "10:30", true},
			{"late", "Вне смены", "23:00", true},
			{"muted", "Выключена", "11:30", false},
		}},
		{ID: "sink", Name: "Посуда", Tasks: []Task{
			{"night", "Запустить мойку", "01:40", true},
			{"start", "Проверить фильтр", "20:00", true},
			{"end", "Проверить кран", "08:00", true},
			{"not-on-duty", "Не в часы смены", "10:30", true},
		}},
		{ID: "cash", Name: "Касса"},
	}
	return c
}

func TestDutyRotationAcrossRestAndYear(t *testing.T) {
	p := plan(t, dutyConfig())
	for date, want := range map[string]string{
		"2026-12-24": "cash", "2026-12-27": "hot", "2026-12-28": "sink", "2026-12-29": "", "2026-12-30": "",
		"2026-12-31": "cash", "2027-01-01": "hot", "2027-01-04": "sink"} {
		if d := p.Day(clock(date + " 00:00:00")); d.Duty != want {
			t.Errorf("%s got %q want %q", date, d.Duty, want)
		}
	}
}
func TestDutyLeavesMerged(t *testing.T) {
	c := dutyConfig()
	c.Leaves = []Leave{{"", "2026-12-28", "2026-12-29"}, {"", "2026-12-28", "2026-12-30"}, {"Лена", "2026-12-31", "2027-01-01"}}
	p := plan(t, c)
	if d := p.Day(clock("2026-12-28 20:00:00")); d.Duty != "" || len(d.Tasks) != 0 {
		t.Fatal(d)
	}
	if d := p.Day(clock("2026-12-31 13:00:00")); d.Duty != "sink" || len(d.Absent) != 1 {
		t.Fatal(d)
	}
	if d := p.Day(clock("2027-01-01 20:00:00")); d.Duty != "cash" {
		t.Fatal(d)
	}
	expect(t, p, History{}, "2026-12-29 01:40:00", "")
}
func TestRotationReferenceOnDayOff(t *testing.T) {
	c := dutyConfig()
	c.DutyStart = "2026-12-30"
	p := plan(t, c)
	if d := p.Day(clock("2026-12-31 10:00:00")); d.Duty != "hot" {
		t.Error(d)
	}
	if d := p.Day(clock("2026-12-28 22:00:00")); d.Duty != "cash" {
		t.Error(d)
	}
}
func TestDutyFixedToShift(t *testing.T) {
	c := dutyConfig()
	c.DutyMode = "shift"
	c.DutyMap = map[string]string{"day": "cash", "night": "sink"}
	p := plan(t, c)
	for _, date := range []string{"2026-12-23", "2026-12-27", "2026-12-31"} {
		if d := p.Day(clock(date + " 12:00:00")); d.Duty != "cash" || len(d.Tasks) != 0 {
			t.Fatal(d)
		}
	}
	expect(t, p, History{}, "2026-12-27 10:30:01", "")
	expect(t, p, History{}, "2026-12-29 01:40:15", "Посуда")
	delete(c.DutyMap, "night")
	if d := plan(t, c).Day(clock("2026-12-28 20:00:00")); d.Duty != "" || len(d.Tasks) != 0 {
		t.Fatal(d)
	}
}
func TestDutyTasksSameMinuteAndDeduplication(t *testing.T) {
	p := plan(t, dutyConfig())
	h := History{}
	now := clock("2026-12-27 10:30:05")
	got := p.Due(now, h)
	if len(got) != 2 || got[0].Detail != "Проверить плиту" || got[1].Detail != "Поставить воду" || got[0].Title != "10:30 · Плита" {
		t.Fatal(got)
	}
	if len(p.Due(now.Add(time.Second), h)) != 0 {
		t.Fatal("duplicate task reminder")
	}
	expect(t, p, h, "2026-12-27 11:30:00", "")
	expect(t, p, h, "2026-12-27 23:00:00", "")
	expect(t, p, h, "2026-12-31 10:30:00", "")
}
func TestDutyTasksAfterMidnight(t *testing.T) {
	p := plan(t, dutyConfig())
	d := p.Day(clock("2026-12-28 01:40:00"))
	if len(d.Tasks) != 3 || d.Tasks[0].Time != "20:00" || d.Tasks[0].NextDay || !d.Tasks[1].NextDay || d.Tasks[2].Time != "08:00" {
		t.Fatal(d)
	}
	expect(t, p, History{}, "2026-12-28 01:40:00", "")
	expect(t, p, History{}, "2026-12-28 20:00:00", "Посуда")
	expect(t, p, History{}, "2026-12-29 01:40:20", "Посуда")
	expect(t, p, History{}, "2026-12-29 08:00:03", "Посуда")
	expect(t, p, History{}, "2026-12-29 10:30:00", "")
}
func TestDutyMuteAndVacation(t *testing.T) {
	c := dutyConfig()
	c.Enabled = false
	expect(t, plan(t, c), History{}, "2026-12-27 10:30:10", "")
	c.Enabled = true
	c.Leaves = []Leave{{"", "2026-12-29", "2026-12-29"}}
	expect(t, plan(t, c), History{}, "2026-12-29 01:40:10", "")
}
func TestDutyValidation(t *testing.T) {
	tests := []func(*Config){
		func(c *Config) { c.Theme = "bad" },
		func(c *Config) { c.DutyMode = "bad" },
		func(c *Config) { c.DutyStart = "2026-02-29" },
		func(c *Config) { c.Duties[1].Name = "плита" },
		func(c *Config) { c.Duties[1].ID = "hot" },
		func(c *Config) { c.Duties[0].Tasks[0].Text = "  " },
		func(c *Config) { c.Duties[0].Tasks[0].Time = "12:62" },
		func(c *Config) { c.Duties[0].Tasks[1].ID = "stove" },
		func(c *Config) { c.DutyMap["night"] = "missing" },
	}
	for i, f := range tests {
		c := dutyConfig()
		f(&c)
		if c.Validate() == nil {
			t.Errorf("case %d was accepted", i)
		}
	}
}
