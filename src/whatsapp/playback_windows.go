package whatsapp

import (
	"crypto/rand"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
)

func newNoteFile(dir string) (*os.File, error) {
	path := filepath.Join(dir, "genie-listen-"+rand.Text())
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(name, windows.GENERIC_READ|windows.GENERIC_WRITE|windows.DELETE, 0, nil, windows.CREATE_NEW, windows.FILE_FLAG_DELETE_ON_CLOSE|windows.FILE_ATTRIBUTE_TEMPORARY, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), path), nil
}
