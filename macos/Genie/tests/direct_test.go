// Mounted in the Mac worker test package via direct.py, never built into the app.
package main

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
)

func TestAndroidDirect(t *testing.T) {
	for _, mode := range []string{"approved", "android-declines", "mac-declines", "bad-proof", "stale-digits", "cancel"} {
		t.Run(mode, func(t *testing.T) {
			p := personalSetup(t, true)
			token := p.quickStart(mode != "mac-declines")
			child := exec.CommandContext(t.Context(), "java", "-cp", os.Getenv("GENIE_DIRECT_TEST"), "io.akeyo.genie.qa.Direct")
			child.Stderr = os.Stderr
			writer, err := child.StdinPipe()
			if err != nil {
				t.Fatal(err)
			}
			reader, err := child.StdoutPipe()
			if err != nil {
				t.Fatal(err)
			}
			if err := child.Start(); err != nil {
				t.Fatal(err)
			}
			defer writer.Close()
			fmt.Fprintf(writer, "genie-mac://connect/v3/%s/%s\n%s\n", p.host, token, mode)
			lines := bufio.NewScanner(reader)
			requests, approvals := 0, 0
			for lines.Scan() {
				path, encoded, ok := strings.Cut(lines.Text(), ":")
				if !ok {
					t.Fatal("bad framing")
				}
				body, err := base64.StdEncoding.DecodeString(encoded)
				if err != nil {
					t.Fatal("bad body")
				}
				if path == "request" && len(body) == 0 {
					requests++
				} else if path == "confirm-v3" {
					approvals++
				} else {
					t.Fatal("unexpected packet")
				}
				result := p.m.remote(input{ID: p.host, JID: p.phone, Text: path, Op: "phone.frame", Bytes: body})
				packet := result["bytes"].([]byte)
				if approvals == 2 && string(packet) != "403\n" {
					t.Fatal("replay")
				}
				fmt.Fprintln(writer, base64.StdEncoding.EncodeToString(packet))
			}
			if err := lines.Err(); err != nil {
				t.Fatal(err)
			}
			if err := child.Wait(); err != nil {
				t.Fatal(err)
			}
			ok := mode == "approved" || mode == "android-declines" || mode == "mac-declines"
			s := p.m.command("phone.status", "", nil)
			if s["paired"] != ok || requests != 1 || s["personalPending"] != (mode == "approved") {
				t.Fatal("incorrect consent state")
			}
			if ok {
				if s["profile"] != "טלפון" || approvals != 2 {
					t.Fatal("wrong identity or replay count")
				}
				p.restart()
				if p.m.command("phone.status", "", nil)["paired"] != true {
					t.Fatal("restart")
				}
			}
		})
	}
}
