// Command build runs tests and produces the Windows package from any Go host.
package main

import (
	"archive/zip"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run(target string, args ...string) {
	fmt.Println("go", strings.Join(args, " "))
	cmd := exec.Command("go", args...)
	if target != "" {
		osName, arch, _ := strings.Cut(target, "/")
		cmd.Env = append(os.Environ(), "GOOS="+osName, "GOARCH="+arch, "CGO_ENABLED=0")
	}
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	check(cmd.Run())
}

func add(z *zip.Writer, path, name string) {
	f, err := os.Open(path)
	check(err)
	defer f.Close()
	w, err := z.Create("Smena/" + name)
	check(err)
	_, err = io.Copy(w, f)
	check(err)
}
func main() {
	ui := flag.Bool("ui-test", false, "only build the local Chromium test fixture")
	flag.Parse()
	check(os.MkdirAll("dist", 0755))
	if *ui {
		run("js/wasm", "build", "-buildvcs=false", "-trimpath", "-ldflags=-s -w", "-o", "dist/preview.wasm", "./cmd/preview")
		run("", "run", "-buildvcs=false", "./cmd/export")
		return
	}
	run("", "test", "-buildvcs=false", "./...")
	run("", "tool", "rsrc", "-arch", "amd64", "-manifest", "assets/app.manifest", "-ico", "assets/icon.ico", "-o", "cmd/smena/rsrc_windows_amd64.syso")
	run("windows/amd64", "vet", "-buildvcs=false", "./cmd/smena")
	run("windows/amd64", "build", "-buildvcs=false", "-trimpath", "-ldflags=-s -w -H=windowsgui", "-o", "dist/Smena.exe", "./cmd/smena")
	module, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "github.com/jchv/go-webview2").Output()
	check(err)
	dll := filepath.Join(strings.TrimSpace(string(module)), "webviewloader", "sdk", "x64", "WebView2Loader.dll")
	file, err := os.Create("dist/Smena-Windows-x64.zip")
	check(err)
	archive := zip.NewWriter(file)
	add(archive, "dist/Smena.exe", "Smena.exe")
	add(archive, dll, "WebView2Loader.dll")
	add(archive, "START.txt", "START.txt")
	files, err := filepath.Glob("licenses/*")
	check(err)
	for _, file := range files {
		add(archive, file, filepath.ToSlash(file))
	}
	check(archive.Close())
	check(file.Close())
	fmt.Println("Ready: dist/Smena-Windows-x64.zip")
}
