package main

/*
#include <stdlib.h>
*/
import "C"
import (
	wa "genie/whatsapp"
	"sync"
	"unsafe"
)

var engine *wa.Engine
var once sync.Once

//export GenieWA
func GenieWA(path *C.char, pcm C.int, data unsafe.Pointer, size C.int, out *C.int) unsafe.Pointer {
	once.Do(func() { engine = wa.Open(C.GoString(path)) })
	input := C.GoBytes(data, size)
	var result []byte
	if pcm == 0 {
		result = engine.Request(input)
	} else {
		result = engine.PCM(input)
	}
	*out = C.int(len(result))
	return C.CBytes(result)
}
func main() {}
