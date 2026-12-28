package app

import (
	"errors"
	"testing"
	"time"

	"smena/internal/rota"
)

func TestTrayInterval(t *testing.T) {
	store := Store{Dir: t.TempDir()}
	now := time.Date(2026, 12, 28, 12, 5, 0, 0, time.Local)
	s, err := store.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	s.Plan.Enabled = false
	s.Plan.Interval.Minutes = 17
	s.Plan.Interval.Text = "Проверить печь"
	s.Startup = func(bool) (func() error, error) { t.Fatal("changed startup"); return nil, nil }
	if err = s.SetIntervalEnabled(true, now); err != nil {
		t.Fatal(err)
	}
	if err = s.SetIntervalEnabled(true, now.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	s, err = store.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	r := s.Plan.Interval
	if s.Plan.Enabled || !r.Enabled || r.StartedAt != now.UnixMilli() || r.Minutes != 17 || r.Text != "Проверить печь" {
		t.Fatal(r)
	}
	if len(s.Plan.Due(now.Add(16*time.Minute), s.Seen)) != 0 {
		t.Fatal("early reminder")
	}
	due := s.Plan.Due(now.Add(17*time.Minute), s.Seen)
	if len(due) != 1 || due[0] != r.Notice() {
		t.Fatal(due)
	}
	save := s.Save
	s.Save = func(rota.Config, AudioFiles) error { return errors.New("write failure") }
	if s.SetIntervalEnabled(false, now) == nil || s.Plan.Interval != r {
		t.Fatal("failed write changed active interval")
	}
	s.Save = save
	if err = s.SetIntervalEnabled(false, now); err != nil {
		t.Fatal(err)
	}
	s, err = store.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Interval.Enabled || s.Plan.Interval.StartedAt != 0 || len(s.Plan.Due(now.Add(34*time.Minute), s.Seen)) != 0 {
		t.Fatal("still active")
	}
}
