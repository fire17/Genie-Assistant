package whatsapp

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image/jpeg"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

type previewFixture struct {
	offline          bool
	trace            []string
	thumbnail, photo []byte
	thumbErr         error
}

func (p *previewFixture) IsLoggedIn() bool { return !p.offline }
func (p *previewFixture) Download(ctx context.Context, m wa.DownloadableMessage) ([]byte, error) {
	if ctx.Value(mediaBudget{}) == nil {
		return nil, invalid
	}
	p.trace = append(p.trace, "photo")
	return p.photo, nil
}
func (p *previewFixture) DownloadMediaWithPath(ctx context.Context, path string, enc, digest, key []byte, kind wa.MediaType, media string, unverified bool) ([]byte, error) {
	if path != "/thumbnail" || len(enc) != 32 || len(digest) != 32 || len(key) != 32 || unverified || ctx.Value(mediaBudget{}) == nil {
		return nil, invalid
	}
	p.trace = append(p.trace, media)
	return p.thumbnail, p.thumbErr
}

func TestAudioAndCaptionPreviews(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("42", types.GroupServer)
	latest := func() object {
		t.Helper()
		out, err := s.list(request{})
		if err != nil || len(out["chats"].([]object)) != 1 {
			t.Fatal("missing preview", err)
		}
		return out["chats"].([]object)[0]
	}
	voice := sampleAudio()
	voice.AudioMessage.Seconds = proto.Uint32(10)
	voice.AudioMessage.Waveform = []byte{1, 2, 3}
	s.handle(sample(j, "voice", 1, voice))
	if row := latest(); row["kind"] != "audio" || row["seconds"] != uint32(10) || row["fileAudio"] != false ||
		row["incomingPlayed"] != nil || row["waveform"] != nil || row["media"] != nil {
		t.Fatal("unexpected note preview", row)
	}
	s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, IsFromMe: true},
		Type: types.ReceiptTypePlayedSelf, MessageIDs: []string{"voice"}, Timestamp: time.Unix(2, 0)})
	if latest()["incomingPlayed"] != true {
		t.Fatal("missing played marker")
	}
	track := sampleAudio()
	track.AudioMessage.PTT = proto.Bool(false)
	s.handle(sample(j, "track", 3, track))
	if row := latest(); row["kind"] != "audio" || row["fileAudio"] != true || row["incomingPlayed"] != nil {
		t.Fatal("music preview confused with voice", row)
	}
	s.handle(sample(j, "a", 4, quoteSample("voice", "", voice)))
	s.handle(sample(j, "b", 5, quoteSample("track", "", track)))
	rows := messagesByID(t, s, j)
	if r := rows["a"]; r["replyKind"] != "audio" || r["replySeconds"] != uint32(10) || r["replyFileAudio"] != false ||
		r["seconds"] != nil || r["waveform"] != nil || rows["b"]["replyFileAudio"] != true {
		t.Fatal("incorrect quote metadata", r, rows["b"])
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'voice',1)", j.String()); err != nil {
		t.Fatal(err)
	}
	if r := messagesByID(t, s, j)["a"]; r["replyBlocked"] != true || r["replyKind"] != nil || r["replySeconds"] != nil || r["replyFileAudio"] != nil {
		t.Fatal("hidden quote exposed metadata", r)
	}
	const caption = "*formatted* _photo_"
	s.handle(sample(j, "photo", 6, &e2e.Message{ImageMessage: &e2e.ImageMessage{Caption: proto.String(caption)}}))
	if row := latest(); row["kind"] != "photo" || row["text"] != caption || row["seconds"] != nil || row["fileAudio"] != nil {
		t.Fatal("wrong caption preview", row)
	}
}

func TestPrivateAndOversizedAudioPreviews(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("42", types.GroupServer)
	note := sampleAudio()
	note.AudioMessage.Waveform = make([]byte, maxPreviewAudioEnvelope)
	s.handle(sample(j, "note", 1, note))
	check := func(kind string) {
		t.Helper()
		out, err := s.list(request{})
		if err != nil {
			t.Fatal(err)
		}
		if r := out["chats"].([]object)[0]; r["kind"] != kind || r["seconds"] != nil || r["fileAudio"] != nil || r["incomingPlayed"] != nil {
			t.Fatal("disclosed metadata", r)
		}
	}
	check("audio")
	// An older installation may have persisted a restricted audio envelope
	// as ordinary audio. A reply to it must be blocked just like the note.
	note.AudioMessage.Waveform = nil
	reference := quoteSample("note", "", note)
	private := sampleAudio()
	private.AudioMessage.ViewOnce = proto.Bool(true)
	raw, err := proto.Marshal(private)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("UPDATE messages SET media=? WHERE jid=? AND id='note'", raw, j.String()); err != nil {
		t.Fatal(err)
	}
	check("once")
	s.handle(sample(j, "reply", 2, reference))
	if r := messagesByID(t, s, j)["reply"]; r["replyBlocked"] != true || r["reply"] != nil || r["replyKind"] != nil || r["replySeconds"] != nil || r["replyFileAudio"] != nil {
		t.Fatal("private quote disclosed", r)
	}
}

func TestPreviewFallbacks(t *testing.T) {
	thumb := syntheticAvatar(t, 96)
	ctx := t.Context()
	creds := make([]byte, 32)
	ref := proto.String("/thumbnail")
	photo := &e2e.ImageMessage{DirectPath: proto.String("/photo"), FileLength: proto.Uint64(8192), ThumbnailDirectPath: ref, ThumbnailSHA256: creds, ThumbnailEncSHA256: creds, MediaKey: creds}
	clip := &e2e.VideoMessage{DirectPath: proto.String("/video"), FileLength: proto.Uint64(2048), ThumbnailDirectPath: ref, ThumbnailSHA256: creds, ThumbnailEncSHA256: creds, MediaKey: creds}
	p, v := &e2e.Message{ImageMessage: photo}, &e2e.Message{VideoMessage: clip}
	c := &previewFixture{thumbnail: thumb, photo: syntheticAvatar(t, 1200)}
	for _, m := range []*e2e.Message{p, v} {
		if got := makePreview(ctx, c, m); got["source"] != "thumbnail" || got["mime"] != "image/jpeg" || !bytes.Equal(got["bytes"].([]byte), thumb) {
			t.Fatal("separate thumbnail")
		}
	}
	if strings.Join(c.trace, ",") != "thumbnail-image,thumbnail-video" {
		t.Fatal(c.trace)
	}
	c.thumbErr = wa.ErrMediaDownloadFailedWith410
	photo.JPEGThumbnail = []byte("bad data")
	out := makePreview(ctx, c, p)
	if out["source"] != "photo" {
		t.Fatal("expected local resize")
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(out["bytes"].([]byte)))
	if err != nil || cfg.Width != 640 || cfg.Height != 640 {
		t.Fatal("wrong photo dimensions")
	}
	got := makePreview(ctx, c, v)
	if got["status"] != "expired" || got["canFrame"] != true || got["bytes"] != nil {
		t.Fatal(got)
	}
	clip.FileLength = proto.Uint64(fullMediaLimit + 1)
	if got = makePreview(ctx, c, v); got["canFrame"] != nil || got["status"] != "too_large" {
		t.Fatal(got)
	}
	photo.FileLength = proto.Uint64(maxPhotoBytes + 1)
	if got = makePreview(ctx, c, p); got["bytes"] != nil || got["status"] != "too_large" {
		t.Fatal(got)
	}
	if strings.Join(c.trace, ",") != "thumbnail-image,thumbnail-video,thumbnail-image,photo,thumbnail-video,thumbnail-video,thumbnail-image" {
		t.Fatal("automatic full clip or large photo fetch")
	}
	c.offline = true
	if makePreview(ctx, c, p)["status"] != "offline" {
		t.Fatal("network miss cannot be retried")
	}
	clip.JPEGThumbnail = thumb
	if makePreview(ctx, c, v)["source"] != "embedded" {
		t.Fatal("blocked local data offline")
	}
}

func TestVisualOriginalSize(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	thumb := syntheticAvatar(t, 48)
	fixtures := []struct {
		id   string
		msg  *e2e.Message
		size any
	}{
		{"photo", &e2e.Message{ImageMessage: &e2e.ImageMessage{FileLength: proto.Uint64(123456), JPEGThumbnail: thumb}}, uint64(123456)},
		{"large", &e2e.Message{VideoMessage: &e2e.VideoMessage{FileLength: proto.Uint64(5<<30 + 1), JPEGThumbnail: thumb}}, uint64(5<<30 + 1)},
		{"unknown", &e2e.Message{VideoMessage: &e2e.VideoMessage{JPEGThumbnail: thumb}}, nil},
		{"unsafe", &e2e.Message{ImageMessage: &e2e.ImageMessage{FileLength: proto.Uint64(1 << 53)}}, nil},
		{"once", &e2e.Message{VideoMessage: &e2e.VideoMessage{FileLength: proto.Uint64(45000), ViewOnce: proto.Bool(true)}}, nil},
		{"ephemeral", &e2e.Message{ImageMessage: &e2e.ImageMessage{FileLength: proto.Uint64(45000), ContextInfo: &e2e.ContextInfo{Expiration: proto.Uint32(60)}}}, nil},
		{"audio", &e2e.Message{AudioMessage: &e2e.AudioMessage{FileLength: proto.Uint64(45000)}}, nil},
		{"sticker", &e2e.Message{StickerMessage: &e2e.StickerMessage{FileLength: proto.Uint64(45000)}}, nil},
	}
	for i, f := range fixtures {
		s.handle(sample(j, f.id, int64(i+1), f.msg))
	}
	rows := messagesByID(t, s, j)
	for _, f := range fixtures {
		if row := rows[f.id]; row == nil || row["size"] != f.size {
			t.Errorf("%s size = %v, want %v", f.id, row["size"], f.size)
		}
	}
}

func TestBoundMediaRead(t *testing.T) {
	for _, size := range []int64{-1, 1200} {
		tr := mediaTransport{avatarTransport(func(r *http.Request) *http.Response {
			return &http.Response{StatusCode: 200, ContentLength: size, Body: io.NopCloser(bytes.NewReader(make([]byte, 1200)))}
		})}
		req, _ := http.NewRequestWithContext(withMediaLimit(t.Context(), 200), "GET", "https://fixture.invalid", nil)
		res, err := tr.RoundTrip(req)
		if size > 0 {
			if err == nil {
				t.Fatal("declared payload over budget")
			}
		} else {
			if err != nil {
				t.Fatal(err)
			}
			b, _ := io.ReadAll(res.Body)
			res.Body.Close()
			if len(b) > 232 {
				t.Fatal("unbounded media read")
			}
		}
		req = req.WithContext(t.Context())
		res, err = tr.RoundTrip(req)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if len(b) != 1200 {
			t.Fatal("unrelated downloads changed")
		}
	}
}

// Exercise the app's JSON request and Android result shape, with a real
// serialized history envelope. No account, key, network or real chats.
func TestHistoryToBridge(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	j := types.NewJID("42", types.GroupServer)
	key := &waCommon.MessageKey{ID: proto.String("album-child"), Participant: proto.String("11@s.whatsapp.net")}
	b := syntheticAvatar(t, 64)
	quote := &e2e.ContextInfo{QuotedMessage: &e2e.Message{Conversation: proto.String("Hello 👋")}}
	video := &e2e.VideoMessage{ContextInfo: quote, JPEGThumbnail: b, Caption: proto.String("Clip"), Seconds: proto.Uint32(24)}
	item := &waWeb.WebMessageInfo{Key: key, Starred: proto.Bool(true), MessageTimestamp: proto.Uint64(10), Message: &e2e.Message{AssociatedChildMessage: &e2e.FutureProofMessage{Message: &e2e.Message{VideoMessage: video}}}}
	h := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{ID: proto.String(j.String()), Pinned: proto.Uint32(4), MuteEndTime: proto.Uint64(uint64(time.Now().Unix() + 10)), UnreadCount: proto.Uint32(1), ConversationTimestamp: proto.Uint64(10), Messages: []*waHistorySync.HistorySyncMsg{{Message: item}}}}}}
	if err := s.save(j.String(), key.GetID(), 10, false, "", "Clip", "video", nil, false); err != nil {
		t.Fatal(err)
	}
	video.JPEGThumbnail = nil
	item.Message.MessageContextInfo = albumContext()
	s.handle(h)
	item.Message.MessageContextInfo = nil
	before := messagesByID(t, s, j)[key.GetID()]["thumbRev"]
	video.JPEGThumbnail = b
	s.handle(h)
	video.JPEGThumbnail = nil
	s.handle(h)
	if before == messagesByID(t, s, j)[key.GetID()]["thumbRev"] {
		t.Fatal("failed to upgrade partial history")
	}
	s.reaction(j, key.GetID(), "", true, "🌴", 25)
	row := messagesByID(t, s, j)[key.GetID()]
	if row["album"] != "batch" || row["star"] != true || row["hasPeer"] != true || row["reply"] != "Hello 👋" || row["ownReaction"] != "🌴" || row["thumbRev"] == nil {
		t.Fatal(row)
	}
	req := request{JID: j.String(), ID: key.GetID(), Op: "preview"}
	in, _ := json.Marshal(map[string]string{"op": "preview", "jid": j.String(), "id": key.GetID()})
	var out object
	if json.Unmarshal(e.Request(in), &out) != nil || out["bytes"] != base64.StdEncoding.EncodeToString(b) || out["source"] != "embedded" {
		t.Fatal("bridge thumbnail")
	}
	if err := s.upsert(types.NewJID("99", types.DefaultUserServer), "newer", 100, 0, false); err != nil {
		t.Fatal(err)
	}
	list, err := s.list(request{})
	if err != nil {
		t.Fatal(err)
	}
	first := list["chats"].([]object)[0]
	if first["pinned"] != true || first["muted"] != true || first["unread"] != int64(1) || first["kind"] != "video" {
		t.Fatal(first)
	}
	if _, err = s.db.Exec("UPDATE post_flags SET hidden=1 WHERE jid=?", j.String()); err != nil {
		t.Fatal(err)
	}
	if len(messagesByID(t, s, j)) != 0 {
		t.Fatal("hidden item returned")
	}
	if _, err = s.preview(s.ctx, req); err == nil {
		t.Fatal("hidden preview")
	}
	if list, err = s.list(request{Text: "Clip"}); err != nil || len(list["chats"].([]object)) != 0 {
		t.Fatal("hidden in search")
	}
	if list, err = s.list(request{}); err != nil || list["chats"].([]object)[0]["text"] != "" || list["chats"].([]object)[0]["kind"] != "" {
		t.Fatal("hidden in list")
	}
}

func TestRecoverScoped(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("77", types.DefaultUserServer)
	if err := s.upsert(j, "", 100, 2, false); err != nil {
		t.Fatal(err)
	}
	q := request{JID: j.String(), ID: "legacy", Op: "recover"}
	if _, err := s.recoveryRequest(s.ctx, q); err == nil {
		t.Fatal("unknown message")
	}
	for _, kind := range []string{"once", "ephemeral", "masked", "deleted", "text", "photo"} {
		q.ID = kind
		if err := s.save(q.JID, q.ID, 100, false, "", "", kind, nil, false); err != nil {
			t.Fatal(err)
		}
		if _, err := s.recoveryRequest(s.ctx, q); err == nil {
			t.Fatal(kind)
		}
	}
	q.ID = "legacy"
	if err := s.save(q.JID, q.ID, 100, false, "", unavailable, "unavailable", nil, false); err != nil {
		t.Fatal(err)
	}
	msg, err := s.recoveryRequest(s.ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	key := msg.GetProtocolMessage().GetPeerDataOperationRequestMessage().GetPlaceholderMessageResendRequest()[0].GetMessageKey()
	if key.GetRemoteJID() != q.JID || key.GetID() != q.ID || key.GetFromMe() {
		t.Fatal("wrong lookup")
	}
	if out, err := s.recoverMessage(s.ctx, q); err != nil || out["status"] != "offline" {
		t.Fatal("offline")
	}
	fresh := sample(j, q.ID, 100, &e2e.Message{Conversation: proto.String("Recovered")})
	fresh.UnavailableRequestID = "fixture"
	s.handle(fresh)
	if messagesByID(t, s, j)[q.ID]["text"] != "Recovered" {
		t.Fatal("lost recovery")
	}
	list, _ := s.list(request{})
	if list["chats"].([]object)[0]["unread"] != int64(2) {
		t.Fatal("artificial unread")
	}
}

func TestRenewedMediaChangesOnlyLiveOriginal(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("42", types.DefaultUserServer)
	item := &e2e.Message{VideoMessage: &e2e.VideoMessage{MediaKey: make([]byte, 32), DirectPath: proto.String("/original")}}
	s.handle(sample(j, "sample", 100, item))
	q := request{JID: j.String(), ID: "sample"}
	if got, err := s.recoverMessage(s.ctx, q); err != nil || got["status"] != "offline" {
		t.Fatal("offline media retry")
	}
	before := messagesByID(t, s, j)[q.ID]["thumbRev"]
	for _, bad := range []string{"https://fixture.invalid", "//fixture.invalid", "/x#y", "/x\n"} {
		s.replaceMediaPath(q, item, bad)
	}
	old, err := s.storedMedia(s.ctx, q)
	if err != nil || old.VideoMessage.GetDirectPath() != "/original" {
		t.Fatal("unexpected direct path")
	}
	s.replaceMediaPath(q, old, "/renewed")
	fresh, err := s.storedMedia(s.ctx, q)
	if err != nil || fresh.VideoMessage.GetDirectPath() != "/renewed" || before == messagesByID(t, s, j)[q.ID]["thumbRev"] {
		t.Fatal("renewed path or cache revision missing")
	}
	s.revoke(q.JID, q.ID, 200)
	s.replaceMediaPath(q, fresh, "/stale")
	if _, err = s.storedMedia(s.ctx, q); err == nil {
		t.Fatal("retry resurrected revoked item")
	}
	if got, _ := s.recoverMessage(s.ctx, q); got["status"] != "missing" {
		t.Fatal("recovery allowed on revoked media")
	}
}
