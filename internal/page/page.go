package page

import (
	"embed"
	"strings"
)

//go:embed ui/*
var files embed.FS

func parts(names ...string) string {
	var text []string
	for _, name := range names {
		b, err := files.ReadFile("ui/" + name)
		if err != nil {
			panic(err)
		}
		text = append(text, string(b))
	}
	return strings.Join(text, "\n")
}

// HTML is self-contained. No HTTP listener or network connection is used.
func HTML(bootstrap string) string {
	return strings.NewReplacer(
		"/*STYLE*/", parts("style.css", "duties.css", "theme.css", "desktop.css", "appearance.css", "pickers.css"),
		"/*BOOT*/", bootstrap,
		"/*ICONS*/", parts("icons.js"),
		"/*APP*/", parts("app.js", "palette.js", "appearance.js", "duties.js", "calendar.js", "notifications.js", "pickers.js"),
	).Replace(parts("index.html"))
}
