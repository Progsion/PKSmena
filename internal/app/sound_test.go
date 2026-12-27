package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"smena/internal/rota"
)

func callUpdate(s *Session, method string, u update) error {
	data, err := json.Marshal(u)
	if err != nil {
		return err
	}
	_, err = s.Call(method, string(data))
	return err
}
func TestStartupChangesOnlyOnSave(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	registered, calls := false, 0
	s.Startup = func(enable bool) (func() error, error) {
		calls++
		before := registered
		registered = enable
		return func() error { registered = before; return nil }, nil
	}
	s.Test = func(rota.Config, rota.Notice, []byte) error { return nil }
	u := update{Config: s.Plan.Config}
	if u.Config.AutoStart {
		t.Fatal("must opt in")
	}
	u.Config.AutoStart = true
	if err := callUpdate(s, "test", u); err != nil || calls != 0 {
		t.Fatal(err, calls)
	}
	if err := callUpdate(s, "save", u); err != nil || !registered || calls != 1 {
		t.Fatal(err, calls)
	}
	if err := callUpdate(s, "save", u); err != nil || calls != 1 {
		t.Fatal(err, calls)
	}
	u.Config.AutoStart = false
	real := s.Save
	s.Save = func(rota.Config, AudioFiles) error { return os.ErrPermission }
	if err := callUpdate(s, "save", u); err == nil || !registered || !s.Plan.AutoStart {
		t.Fatal("did not roll back")
	}
	s.Save = real
	if err := callUpdate(s, "save", u); err != nil || registered || s.Plan.AutoStart {
		t.Fatal(err)
	}
	s.Startup = func(bool) (func() error, error) { return nil, os.ErrPermission }
	u.Config.AutoStart = true
	if err := callUpdate(s, "save", u); err == nil || s.Plan.AutoStart {
		t.Fatal("failed startup write changed settings")
	}
}
func TestIndependentFilesAndPreviews(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	u := update{Config: s.Plan.Config, AudioFiles: AudioFiles{Audio: []byte("RIFF1234WAVEfirst"), AlarmAudio: []byte("RIFF1234WAVEsecond")}}
	u.Config.Sound, u.Config.AlarmSound = "file", "file"
	u.Config.File, u.Config.AlarmFile = "открытие.wav", "будильник.wav"
	u.Config.Volume, u.Config.AlarmVolume = 0, 32
	if err := callUpdate(s, "save", u); err != nil {
		t.Fatal(err)
	}
	s, err = st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.Volume != 0 || s.Plan.AlarmVolume != 32 {
		t.Fatal("volume did not persist")
	}
	s.Test = func(c rota.Config, n rota.Notice, data []byte) error {
		alarm := n.Alarm
		if alarm != u.Alarm || string(data) != string(u.For(alarm)) {
			t.Fatal("wrong preview channel")
		}
		path, err := st.Audio(c, alarm, data, true)
		if path == st.SoundPath(c, alarm, false) {
			t.Fatal("preview overwrote saved audio")
		}
		return err
	}
	keep := u.AudioFiles
	u.Audio = []byte("RIFF1234WAVEpreview1")
	u.AlarmAudio = []byte("ID3_test_preview2")
	u.Config.AlarmFile = "test.mp3"
	for _, alarm := range []bool{true, false} {
		u.Alarm = alarm
		if err := callUpdate(s, "test", u); err != nil {
			t.Fatal(err)
		}
	}
	u.AlarmAudio = []byte("bad")
	if err := callUpdate(s, "save", u); err == nil {
		t.Fatal("accepted invalid second sound")
	}
	for _, alarm := range []bool{true, false} {
		data, err := os.ReadFile(st.SoundPath(s.Plan.Config, alarm, false))
		if err != nil || string(data) != string(keep.For(alarm)) {
			t.Fatal(err, string(data))
		}
	}
}
func TestUpgradeCopiesOriginalSound(t *testing.T) {
	st := Store{Dir: t.TempDir()}
	c := rota.Default(time.Now())
	c.Sound, c.File = "file", "old.wav"
	old := []byte("RIFF1234WAVEold")
	// A 0.3 profile only contains the notification file and no alarm fields.
	raw, _ := json.Marshal(c)
	var legacy map[string]any
	if err := json.Unmarshal(raw, &legacy); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"autoStart", "alarmFile", "alarmSound", "alarmVolume", "volume"} {
		delete(legacy, key)
	}
	raw, _ = json.Marshal(legacy)
	if err := st.write("settings.json", raw); err != nil {
		t.Fatal(err)
	}
	if err := st.write("sound.wav", old); err != nil {
		t.Fatal(err)
	}
	s, err := st.Load(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if s.Plan.AlarmSound != "file" || s.Plan.AlarmFile != c.File || s.Plan.Volume != 100 || s.Plan.AlarmVolume != 100 {
		t.Fatal("migration lost old sound")
	}
	if err := st.Save(s.Plan.Config, AudioFiles{Audio: []byte("RIFF1234WAVEnew")}); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(st.Dir, "alarm.wav"))
	if err != nil || string(b) != string(old) {
		t.Fatal("replacing notification changed alarm")
	}
}
