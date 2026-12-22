// Merge independent Info-ZIP archives using the standard library's raw-copy
// operation. No entry is decompressed or recompressed. The package is still
// unsigned here. zipalign and signing run on the completed APK as usual.
package main

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
)

func join(dst string, paths []string) (err error) {
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer func() {
		if e := out.Close(); err == nil {
			err = e
		}
	}()
	z := zip.NewWriter(out)
	seen := make(map[string]bool)
	for _, path := range paths {
		input, err := zip.OpenReader(path)
		if err != nil {
			return err
		}
		defer input.Close()
		for _, file := range input.File {
			if seen[file.Name] {
				return errors.New("duplicate package entry")
			}
			seen[file.Name] = true
			if err := z.Copy(file); err != nil {
				return err
			}
		}
	}
	return z.Close()
}

func main() {
	dir, err := os.Open("lib")
	if err != nil {
		os.Exit(1)
	}
	// Match zip -r's directory traversal order, including the explicit lib/ entry.
	entries, err := dir.ReadDir(-1)
	dir.Close()
	if err != nil || len(entries) != 4 {
		os.Exit(1)
	}
	paths := []string{"shards/root.apk"}
	for _, entry := range entries {
		if !entry.IsDir() {
			os.Exit(1)
		}
		paths = append(paths, filepath.Join("shards", entry.Name()+".apk"))
	}
	if join("shards/combined.apk", paths) != nil {
		os.Exit(1)
	}
}
