package rota

import (
	"fmt"
	"strings"
)

// Tone is chosen by event kind, independently of translated notice text.
type Tone struct {
	Mode, File string
	Volume     int
}

func (c Config) Tone(alarm bool) Tone {
	if alarm && c.AlarmSound != "" {
		return Tone{c.AlarmSound, c.AlarmFile, c.AlarmVolume}
	}
	return Tone{c.Sound, c.File, c.Volume}
}
func (c Config) validateSounds() error {
	for i, name := range []string{"уведомлений", "будильников"} {
		tone := c.Tone(i == 1)
		if !oneOf(tone.Mode, "beep", "tone", "mute", "file") || tone.Volume < 0 || tone.Volume > 100 {
			return fmt.Errorf("Проверьте звук и громкость %s.", name)
		}
		if tone.Mode == "file" && (!validText(tone.File, 255) || !oneOf(strings.ToLower(fileExt(tone.File)), ".mp3", ".wav")) {
			return fmt.Errorf("Выберите файл MP3 или WAV для %s.", name)
		}
	}
	return nil
}

// Prioritize places an audible event first when several notices share a tick.
// Play one signal and keep every notice in the queue, including muted ones.
func (c Config) Prioritize(batch []Notice) {
	best := -1
	for i, n := range batch {
		tone := c.Tone(n.Alarm)
		if tone.Mode == "mute" || tone.Volume == 0 {
			continue
		}
		if best < 0 || n.Alarm {
			best = i
		}
		if n.Alarm {
			break
		}
	}
	if best > 0 {
		chosen := batch[best]
		copy(batch[1:best+1], batch[:best])
		batch[0] = chosen
	}
}
