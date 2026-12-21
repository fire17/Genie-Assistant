//go:build js && wasm

// The worker owns the linked-device session. No local HTTP server, endpoint
// for untrusted callers, remote bridge, or exported pairing URL is needed.
package main

import (
	"encoding/base64"
	"encoding/json"
	wa "genie/whatsapp"
	"syscall/js"

	"github.com/polymorfa/hypermeow/store"
	"rsc.io/qr"
)

var clientVersion string
var engine = wa.Open("/")

func encoded(field string, data []byte) string {
	out, _ := json.Marshal(map[string]string{field: base64.StdEncoding.EncodeToString(data)})
	return string(out)
}

func dispatch(input string) string {
	if len(input) > 100000 {
		return "{\"error\":\"request\"}"
	}
	data := []byte(input)
	var req struct {
		Op    string
		Count int
	}
	if json.Unmarshal(data, &req) != nil || req.Op == "" {
		return "{\"error\":\"request\"}"
	}
	switch req.Op {
	case "qrImage":
		if link := engine.PairURL(); link != "" {
			if q, err := qr.Encode(link, qr.M); err == nil {
				return encoded("png", q.PNG())
			}
		}
		return "{\"error\":\"qrImage\"}"
	case "noteBytes":
		b := engine.NoteBytes(data)
		if b == nil {
			return "{\"error\":\"noteBytes\"}"
		}
		if req.Count == 0 {
			return string(b)
		}
		return encoded("data", b)
	case "dial", "dialGroup", "answer", "reject", "mute", "hangup", "reviewConference":
		return "{\"error\":\"unsupported\"}"
	default:
		return string(engine.Request(data))
	}
}

func main() {
	version, err := store.ParseVersion(clientVersion)
	if err != nil || version.IsZero() {
		return
	}
	store.SetWAVersion(version)
	js.Global().Set("genieRequest", js.FuncOf(func(_ js.Value, args []js.Value) any {
		input, resolve := args[0].String(), args[1]
		// Some operations wait for WhatsApp or the next pairing rotation.
		// Returning immediately keeps the browser event loop free.
		go func() { resolve.Invoke(dispatch(input)) }()
		return nil
	}))
	js.Global().Call("genieReady")
	select {}
}
