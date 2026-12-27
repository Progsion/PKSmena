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
	if err := st.Save(c, []byte("not an audio file")); err == nil {
		t.Fatal("bad file accepted")
	}
	if err := st.Save(c, []byte("RIFF1234WAVEdata")); err != nil {
		t.Fatal(err)
	}
	if path, err := st.Audio(c, nil, false); err != nil || filepath.Base(path) != "sound.wav" {
		t.Error(path, err)
	}
}
