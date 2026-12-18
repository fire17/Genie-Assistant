//go:build !windows

package whatsapp

import "os"

// Unlink while open so cancellation, process death and successful delivery
// all release the spool without leaving a replayable note in the directory.
func newVoiceFile(dir string) (*os.File, error) {
	if dir == "" {
		return nil, invalid
	}
	f, err := os.CreateTemp(dir, "genie-note-*")
	if err != nil {
		return nil, err
	}
	if err = os.Remove(f.Name()); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}
