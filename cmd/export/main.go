// Command export bundles a standalone browser preview with no remote assets.
package main

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"os"
	"path/filepath"
	"runtime"
	"smena/internal/page"
	"strings"
)

func read(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		panic(err)
	}
	return string(b)
}
func main() {
	var buf bytes.Buffer
	writer, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	_, _ = writer.Write([]byte(read("dist/preview.wasm")))
	if err := writer.Close(); err != nil {
		panic(err)
	}
	lib := read(filepath.Join(runtime.GOROOT(), "lib", "wasm", "wasm_exec.js"))
	launch := strings.Replace(read("cmd/export/browser.js"), "WASM_BASE64", base64.StdEncoding.EncodeToString(buf.Bytes()), 1)
	if err := os.WriteFile("dist/Smena-preview.html", []byte(page.HTML(lib+"\n"+launch)), 0644); err != nil {
		panic(err)
	}
}
