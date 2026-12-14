//go:build windows && amd64

package main

import (
	"bytes"
	"encoding/binary"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Test the same zip, MIME table, routing and decompression as the desktop build.
func TestEmbeddedStore(t *testing.T) {
	srv, err := startLocalServer(nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(srv.Close)
	client := &http.Client{Timeout: 8 * time.Second}
	get := func(url, mime string) []byte {
		t.Helper()
		res, err := client.Get(srv.baseURL + "/" + url)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != http.StatusOK || len(body) == 0 || !strings.HasPrefix(res.Header.Get("Content-Type"), mime) {
			t.Fatalf("%s: status %d, %d bytes, %s", url, res.StatusCode, len(body), res.Header.Get("Content-Type"))
		}
		return body
	}
	home := get("", "text/html")
	if !bytes.Contains(home, []byte("七夜异变")) {
		t.Fatal("outdated index.html")
	}
	for _, s := range []string{"nights", "boss", "model-bank", "shift-coop", "night-events"} {
		get("js/"+s+".js", "application/javascript")
	}
	get("assets/ui/shift.css", "text/css")
	count := 0
	for name := range srv.entries {
		if !strings.HasPrefix(name, "assets/models/") || !strings.HasSuffix(name, ".glb") {
			continue
		}
		body := get(name, "model/gltf-binary")
		if len(body) < 12 || string(body[:4]) != "glTF" || binary.LittleEndian.Uint32(body[4:]) != 2 || int(binary.LittleEndian.Uint32(body[8:])) != len(body) {
			t.Errorf("bad model %s", name)
		}
		count++
	}
	if count < 127 {
		t.Fatalf("incomplete store: %d models", count)
	}
	t.Logf("served %d complete GLBs through the embedded HTTP server", count)
}

// Optional end-to-end suite. No extra protocol, relay mock or changes to the production launcher.
func TestEmbeddedCrew(t *testing.T) {
	if os.Getenv("NS_EXE_CREW") != "1" {
		t.Skip("set NS_EXE_CREW=1 to launch Chromium profiles")
	}
	srv, err := startLocalServer(nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(srv.Close)
	cmd := exec.Command("node", filepath.Join("tools", "verify_crew.mjs"))
	cmd.Dir = filepath.Join("..", "..")
	cmd.Env = append(os.Environ(), "NS_VERIFY_ORIGIN="+srv.baseURL+"/")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err = cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
