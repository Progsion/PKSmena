package rota

import (
	"strings"
	"testing"
	"time"
)

func repeating(start time.Time) Config {
	c := fixture()
	c.Enabled = false
	c.Interval.Enabled = true
	c.Interval.Apply(IntervalReminder{}, start)
	return c
}

func TestIntervalMigrationAndValidation(t *testing.T) {
	c := fixture()
	c.Interval = IntervalReminder{}
	c.Sound, c.Volume = "mute", 35
	c.AlarmSound, c.AlarmFile, c.AlarmVolume = "file", "файл.wav", 81
	p := plan(t, c)
	if p.Interval != DefaultInterval() || p.Interval.Enabled || p.Interval.Minutes != 30 || p.Tone(false) != c.Tone(false) || p.Tone(true) != c.Tone(true) {
		t.Fatal(p.Config)
	}
	c = fixture()
	if c.Sound != "beep" || c.AlarmSound != "beep" {
		t.Fatal("Windows scheme should be the default")
	}
	c.Sound, c.AlarmSound = "tone", "tone"
	plan(t, c)
	for _, alter := range []func(*IntervalReminder){
		func(r *IntervalReminder) { r.Minutes = 0 },
		func(r *IntervalReminder) { r.Minutes = 1441 },
		func(r *IntervalReminder) { r.Text = "  " },
		func(r *IntervalReminder) { r.Text = strings.Repeat("ж", 121) },
		func(r *IntervalReminder) { r.Scope = "wrong" },
		func(r *IntervalReminder) { r.Scope = "hours"; r.To = r.From },
		func(r *IntervalReminder) { r.From = "25:10" },
		func(r *IntervalReminder) { r.Enabled = true },
	} {
		item := c
		alter(&item.Interval)
		if _, err := New(item); err == nil {
			t.Errorf("accepted %+v", item.Interval)
		}
	}
}
func TestIntervalTimer(t *testing.T) {
	start := clock("2026-12-27 09:00:17").Add(750 * time.Millisecond)
	c := repeating(start)
	p := plan(t, c)
	seen := History{}
	if p.Enabled {
		t.Fatal("unrelated alerts enabled")
	}
	for _, tc := range []struct {
		after time.Duration
		want  bool
	}{
		{-time.Minute, false}, {0, false}, {30*time.Minute - time.Millisecond, false},
		{30 * time.Minute, true}, {30*time.Minute + 3*time.Second, false},
		{60*time.Minute + 3*time.Second, true}, {60*time.Minute + 6*time.Second, false},
		{12*time.Hour + time.Minute, false}, {12*time.Hour + 30*time.Minute + 2*time.Second, true},
	} {
		got := p.Due(start.Add(tc.after), seen)
		if tc.want {
			if len(got) != 1 || got[0] != c.Interval.Notice() || got[0].Alarm || !got[0].Interval {
				t.Fatal(tc, got)
			}
		} else if len(got) != 0 {
			t.Fatal(tc, got)
		}
	}
	if len(seen) != 1 {
		t.Errorf("unbounded history: %v", seen)
	}
	c.Interval.Enabled = false
	if got := plan(t, c).Due(start.Add(13*time.Hour), seen); len(got) != 0 {
		t.Fatal(got)
	}
}
func TestIntervalWindowsAndVacation(t *testing.T) {
	c := repeating(clock("2026-12-26 07:00:00"))
	c.Leaves = []Leave{{"", "2026-12-31", "2026-12-31"}, {"Лев", "2026-12-27", "2026-12-28"}}
	for _, tc := range []struct {
		scope, from, to, when string
		want                  bool
	}{
		{"any", "09:00", "18:00", "27 08:00", true},
		{"any", "09:00", "18:00", "29 15:00", true},
		{"any", "09:00", "18:00", "31 15:00", false},
		{"hours", "09:00", "18:00", "27 09:00", true},
		{"hours", "09:00", "18:00", "27 18:00", false},
		{"hours", "21:00", "06:00", "27 20:30", false},
		{"hours", "21:00", "06:00", "27 21:00", true},
		{"hours", "21:00", "06:00", "28 05:30", true},
		{"hours", "21:00", "06:00", "28 06:00", false},
		{"shift", "09:00", "18:00", "27 07:30", false},
		{"shift", "09:00", "18:00", "27 08:00", true},
		{"shift", "09:00", "18:00", "27 20:00", false},
		{"shift", "09:00", "18:00", "28 20:00", true},
		{"shift", "09:00", "18:00", "29 05:30", true},
		{"shift", "09:00", "18:00", "29 08:00", false},
		{"shift", "09:00", "18:00", "31 10:00", false},
	} {
		c.Interval.Scope, c.Interval.From, c.Interval.To = tc.scope, tc.from, tc.to
		got := plan(t, c).Due(clock("2026-12-"+tc.when+":02"), History{})
		if (len(got) == 1) != tc.want {
			t.Error(tc, got)
		}
	}
}
func TestIntervalChanges(t *testing.T) {
	now := clock("2026-12-27 12:00:00")
	c := repeating(now.Add(-time.Hour))
	r := c.Interval
	r.Text = "Посмотреть на часы"
	r.StartedAt = 1
	r.Apply(c.Interval, now)
	if r.StartedAt != c.Interval.StartedAt {
		t.Fatal("text edit reset timer")
	}
	r.Minutes = 1
	r.Apply(c.Interval, now)
	if r.StartedAt != now.UnixMilli() {
		t.Fatal("interval change did not reset timer")
	}
	c.Interval = r
	c.Enabled = true
	c.Shifts[0].Open = -1
	c.Shifts[0].Alarms = []Alarm{{"12:01", 0}}
	got := plan(t, c).Due(now.Add(time.Minute), History{})
	c.Prioritize(got)
	if len(got) != 2 || !got[0].Alarm || got[1].Detail != r.Text {
		t.Fatal(got)
	}
}
