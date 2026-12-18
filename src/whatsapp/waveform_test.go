package whatsapp

import (
	"bytes"
	"encoding/json"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"testing"
)

func TestPlaybackEnvelope(t *testing.T) {
	m := &e2e.Message{AudioMessage: &e2e.AudioMessage{}}
	row := object{}
	mediaFields(m, row)
	if _, ok := row["waveform"]; ok {
		t.Fatal("Synthesized envelope for an absent waveform")
	}
	for _, n := range []int{1, 35, 64, 65, 4233} {
		peaks := make([]byte, n)
		peaks[0] = 4
		peaks[n-1] = 91
		m.AudioMessage.Waveform = peaks
		mediaFields(m, row)
		samples := row["waveform"].([]byte)
		if len(samples) > 64 || samples[len(samples)-1] != 91 {
			t.Fatalf("%d: first or last peak lost or payload too large", n)
		}
		if n <= 64 && !bytes.Equal(peaks, samples) {
			t.Fatal("Modified a normal envelope")
		}
		raw, err := json.Marshal(samples)
		if err != nil || len(raw) > 90 {
			t.Fatal("Oversized playback envelope")
		}
	}
}
