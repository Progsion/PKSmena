package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"smena/internal/rota"
)

func TestUpgradeAndPersistCalendarColors(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	now := time.Now()
	old := rota.Default(now)
	old.Interval.Enabled = true
	old.Interval.StartedAt = now.Add(-5 * time.Minute).UnixMilli()
	old.Volume = 49
	old.Theme = "dark"
	// Simulate 0.5 settings, before the independent current-day frame.
	b, err := json.Marshal(old)
	if err != nil {
		t.Fatal(err)
	}
	var data map[string]json.RawMessage
	if err = json.Unmarshal(b, &data); err != nil {
		t.Fatal(err)
	}
	delete(data, "todayColor")
	b, err = json.Marshal(data)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(st.Dir, "settings.json"), b, 0600); err != nil {
		t.Fatal(err)
	}
	s, err := st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.TodayColor != "" || s.Plan.Shifts[0].Color != old.Shifts[0].Color {
		t.Fatal("legacy palette lost")
	}
	u := update{Config: s.Plan.Config}
	u.Config.TodayColor = "#FFFFFF"
	u.Config.Shifts[0].Color = "#1253AB"
	if err = callUpdate(s, "save", u); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Call("theme", "light"); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Theme != "light" || s.Plan.TodayColor != "#FFFFFF" || s.Plan.Shifts[0].Color != "#1253AB" || s.Plan.Interval != old.Interval || s.Plan.Volume != old.Volume {
		t.Fatal(s.Plan.Config)
	}
}
