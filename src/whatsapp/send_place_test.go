package whatsapp

import (
	"encoding/json"
	"math"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestStaticPlaceSharing(t *testing.T) {
	for _, mode := range []string{"ok", "zero", "missing", "north", "west", "nan", "infinite", "empty", "badLabel", "spoof", "unknown", "cancel", "changed", "expired", "uncertain"} {
		t.Run(mode, func(t *testing.T) {
			_, s := local(t)
			target := types.NewJID("111", types.GroupServer)
			if err := s.upsert(target, "Fixture", 1, 0, false); err != nil {
				t.Fatal(err)
			}
			// Fictional coordinates, names and recipient.
			r := request{Op: "reviewPlace", JID: target.String(), Place: &placeSpec{Lat: proto.Float64(-1.2345678912), Lon: proto.Float64(2.341234569), Name: "Test", Address: "Example"}}
			switch mode {
			case "missing":
				r.Place.Lat = nil
			case "north":
				*r.Place.Lat = 90.1
			case "west":
				*r.Place.Lon = -180.1
			case "nan":
				*r.Place.Lat = math.NaN()
			case "infinite":
				*r.Place.Lon = math.Inf(1)
			case "empty":
				r.Place = nil
			case "badLabel":
				r.Place.Name = "a\nb"
			case "spoof":
				r.Place.Address = "123\u202e"
			case "unknown":
				r.JID = "111@lid"
			case "zero":
				*r.Place.Lat = 0
				*r.Place.Lon = 0
				r.Place.Name = ""
				r.Place.Address = ""
			}
			review, err := s.reviewPlace(s.ctx, r)
			switch mode {
			case "missing", "north", "west", "nan", "infinite", "empty", "badLabel", "spoof", "unknown":
				if err == nil || review["id"] != nil {
					t.Fatal("invalid review", review)
				}
				return
			}
			if err != nil || review["jid"] != target.String() || review["recipient"] != "Fixture" {
				t.Fatal(review, err)
			}
			if mode != "zero" && review["coordinates"] != "-1.2345678912, 2.341234569" {
				t.Fatal("approval lost precision", review)
			}
			fake := &cardSender{}
			send := request{Op: "sendPlace", ID: review["id"].(string)}
			if _, err = s.sendPlace(s.ctx, send, fake); err == nil || fake.calls != 0 {
				t.Fatal("unapproved")
			}
			send.Phase = "confirmed"
			if mode == "changed" {
				s.db.Exec("UPDATE conversations SET name='Changed'")
			}
			if mode == "cancel" {
				s.placeShare.cancel(send.ID)
			}
			if mode == "expired" {
				s.placeShare.until = time.Now().Add(-time.Second)
			}
			if mode == "uncertain" {
				fake.uncertain = true
			}
			// Submitted coordinates can never override the approval snapshot.
			lat := *r.Place.Lat
			*r.Place.Lat = 42
			outcome, err := s.sendPlace(s.ctx, send, fake)
			if mode == "changed" || mode == "expired" || mode == "cancel" {
				if fake.calls != 0 {
					t.Fatal("stale approval")
				}
				return
			}
			if fake.calls != 1 || fake.to != target || err != nil {
				t.Fatal(outcome, err)
			}
			if _, err = s.sendPlace(s.ctx, send, fake); err == nil || fake.calls != 1 {
				t.Fatal("replayed")
			}
			if mode == "uncertain" {
				if outcome["error"] != "uncertain" {
					t.Fatal(outcome)
				}
				return
			}
			location := fake.sent.GetLocationMessage()
			if location == nil || location.GetIsLive() || location.GetURL() != "" || location.GetDegreesLatitude() != lat || location.GetDegreesLongitude() != *r.Place.Lon || location.GetName() != r.Place.Name || location.GetAddress() != r.Place.Address {
				t.Fatal("wrong place")
			}
			var raw []byte
			if err = s.db.QueryRow("SELECT media FROM messages WHERE kind='location' AND id='out'").Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var row sharedCard
			if json.Unmarshal(raw, &row) != nil || row.Place == nil || row.Place.Lat != lat || row.Place.Lon != *r.Place.Lon {
				t.Fatal("local cache")
			}
		})
	}
}
