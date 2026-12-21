//go:build js && wasm

// The worker owns the linked-device session. No local HTTP server, endpoint
// for untrusted callers, remote bridge, or exported pairing URL is needed.
package main

import (
	"encoding/base64"
	"encoding/json"
	wa "genie/whatsapp"
	"regexp"
	"syscall/js"

	"github.com/polymorfa/hypermeow/store"
	"rsc.io/qr"
)

var clientVersion string
var engine = wa.OpenBrowser("/")

func encoded(field string, data []byte) string {
	out, _ := json.Marshal(map[string]string{field: base64.StdEncoding.EncodeToString(data)})
	return string(out)
}

var alertTicket = regexp.MustCompile("^[0-9a-f]{32}$")

func dispatch(input string) string {
	if len(input) > 100000 {
		return "{\"error\":\"request\"}"
	}
	data := []byte(input)
	var req struct {
		Op    string
		Count int
		Phase string
	}
	if json.Unmarshal(data, &req) != nil || req.Op == "" {
		return "{\"error\":\"request\"}"
	}
	switch req.Op {
	case "browserPushKey", "browserPushRegister":
		return string(engine.BrowserPush(data))
	case "browserAlertPreview":
		return string(engine.BrowserAlertPreview(data))
	case "browserAlert":
		// Never expose the native notification action protocol to the browser.
		if req.Phase == "start" || req.Phase == "watch" || req.Phase == "disable" || alertTicket.MatchString(req.Phase) {
			return string(engine.Alerts([]byte(req.Phase)))
		}
		return "{\"error\":\"request\"}"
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
	// A push starts a single-purpose, short-lived instance. It never
	// installs the page request handler, pairing or notification actions.
	wake := js.Global().Get("genieWake")
	if wake.Type() == js.TypeObject {
		cancel := js.FuncOf(func(js.Value, []js.Value) any {
			go engine.CancelBrowserWake()
			return nil
		})
		wake.Set("cancel", cancel)
		defer cancel.Release()
		defer wake.Delete("cancel")
		wake.Set("result", string(engine.BrowserWake(wake.Get("binding").String(), wake.Get("budget").Int())))
		return
	}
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
