// Compare the original compressed entry bytes, including the alignment pass.
package main

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
)

func read(file *zip.File) []byte {
	src, err := file.OpenRaw()
	if err != nil {
		panic(err)
	}
	b, err := io.ReadAll(src)
	if err != nil {
		panic(err)
	}
	return b
}
func main() {
	for i := 1; i < len(os.Args); i += 2 {
		a, err := zip.OpenReader(os.Args[i])
		if err != nil {
			panic(err)
		}
		b, err := zip.OpenReader(os.Args[i+1])
		if err != nil {
			panic(err)
		}
		if len(a.File) != len(b.File) {
			panic("entry count")
		}
		for j, x := range a.File {
			y := b.File[j]
			if x.Name != y.Name || x.Mode() != y.Mode() || !bytes.Equal(read(x), read(y)) {
				panic(x.Name)
			}
		}
		a.Close()
		b.Close()
	}
}
