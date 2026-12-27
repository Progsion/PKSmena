package page

import (
	"embed"
	"strings"
)

//go:embed ui/*
var files embed.FS

func part(name string) string {
	b, err := files.ReadFile("ui/" + name)
	if err != nil {
		panic(err)
	}
	return string(b)
}

// HTML is self-contained. No HTTP listener or network connection is used.
func HTML(bootstrap string) string {
	return strings.NewReplacer("/*STYLE*/", part("style.css")+"\n"+part("duties.css")+"\n"+part("theme.css"), "/*BOOT*/", bootstrap, "/*ICONS*/", part("icons.js"), "/*APP*/", part("app.js")+"\n"+part("duties.js")).Replace(part("index.html"))
}
