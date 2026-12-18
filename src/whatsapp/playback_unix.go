//go:build !windows

package whatsapp

import "os"

func newNoteFile(dir string) (*os.File, error) {
	f, err := os.CreateTemp(dir, "genie-listen-*")
	if err != nil {
		return nil, err
	}
	if err = os.Remove(f.Name()); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}
