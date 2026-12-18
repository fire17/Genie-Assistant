package whatsapp

import (
	"context"
	"crypto/rand"
	"math"
	"strconv"
	"sync"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

// Use pointers at the bridge boundary. An omitted coordinate must never
// turn into a plausible point on the equator or the prime meridian.
type placeSpec struct {
	Lat, Lon      *float64
	Name, Address string
}
type placeReview struct {
	sync.Mutex
	ticket, recipient string
	to                types.JID
	until             time.Time
	value             sharedPlace
	busy              bool
}

func (p *placeReview) cancel(ticket string) {
	p.Lock()
	defer p.Unlock()
	if p.ticket == ticket {
		p.ticket, p.recipient, p.to, p.value = "", "", types.JID{}, sharedPlace{}
	}
}
func (s *session) reviewPlace(ctx context.Context, r request) (object, error) {
	p := r.Place
	if p == nil || p.Lat == nil || p.Lon == nil || math.IsNaN(*p.Lat) || math.IsNaN(*p.Lon) || math.Abs(*p.Lat) > 90 || math.Abs(*p.Lon) > 180 ||
		cardText(p.Name) != p.Name || cardText(p.Address) != p.Address || len(p.Name)+len(p.Address) > 65536 {
		return nil, invalid
	}
	to, err := types.ParseJID(r.JID)
	if err != nil || !supported(to) || to.ToNonAD().String() != r.JID || !forwardJID.MatchString(r.JID) {
		return nil, invalid
	}
	var recipient string
	if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", r.JID).Scan(&recipient) != nil {
		return nil, invalid
	}
	review := &s.placeShare
	review.Lock()
	defer review.Unlock()
	if review.busy {
		return object{"error": "busy"}, nil
	}
	ticket := rand.Text()
	const ttl = 5 * time.Minute
	review.ticket, review.recipient, review.to, review.until = ticket, recipient, to, time.Now().Add(ttl)
	review.value = sharedPlace{Name: p.Name, Address: p.Address, Lat: *p.Lat, Lon: *p.Lon}
	time.AfterFunc(ttl, func() { review.cancel(ticket) })
	decimal := func(n float64) string { return strconv.FormatFloat(n, 'f', -1, 64) }
	return object{"id": ticket, "jid": r.JID, "recipient": cardText(recipient), "name": p.Name, "address": p.Address, "coordinates": decimal(*p.Lat) + ", " + decimal(*p.Lon)}, nil
}
func (s *session) sendPlace(ctx context.Context, r request, c contactSender) (object, error) {
	state := &s.placeShare
	state.Lock()
	if r.Phase != "confirmed" || r.ID == "" || state.ticket != r.ID || state.busy || time.Now().After(state.until) {
		state.Unlock()
		return nil, invalid
	}
	to, recipient, place := state.to, state.recipient, state.value
	state.ticket, state.recipient, state.to, state.value, state.busy = "", "", types.JID{}, sharedPlace{}, true
	state.Unlock()
	defer func() { state.Lock(); state.busy = false; state.Unlock() }()
	if !c.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	var current string
	if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", to.String()).Scan(&current) != nil || current != recipient {
		return object{"error": "changed"}, nil
	}
	// No map service, URLs, thumbnails or live location extensions.
	m := &e2e.Message{LocationMessage: &e2e.LocationMessage{DegreesLatitude: &place.Lat, DegreesLongitude: &place.Lon, Name: &place.Name, Address: &place.Address}}
	return s.sendShared(ctx, c, to, m)
}
