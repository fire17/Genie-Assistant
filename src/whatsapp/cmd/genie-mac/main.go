// Private stdin/stdout bridge for the SwiftUI client. No web origin, ports
// or files can submit provider commands. Only the optional mailbox uses LAN.
package main

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image/jpeg"
	"io"
	"os"
	"path/filepath"
	"strings"

	wa "genie/whatsapp"
	"rsc.io/qr"
)

type input struct {
	Op, JID, Text, Before, Phase, ID, Transfer, Phone string
	Offset                                            int
	Bytes                                             []byte
}

func ask(engine *wa.MacEngine, body any) json.RawMessage {
	b, _ := json.Marshal(body)
	return engine.Request(b)
}
func provider(e *wa.MacEngine, in input) any {
	switch in.Op {
	case "network":
		switch in.Phase {
		case "down":
			e.NetworkAvailable(false)
		case "up", "wake":
			e.NetworkAvailable(true)
		default:
			return unavailable
		}
		return dict{}
	case "resolveCopy", "sendCopy":
		if in.Before != "" || in.Transfer != "" || in.Phone != "" || in.Phase != "" || in.Offset != 0 || in.Bytes != nil {
			return unavailable
		}
		return e.Copy(in.Op == "sendCopy", in.ID, in.JID, in.Text)
	case "self", "sendSelf":
		if in.JID != "" || in.Before != "" || in.Transfer != "" || in.Phone != "" || in.Phase != "" || in.Offset != 0 || in.Bytes != nil {
			return unavailable
		}
		return e.Self(in.Op == "sendSelf", in.ID, in.Text)
	case "state", "pair", "pairQR", "cancel", "logout", "list", "thread", "avatar", "preview", "send", "saveDraft", "retry":
		return ask(e, in)
	case "openAudio", "openVisual", "pollAudio", "closeAudio":
		return ask(e, in)
	case "readPhoto", "readClip":
		stream, mime := e.NoteStream(in.ID)
		clip := in.Op == "readClip"
		if stream == nil || !clip && !strings.HasPrefix(mime, "image/") || clip && !strings.HasPrefix(mime, "audio/") && !strings.HasPrefix(mime, "video/") {
			return unavailable
		}
		size, err := stream.Seek(0, io.SeekEnd)
		if err != nil || size < 1 || size > 16<<20 {
			return unavailable
		}
		if _, err = stream.Seek(0, io.SeekStart); err != nil {
			return unavailable
		}
		var photo bytes.Buffer
		if _, err = io.CopyBuffer(struct{ io.Writer }{&photo}, stream, make([]byte, 64<<10)); err != nil || int64(photo.Len()) != size {
			return unavailable
		}
		if clip {
			kind := "audio"
			if strings.HasPrefix(mime, "video/") {
				kind = "video"
			}
			if wa.MacClipMIME(kind, photo.Bytes()) != mime {
				return unavailable
			}
			return dict{"bytes": photo.Bytes(), "mime": mime}
		}
		return dict{"bytes": photo.Bytes()}
	case "qr":
		if link := e.PairURL(); link != "" {
			if code, err := qr.Encode(link, qr.M); err == nil {
				return dict{"qr": code.PNG()}
			}
		}
	case "photo":
		if !validJPEG(in.Bytes) || len(in.Transfer) != 36 {
			return unavailable
		}
		cfg, _ := jpeg.DecodeConfig(bytes.NewReader(in.Bytes))
		body := dict{"op": "uploadPart", "jid": in.JID, "transfer": in.Transfer, "size": len(in.Bytes), "mime": "image/jpeg", "width": cfg.Width, "height": cfg.Height, "filename": "Photo.jpg"}
		const chunk = 60 << 10
		for start := 0; start < len(in.Bytes); start += chunk {
			body["offset"] = start
			body["text"] = base64.StdEncoding.EncodeToString(in.Bytes[start:min(len(in.Bytes), start+chunk)])
			var result struct{ Staged bool }
			if json.Unmarshal(ask(e, body), &result) != nil || !result.Staged {
				body["op"] = "uploadCancel"
				ask(e, body)
				return unavailable
			}
		}
		body["op"] = "upload"
		body["text"] = in.Text
		delete(body, "offset")
		return ask(e, body)
	}
	return unavailable
}
func run(dir string, phone bool) {
	m := mailbox{file: filepath.Join(dir, "phone.json")}
	var engine *wa.MacEngine
	var mail gmail
	gmailMode := len(os.Args) == 2 && os.Args[1] == "--gmail"
	if gmailMode {
		defer mail.reset()
	} else if phone {
		defer func() { m.mu.Lock(); m.stop(); m.mu.Unlock() }()
	} else {
		engine = wa.OpenMac(filepath.Join(dir, "WhatsApp"))
		defer engine.Close()
	}
	scan := bufio.NewScanner(os.Stdin)
	scan.Buffer(make([]byte, 8192), 6<<20)
	out := json.NewEncoder(os.Stdout)
	for scan.Scan() {
		var in input
		var result any = unavailable
		if json.Unmarshal(scan.Bytes(), &in) == nil {
			if gmailMode {
				result = mail.command(in)
			} else if phone && (in.Op == "phone.frame" || in.Op == "phone.browserFrame") {
				result = m.remote(in)
			} else if phone && (in.Op == "phone.archiveList" || in.Op == "phone.archiveThread") {
				result = m.archiveRead(in)
			} else if phone && strings.HasPrefix(in.Op, "phone.") {
				result = m.workerCommand(in)
			} else if !phone {
				result = provider(engine, in)
			}
		}
		if out.Encode(result) != nil {
			return
		}
	}
}
func main() {
	home, err := os.UserConfigDir()
	if err != nil || home == "" {
		return
	}
	dir := filepath.Join(home, "Genie for Mac")
	if os.MkdirAll(dir, 0700) != nil {
		return
	}
	run(dir, len(os.Args) == 2 && os.Args[1] == "--phone")
}
