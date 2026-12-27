//go:build windows

package main

import (
	"errors"
	"os"
	"strings"
	"unicode/utf16"

	"golang.org/x/sys/windows/registry"
)

// Only our own named value in the current user's sign-in settings is touched.
// The path comes from Windows, never from a profile or the WebView.
const runKey = `Software\Microsoft\Windows\CurrentVersion\Run`
const runName = "SmenaCalendar"

func startupCommand() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	command := `"` + exe + `" --tray`
	if len(utf16.Encode([]rune(command))) >= 260 {
		return "", errors.New("Переместите приложение в папку с более коротким путём.")
	}
	return command, nil
}
func readStartup() (string, error) {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer k.Close()
	value, _, err := k.GetStringValue(runName)
	if errors.Is(err, registry.ErrNotExist) {
		return "", nil
	}
	return value, err
}
func writeStartup(value string) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if value != "" {
		return k.SetStringValue(runName, value)
	}
	err = k.DeleteValue(runName)
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	return err
}
func changeStartup(enable bool) (func() error, error) {
	before, err := readStartup()
	if err != nil {
		return nil, err
	}
	next := ""
	if enable {
		next, err = startupCommand()
		if err != nil {
			return nil, err
		}
	}
	if next == before {
		return nil, nil
	}
	if err := writeStartup(next); err != nil {
		return nil, err
	}
	return func() error { return writeStartup(before) }, nil
}
func (h *host) setupStartup() {
	// Restoring a backup of settings.json must not enroll a new computer.
	command, err := startupCommand()
	current, readErr := readStartup()
	h.sess.Plan.AutoStart = err == nil && readErr == nil && strings.EqualFold(command, current)
	h.sess.Startup = changeStartup
}
