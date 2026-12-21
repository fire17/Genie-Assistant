//go:build ignore

// Fetch only the public, anonymous WhatsApp Web revision. Run intentionally
// before a release because the browser cannot fetch this metadata via CORS.
package main

import (
	"context"
	"log"
	"os"
	"time"

	wa "github.com/polymorfa/hypermeow"
)

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	revision, err := wa.GetLatestVersion(ctx, nil)
	if err != nil || revision == nil || revision.IsZero() {
		log.Fatal("Unable to refresh public client revision")
	}
	if err = os.WriteFile("../iphone/whatsapp/client-version", []byte(revision.String()+"\n"), 0644); err != nil {
		log.Fatal(err)
	}
}
