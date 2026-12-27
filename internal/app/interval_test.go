package app

import (
	"testing"
	"time"

	"smena/internal/rota"
)

func TestIntervalPreviewSaveAndRestart(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	u := update{Config: s.Plan.Config, PreviewInterval: true}
	u.Config.Interval.Enabled = true
	u.Config.Interval.StartedAt = 1234
	u.Config.Interval.Text = "Проверить духовку"
	u.Config.Volume = 42
	checked := false
	s.Test = func(c rota.Config, n rota.Notice, audio []byte) error {
		checked = n == u.Config.Interval.Notice() && !n.Alarm && c.Tone(n.Alarm).Volume == 42
		return nil
	}
	if err := callUpdate(s, "test", u); err != nil || !checked || s.Plan.Interval.Enabled {
		t.Fatal("preview", checked, err)
	}
	before := time.Now().UnixMilli()
	if err := callUpdate(s, "save", u); err != nil {
		t.Fatal(err)
	}
	started := s.Plan.Interval.StartedAt
	if started < before || started > time.Now().UnixMilli() || s.Plan.Enabled {
		t.Fatal(s.Plan.Interval)
	}
	if _, err := s.Call("theme", "dark"); err != nil {
		t.Fatal(err)
	}
	due := time.UnixMilli(started).Add(30 * time.Minute)
	if len(s.Plan.Due(due, s.Seen)) != 1 {
		t.Fatal("missed first tick")
	}
	if err := st.SaveHistory(s.Seen); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(due)
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Interval.StartedAt != started || s.Plan.Theme != "dark" || len(s.Plan.Due(due.Add(2*time.Second), s.Seen)) != 0 {
		t.Fatal("timer reset or duplicate after restart")
	}
	u.Config = s.Plan.Config
	u.Config.Interval.Text = "Проверить посуду"
	if err := callUpdate(s, "save", u); err != nil {
		t.Fatal(err)
	}
	got := s.Plan.Due(due.Add(30*time.Minute), s.Seen)
	if len(got) != 1 || got[0].Detail != u.Config.Interval.Text {
		t.Fatal(got)
	}
	u.Config.Interval.Enabled = false
	if err := callUpdate(s, "save", u); err != nil || s.Plan.Interval.StartedAt != 0 || s.Plan.Interval.Enabled {
		t.Fatal(err, s.Plan.Interval)
	}
}
