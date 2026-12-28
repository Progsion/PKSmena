package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"smena/internal/rota"
)

func TestAppearanceFrom06(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	now := time.Now()
	old := rota.Default(now)
	old.TodayColor = "#14A762"
	old.Interval.Enabled = true
	old.Interval.StartedAt = now.Add(-time.Minute).UnixMilli()
	old.Volume = 57
	old.Theme = "dark"
	b, err := json.Marshal(old)
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]json.RawMessage
	if err = json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"restColor", "accentColor", "vacationColor"} {
		delete(raw, key)
	}
	b, err = json.Marshal(raw)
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
	if s.Plan.Appearance != old.Appearance {
		t.Fatalf("border not migrated: %+v", s.Plan.Appearance)
	}
	s.Startup = func(bool) (func() error, error) { t.Fatal("appearance must not change startup"); return nil, nil }
	saved, err := s.Call("appearance", `{"accentColor":"#ffffff","restColor":"#00112C","vacationColor":"#FF0000","enabled":true,"autoStart":true}`)
	if err != nil {
		t.Fatal(err)
	}
	want := rota.Appearance{AccentColor: "#ffffff", RestColor: "#00112C", VacationColor: "#FF0000", TodayColor: old.TodayColor}
	if saved != want || s.Plan.Appearance != want {
		t.Fatal(saved, s.Plan.Appearance)
	}
	if _, err = s.Call("theme", "light"); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Appearance != want || s.Plan.Theme != "light" || s.Plan.Interval != old.Interval || s.Plan.Volume != old.Volume || s.Plan.AutoStart || s.Plan.Enabled || s.Plan.Shifts[0].Color != old.Shifts[0].Color {
		t.Fatal(s.Plan.Config)
	}
	if _, err = s.Call("appearance", `{"todayColor":""}`); err != nil {
		t.Fatal(err)
	}
	want.TodayColor = ""
	if s.Plan.Appearance != want {
		t.Error("reset did not preserve the other colors")
	}
}

func TestAppearanceValidationAndFailedSaves(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	before := s.Plan.Appearance
	for _, bad := range []string{`{"restColor":"#fff"}`, `{"accentColor":"#zon255"}`, `{"vacationColor":"#000000;"}`, `{"todayColor":"#00000001"}`, `{"accentColor":24}`, `{`} {
		if _, err := s.Call("appearance", bad); err == nil || s.Plan.Appearance != before {
			t.Fatal(bad)
		}
	}
	s.Save = func(rota.Config, AudioFiles) error { return os.ErrPermission }
	if _, err := s.Call("appearance", `{"accentColor":"#1177CE"}`); err == nil || s.Plan.Appearance != before {
		t.Fatal("uncommitted appearance applied")
	}
}
