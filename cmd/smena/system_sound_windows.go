//go:build windows

package main

import (
	"errors"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows/registry"
)

var messageBeep = user.NewProc("MessageBeep")

// MB_ICONINFORMATION uses the SystemAsterisk event. Read the current user's
// scheme on demand to follow changes without restarting or copying system WAVs.
// A present but empty value means that the user chose no sound.
func informationSound() (string, bool) {
	k, err := registry.OpenKey(registry.CURRENT_USER, `AppEvents\Schemes\Apps\.Default\SystemAsterisk\.Current`, registry.QUERY_VALUE)
	if err != nil {
		return "", false
	}
	defer k.Close()
	path, _, err := k.GetStringValue("")
	if err != nil {
		return "", false
	}
	if path == "" {
		return "", true
	}
	path, err = registry.ExpandString(path)
	if err != nil {
		return "", false
	}
	path = strings.Trim(path, `"`)
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) || !strings.EqualFold(filepath.Ext(path), ".wav") {
		return "", false
	}
	return path, true
}
func (p *player) systemSound(volume int) error {
	// Use the scheme WAV for per-app attenuation. MessageBeep itself only
	// supports the Windows system volume. Mute and zero are handled in play.
	if path, ok := informationSound(); ok {
		if path == "" {
			return nil
		}
		if volume < 100 && p.file(path, volume) {
			return nil
		}
	}
	const mbIconInformation = 0x40
	ok, _, _ := messageBeep.Call(mbIconInformation)
	if ok == 0 {
		return errors.New("Не удалось воспроизвести системный звук Windows. Проверьте звуковую схему.")
	}
	return nil
}
