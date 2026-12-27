package main

/*
#include <stdlib.h>
*/
import "C"
import (
	"encoding/json"
	wa "genie/whatsapp"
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
	case 11:
		result = engine.VideoControl(input)
	case 12:
		result = engine.VideoFrame(input)
	case 13:
		result = []byte{engine.ActivityWake(len(input) == 1 && input[0] == 1)}
	case 9:
		result = engine.CallControl(input)
	case 19:
		result = engine.MacMedia(input)
	case 18:
		result = engine.MacPhoto(input)
	case 17:
		result = engine.MacReply(input)
	case 16:
		result = engine.MacSnapshot(input)
	case 15:
		if len(input) == 1 && input[0] <= 1 {
			engine.NetworkAvailable(input[0] == 1)
		}
	case 14:
		result = engine.RecordingFrame(input)
	case 10:
		result = engine.CallFrame(input)
	case 2:
		result = []byte(engine.PairURL())
	case 3:
		result = []byte(engine.CodeHandoff())
	case 8:
		result = engine.NoteBytes(input)
	case 7:
		result = engine.Alerts(input)
	case 4:
		// Atomic native-only snapshot, never part of a page callback.
		code, link := engine.CombinedHandoff()
		result, _ = json.Marshal(map[string]string{"code": code, "link": link})
	}
	*out = C.int(len(result))
	return C.CBytes(result)
}
func main() {}
