package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"smena/internal/rota"
)

// Store is only accessed on the host's UI thread. User audio and history stay
// outside the repository. Settings are replaced only after a successful write.
type Store struct{ Dir string }

func (st Store) write(name string, data []byte) error {
	tmp, err := os.CreateTemp(st.Dir, "smena-*")
	if err != nil {
		return err
	}
	path := tmp.Name()
	defer os.Remove(path)
	if _, err = tmp.Write(data); err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(path, filepath.Join(st.Dir, name))
}

func (st Store) Load(now time.Time) (*Session, error) {
	if err := os.MkdirAll(st.Dir, 0700); err != nil {
		return nil, err
	}
	var c rota.Config
	b, err := os.ReadFile(filepath.Join(st.Dir, "settings.json"))
	if errors.Is(err, os.ErrNotExist) {
		c = rota.Default(now)
		if err := st.Save(c, AudioFiles{}); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	} else if err = json.Unmarshal(b, &c); err != nil {
		return nil, fmt.Errorf("Не удалось прочитать settings.json. Исходный файл сохранён. %w", err)
	}
	p, err := rota.New(c)
	if err != nil {
		return nil, err
	}
	// Retain the old sound when the two channels are first separated.
	if c.AlarmSound == "" && c.File != "" {
		if data, readErr := os.ReadFile(st.SoundPath(p.Config, false, false)); readErr == nil {
			if _, err := st.Audio(p.Config, true, data, false); err != nil {
				return nil, err
			}
		}
	}
	h := rota.History{}
	if data, err := os.ReadFile(filepath.Join(st.Dir, "history.json")); err == nil {
		if json.Unmarshal(data, &h) != nil || h == nil {
			h = rota.History{}
		}
	}
	return &Session{Plan: p, Seen: h, Save: st.Save}, nil
}

func (st Store) SaveHistory(seen rota.History) error {
	b, err := json.Marshal(seen)
	if err != nil {
		return err
	}
	return st.write("history.json", b)
}

func (st Store) SoundPath(c rota.Config, alarm, test bool) string {
	name := "sound"
	if alarm {
		name = "alarm"
	}
	if test {
		name = "test-" + name
	}
	ext := ".wav"
	if strings.EqualFold(filepath.Ext(c.Tone(alarm).File), ".mp3") {
		ext = ".mp3"
	}
	return filepath.Join(st.Dir, name+ext)
}
func (st Store) checkAudio(c rota.Config, alarm bool, data []byte) error {
	path := st.SoundPath(c, alarm, false)
	if len(data) > 0 {
		if len(data) < 12 || len(data) > 12<<20 {
			return errors.New("Проверьте размер звукового файла.")
		}
		if strings.HasSuffix(path, ".wav") && (string(data[:4]) != "RIFF" || string(data[8:12]) != "WAVE") {
			return errors.New("Проверьте формат WAV.")
		}
		if strings.HasSuffix(path, ".mp3") && string(data[:3]) != "ID3" && !(data[0] == 0xff && data[1]&0xe0 == 0xe0) {
			return errors.New("Проверьте формат MP3.")
		}
	} else if c.Tone(alarm).Mode == "file" {
		if _, err := os.Stat(path); err != nil {
			return errors.New("Выберите звуковой файл ещё раз.")
		}
	}
	return nil
}
func (st Store) Audio(c rota.Config, alarm bool, data []byte, test bool) (string, error) {
	path := st.SoundPath(c, alarm, test && len(data) > 0)
	if err := st.checkAudio(c, alarm, data); err != nil {
		return "", err
	}
	if len(data) > 0 {
		if err := st.write(filepath.Base(path), data); err != nil {
			return "", err
		}
	}
	return path, nil
}

func (st Store) Save(c rota.Config, files AudioFiles) error {
	if err := c.Validate(); err != nil {
		return err
	}
	for _, alarm := range []bool{false, true} {
		if err := st.checkAudio(c, alarm, files.For(alarm)); err != nil {
			return err
		}
	}
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	// A failed save must not overwrite just one of the previous sounds.
	var undo []func()
	committed := false
	defer func() {
		if !committed {
			for _, f := range undo {
				f()
			}
		}
	}()
	for _, alarm := range []bool{false, true} {
		data := files.For(alarm)
		if len(data) == 0 {
			continue
		}
		path := st.SoundPath(c, alarm, false)
		prev, readErr := os.ReadFile(path)
		if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
			return readErr
		}
		if err = st.write(filepath.Base(path), data); err != nil {
			return err
		}
		undo = append(undo, func() {
			if readErr == nil {
				_ = st.write(filepath.Base(path), prev)
			} else {
				_ = os.Remove(path)
			}
		})
	}
	if err = st.write("settings.json", b); err != nil {
		return err
	}
	committed = true
	return nil
}
