package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"smena/internal/rota"
	"testing"
	"time"
)

func TestRestart(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	now := time.Date(2026, 12, 27, 9, 30, 0, 0, time.Local)
	s, err := st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	c := s.Plan.Config
	c.Enabled = true
	b, _ := json.Marshal(update{Config: c})
	if _, err = s.Call("save", string(b)); err != nil {
		t.Fatal(err)
	}
	if len(s.Plan.Due(now, s.Seen)) != 1 {
		t.Fatal("expected notice")
	}
	if err = st.SaveHistory(s.Seen); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(now.AddDate(0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Plan.Due(now, s.Seen)) != 0 || s.Plan.Anchor != "2026-12-27" || !s.Plan.Enabled {
		t.Fatal("history or anchor lost")
	}
}
func TestCorruptedProfileIsNotOverwritten(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	path := filepath.Join(st.Dir, "settings.json")
	if err := os.WriteFile(path, []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := st.Load(time.Now()); err == nil {
		t.Fatal("corrupt file accepted")
	}
	b, _ := os.ReadFile(path)
	if string(b) != "broken" {
		t.Error("original settings overwritten")
	}
}
func TestInvalidSave(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	c := s.Plan.Config
	c.Enabled = true
	c.Anchor = ""
	b, _ := json.Marshal(update{Config: c})
	if _, err = s.Call("save", string(b)); err == nil || s.Plan.Enabled {
		t.Fatal("bad save mutated session")
	}
}
func TestAudio(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	c := rota.Default(time.Now())
	c.Sound = "file"
	c.File = "мой сигнал.wav"
	if err := st.Save(c, AudioFiles{Audio: []byte("not an audio file")}); err == nil {
		t.Fatal("bad file accepted")
	}
	if err := st.Save(c, AudioFiles{Audio: []byte("RIFF1234WAVEdata")}); err != nil {
		t.Fatal(err)
	}
	if path, err := st.Audio(c, false, nil, false); err != nil || filepath.Base(path) != "sound.wav" {
		t.Error(path, err)
	}
}

func TestUpgradeAndTheme(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	old := []byte(`{"anchor":"2026-07-07","shifts":[{"id":"s1","name":"Смена 1","color":"amber","start":"09:00","end":"18:00","open":7,"close":12,"alarms":[{"time":"07:40","offset":0}]}],"cycle":["s1",""],"leaves":[{"name":"Ирина","from":"2026-09-11","to":"2026-09-12"}],"enabled":true,"position":"tl","sound":"mute","file":"","timeout":30}`)
	if err := os.WriteFile(filepath.Join(st.Dir, "settings.json"), old, 0600); err != nil {
		t.Fatal(err)
	}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Duties == nil || s.Plan.DutyMap == nil || s.Plan.Theme != "light" || s.Plan.DutyMode != "rotate" {
		t.Fatal(s.Plan)
	}
	if _, err = s.Call("theme", "dark"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Call("theme", "invalid"); err == nil {
		t.Fatal("unsupported theme")
	}
	newSession, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	p := newSession.Plan
	if p.Theme != "dark" || p.Anchor != "2026-07-07" || p.Shifts[0].Alarms[0].Time != "07:40" || p.Shifts[0].Close != 12 || p.Leaves[0].Name != "Ирина" || !p.Enabled {
		t.Fatal(p)
	}
}
func TestTaskHistoryRestart(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	now := time.Date(2026, 12, 27, 12, 0, 1, 0, time.Local)
	c := rota.Default(now)
	c.Enabled = true
	c.Shifts[0].Open = -1
	c.Duties = []rota.Duty{{ID: "hot", Name: "Плита", Tasks: []rota.Task{{ID: "abc", Text: "Проверить нагрев", Time: "12:00", Enabled: true}}}}
	if err := st.Save(c, AudioFiles{}); err != nil {
		t.Fatal(err)
	}
	s, err := st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if got := s.Plan.Due(now, s.Seen); len(got) != 1 || got[0].Detail != "Проверить нагрев" {
		t.Fatal(got)
	}
	if err = st.SaveHistory(s.Seen); err != nil {
		t.Fatal(err)
	}
	second, err := st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if got := second.Plan.Due(now, second.Seen); len(got) != 0 {
		t.Fatal(got)
	}
}

func TestChecklistPersistsAcrossRestart(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	now := time.Now()
	s, err := st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	c := s.Plan.Config
	c.Shifts[0].Alarms = []rota.Alarm{{Time: "15:00"}}
	c.Monitor = "second"
	c.Transparency = 35
	data, _ := json.Marshal(update{Config: c})
	if _, err = s.Call("save", string(data)); err != nil {
		t.Fatal(err)
	}
	key := s.Plan.Day(now).Checks[0].Key
	data, _ = json.Marshal(map[string]any{"key": key, "done": true})
	if _, err = s.Call("complete", string(data)); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(now)
	if err != nil {
		t.Fatal(err)
	}
	if !s.Plan.Day(now).Checks[0].Done || s.Plan.Monitor != "second" || s.Plan.Transparency != 35 {
		t.Fatal("lost settings")
	}
	s.Save = func(rota.Config, AudioFiles) error { return os.ErrPermission }
	data, _ = json.Marshal(map[string]any{"key": key, "done": false})
	if _, err = s.Call("complete", string(data)); err == nil || !s.Plan.Day(now).Checks[0].Done {
		t.Fatal("failed write changed state")
	}
}
