package main

/*
#include <stdlib.h>
*/
import "C"
import (
	wa "genie/whatsapp"
	"strings"
	"sync"
	"unsafe"
)

var engine *wa.Engine
var once sync.Once

//export GenieWA
func GenieWA(path *C.char, channel C.int, data unsafe.Pointer, size C.int, out *C.int) unsafe.Pointer {
	once.Do(func() { engine = wa.Open(C.GoString(path)) })
	input := C.GoBytes(data, size)
	var result []byte
	switch channel {
	case 0:
		result = engine.Request(input)
	case 1:
		result = engine.PCM(input)
	case 2:
		result = []byte(engine.PairURL())
	case 3:
		result = []byte(engine.CodeHandoff())
	case 4:
		// Native-only, after the intent has launched. Never send the QR to JS.
		if link, phone, ok := strings.Cut(string(input), "\n"); ok {
			engine.QRLaunched(link, phone)
		}
	}
	*out = C.int(len(result))
	return C.CBytes(result)
}
func main() {}
