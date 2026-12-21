// The desktop process serves only its bundled UI, only on loopback. An
// unpredictable launch capability is delivered in a URL fragment. No pairing
// code, access credential or chat can be requested from a public web origin.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	wa "genie/whatsapp"
	"github.com/coder/websocket"
	"rsc.io/qr"
)

//go:embed desktop.js
var bridge []byte

const (
	peerModule = "/device/irohman_web.js"
	peerWasm   = "/device/irohman_web_bg.wasm"
)

func desktopPage(page []byte, addr string) []byte {
	// The desktop also serves private downloads. Only the bundled module is
	// executable, even if the public preview accepts all same-origin scripts.
	// Iroh's built-in relay hostnames end in a DNS root dot.
	for name, sources := range map[string]string{
		"script-src":  "'unsafe-inline' 'wasm-unsafe-eval' http://" + addr + peerModule,
		"connect-src": "'self' ws://" + addr + "/audio https://api.open-meteo.com https://geocoding-api.open-meteo.com https://api.github.com/users/ https://dns.iroh.link/pkarr/ https://*.relay.n0.iroh.link. wss://*.relay.n0.iroh.link.",
	} {
		before, rest, found := bytes.Cut(page, []byte(name+" "))
		_, after, end := bytes.Cut(rest, []byte(";"))
		if !found || !end {
			panic("Missing Genie Chat content policy")
		}
		page = bytes.Join([][]byte{before, []byte(name + " " + sources + ";"), after}, nil)
	}
	return bytes.Replace(page, []byte("<script>"), append([]byte("<script>"), bridge...), 1)
}

type host struct {
	engine      *wa.Engine
	page        []byte
	assets      *os.Root
	peers       *os.Root
	addr, token string
	seen        atomic.Int64
}

func (h *host) accepts(token string) bool {
	return subtle.ConstantTimeCompare([]byte(h.token), []byte(token)) == 1
}
func (h *host) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	if r.Host != h.addr {
		w.WriteHeader(403)
		return
	}
	if r.Method == "GET" && r.URL.Path == "/" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(h.page)
		return
	}
	// Dynamic imports and the module's WASM fetch cannot send the bridge
	// capability. Only serve these two public files to the local page.
	if r.Method == "GET" && (r.URL.Path == peerModule || r.URL.Path == peerWasm) {
		origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
		if (origin == "" && site == "") || (origin != "" && origin != "http://"+h.addr) || (site != "" && site != "same-origin") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		file, err := h.assets.Open(r.URL.Path[1:])
		if err != nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		defer file.Close()
		if r.URL.Path == peerWasm {
			w.Header().Set("Content-Type", "application/wasm")
		} else {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		}
		_, _ = io.Copy(w, file)
		return
	}
	// This URL only works after a user opens a verified document transfer.
	// Force a local file download even for text, never an inline document.
	if r.Method == "GET" && strings.HasPrefix(r.URL.Path, "/genie-document/") {
		origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
		if origin != "" && origin != "http://"+h.addr || site != "" && site != "same-origin" || r.Header.Get("Range") != "" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		stream, filename, size, closeStream := h.engine.DocumentStream(strings.TrimPrefix(r.URL.Path, "/genie-document/"))
		if stream == nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		defer closeStream()
		h.seen.Store(time.Now().Unix())
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		w.Header().Set("Content-Length", fmt.Sprint(size))
		_, _ = io.CopyN(w, stream, size)
		return
	}
	// The authenticated command bridge grants one random, temporary handle.
	// Native media controls make same-origin requests without custom headers.
	if (r.Method == "GET" || r.Method == "HEAD") && strings.HasPrefix(r.URL.Path, "/genie-audio/") {
		origin, site, dest := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site"), r.Header.Get("Sec-Fetch-Dest")
		if origin != "" && origin != "http://"+h.addr || site != "" && site != "same-origin" || dest != "" && dest != "audio" && dest != "image" && dest != "video" || strings.Contains(r.Header.Get("Range"), ",") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		stream, mime := h.engine.NoteStream(strings.TrimPrefix(r.URL.Path, "/genie-audio/"))
		if stream == nil || dest != "" && !strings.HasPrefix(mime, dest+"/") {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		h.seen.Store(time.Now().Unix())
		w.Header().Set("Content-Type", mime)
		http.ServeContent(w, r, "note", time.Time{}, stream)
		return
	}
	if r.Header.Get("Origin") != "http://"+h.addr {
		w.WriteHeader(403)
		return
	}
	if r.Method == "GET" && r.URL.Path == "/audio" {
		h.audio(w, r)
		return
	}
	if r.Method != "POST" || !h.accepts(r.Header.Get("X-Genie-Session")) {
		w.WriteHeader(403)
		return
	}
	switch r.URL.Path {
	case "/peer-storage":
		h.peerStorage(w, r)
		return
	case "/request":
	default:
		w.WriteHeader(http.StatusForbidden)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 100000))
	if err != nil {
		w.WriteHeader(400)
		return
	}
	h.seen.Store(time.Now().Unix())
	w.Header().Set("Content-Type", "application/json")
	// The local desktop needs pixels for the primary phone to scan.
	// Render them here so the raw link never goes to a QR service.
	var req struct{ Op string }
	if json.Unmarshal(data, &req) == nil && req.Op == "qrImage" {
		w.Header().Set("Cache-Control", "no-store")
		if link := h.engine.PairURL(); link != "" {
			if q, err := qr.Encode(link, qr.M); err == nil {
				json.NewEncoder(w).Encode(map[string]string{"png": base64.StdEncoding.EncodeToString(q.PNG())})
				return
			}
		}
		w.Write([]byte("{\"error\":\"qrImage\"}"))
		return
	}
	w.Write(h.engine.Request(data))
}
func (h *host) audio(w http.ResponseWriter, r *http.Request) {
	c, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(1920)
	next := func() (websocket.MessageType, []byte, error) {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		return c.Read(ctx)
	}
	_, token, err := next()
	if err != nil || !h.accepts(string(token)) {
		return
	}
	defer h.engine.Request([]byte("{\"op\":\"hangup\"}"))
	for {
		typ, data, err := next()
		if err != nil || typ != websocket.MessageBinary || len(data) != 1920 {
			return
		}
		if out := h.engine.PCM(data); len(out) > 0 {
			ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
			err = c.Write(ctx, websocket.MessageBinary, out)
			cancel()
			if err != nil {
				return
			}
		}
	}
}
func main() {
	exe, _ := os.Executable()
	base, _ := os.UserConfigDir()
	data := flag.String("data", filepath.Join(base, "Genie Chat", "WhatsApp"), "Private linked device directory")
	assets := filepath.Dir(exe)
	if runtime.GOOS == "darwin" && filepath.Base(assets) == "MacOS" {
		assets = filepath.Join(filepath.Dir(assets), "Resources")
	}
	flag.Parse()
	bundle, err := os.OpenRoot(assets)
	if err != nil {
		panic("Missing Genie Chat bundle")
	}
	defer bundle.Close()
	page, err := bundle.ReadFile("index.html")
	if err != nil {
		panic("Missing Genie Chat page")
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		panic("Cannot start local Genie Chat")
	}
	addr := ln.Addr().String()
	page = desktopPage(page, addr)
	key := make([]byte, 32)
	if _, err = rand.Read(key); err != nil {
		panic("Cannot start session")
	}
	h := &host{engine: wa.Open(*data), addr: addr, token: hex.EncodeToString(key), page: page, assets: bundle}
	defer h.engine.Close()
	h.peers, err = openPeerStorage(*data)
	if err == nil {
		defer h.peers.Close()
	}
	h.seen.Store(time.Now().Unix())
	srv := &http.Server{Handler: h, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 40 * time.Second, IdleTimeout: 35 * time.Second}
	go srv.Serve(ln)
	defer srv.Close()
	url := "http://" + addr + "/#" + h.token
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if cmd.Run() != nil {
		fmt.Fprintln(os.Stderr, "Could not open the default browser")
		return
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	for {
		select {
		case <-stop:
			return
		case <-time.After(20 * time.Second):
			if time.Now().Unix()-h.seen.Load() > 600 {
				return
			}
		}
	}
}
