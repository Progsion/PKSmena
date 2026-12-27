package rota

import "testing"

func TestCheckOnlyCancelsOneOccurrence(t *testing.T) {
	c := dutyConfig()
	c.DutyMode = "shift"
	c.DutyMap = map[string]string{"day": "hot", "night": "sink"}
	p := plan(t, c)
	now := clock("2026-12-27 10:30:01")
	key := p.Day(now).Checks[0].Key
	changed, err := p.Completion(key, true)
	if err != nil || p.Completed[key] {
		t.Fatal("completion mutated original", err)
	}
	p = plan(t, changed)
	got := p.Due(now, History{})
	if len(got) != 1 || got[0].Detail != "Поставить воду" {
		t.Fatal(got)
	}
	if len(p.Due(clock("2026-12-31 10:30:01"), History{})) != 2 {
		t.Fatal("future occurrence lost")
	}
	changed, err = p.Completion(key, false)
	if err != nil || len(plan(t, changed).Due(now, History{})) != 2 {
		t.Fatal("cannot undo", err)
	}
	if _, err = p.Completion("2026-12-27/day/duty/hot/fake", true); err == nil {
		t.Fatal("unknown task")
	}
}
func TestNightChecksAndBeforeShiftAlarm(t *testing.T) {
	c := dutyConfig()
	c.DutyMode = "shift"
	c.DutyMap = map[string]string{"night": "sink"}
	c.Shifts[1].Alarms = []Alarm{{"17:00", -1}}
	p := plan(t, c)
	now := clock("2026-12-28 22:00:00")
	items := p.Day(now).Checks
	if len(items) != 4 || items[0].Offset != -1 || items[2].Time != "01:40" || items[2].Offset != 1 {
		t.Fatal(items)
	}
	for _, item := range []Check{items[0], items[2]} {
		upd, err := p.Completion(item.Key, true)
		if err != nil {
			t.Fatal(err)
		}
		p = plan(t, upd)
	}
	expect(t, p, History{}, "2026-12-27 17:00:00", "")
	expect(t, p, History{}, "2026-12-29 01:40:00", "")
	expect(t, p, History{}, "2026-12-29 08:00:00", "Посуда")
	expect(t, p, History{}, "2026-12-31 17:00:00", "Будильник")
	expect(t, p, History{}, "2027-01-02 01:40:00", "Посуда")
}
func TestPersonalAlarms(t *testing.T) {
	c := fixture()
	c.Personal = []PersonalAlarm{
		{"once", "2026-12-29", "09:15", "Разово", "once", "", true},
		{"rest", "2026-12-28", "09:15", "Отдых", "rest", "", true},
		{"daily", "2026-12-28", "09:15", "Ежедневно", "daily", "", true},
		{"night", "2026-12-27", "09:15", "Вечером смена", "shift", "night", true},
		{"mute", "2026-12-27", "09:15", "Тихо", "daily", "", false},
	}
	c.Leaves = []Leave{{"", "2026-12-30", "2026-12-30"}}
	c.Shifts[0].Open = -1
	p := plan(t, c)
	for day, want := range map[string]string{
		"2026-12-27": "", "2026-12-28": "Ежедневно Вечером смена ", "2026-12-29": "Разово Отдых Ежедневно ",
		"2026-12-30": "", "2026-12-31": "Ежедневно ", "2027-01-02": "Отдых Ежедневно ",
	} {
		h := History{}
		now := clock(day + " 09:15:12")
		var text string
		for _, n := range p.Due(now, h) {
			text += n.Detail + " "
		}
		if want != text || len(p.Due(now, h)) != 0 {
			t.Errorf("%s got %q want %q", day, text, want)
		}
	}
	c.Enabled = false
	expect(t, plan(t, c), History{}, "2026-12-29 09:15:00", "")
}
func TestCountdown(t *testing.T) {
	p := plan(t, fixture())
	for _, tc := range []struct{ now, start, end string }{
		{"2026-12-27 07:59:59", "2026-12-27 08:00:00", ""},
		{"2026-12-27 08:00:00", "2026-12-28 20:00:00", "2026-12-27 20:00:00"},
		{"2026-12-29 02:00:00", "2026-12-31 08:00:00", "2026-12-29 08:00:00"},
		{"2026-12-29 08:00:00", "2026-12-31 08:00:00", ""},
	} {
		v, err := p.View("2025-01", clock(tc.now))
		var end int64
		if tc.end != "" {
			end = clock(tc.end).UnixMilli()
		}
		if err != nil || v.NextStart != clock(tc.start).UnixMilli() || v.ActiveEnd != end {
			t.Error(tc, v.NextStart, v.ActiveEnd, err)
		}
	}
}
func TestReminderSettings(t *testing.T) {
	c := fixture()
	c.Personal = nil
	c.Completed = nil
	p := plan(t, c)
	if p.Personal == nil || p.Completed == nil {
		t.Fatal("missing defaults on upgrade")
	}
	c.Transparency = 81
	if _, err := New(c); err == nil {
		t.Fatal("invisible popups allowed")
	}
	c.Transparency = 80
	c.Personal = []PersonalAlarm{{"x", "2026-01-01", "15:00", "Задача", "shift", "unknown", true}}
	if _, err := New(c); err == nil {
		t.Fatal("missing shift")
	}
}

func TestSkippingOneRestDayDoesNotDisableRepeat(t *testing.T) {
	c := fixture()
	c.Personal = []PersonalAlarm{{"rest", "2026-12-27", "12:00", "На прогулку", "rest", "", true}}
	p := plan(t, c)
	key := p.Day(clock("2026-12-29 10:00:00")).Personal[0].Key
	updated, err := p.Completion(key, true)
	if err != nil {
		t.Fatal(err)
	}
	p = plan(t, updated)
	expect(t, p, History{}, "2026-12-29 12:00:01", "")
	expect(t, p, History{}, "2026-12-30 12:00:01", "Будильник")
}

func TestCountdownSkipsLongLeave(t *testing.T) {
	c := fixture()
	c.Leaves = []Leave{{"", "2026-12-27", "2030-12-31"}}
	p := plan(t, c)
	v, err := p.View("2026-12", clock("2026-12-27 07:00:00"))
	if err != nil || v.Active || v.NextStart < clock("2031-01-01 00:00:00").UnixMilli() || v.NextStart > clock("2031-01-04 23:59:59").UnixMilli() {
		t.Fatal(v.NextStart, err)
	}
}
