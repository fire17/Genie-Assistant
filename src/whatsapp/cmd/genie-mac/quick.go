// Quick pairing is only for a fresh native Iroh primary. The QR carries a
// one-time secret. Only its verifier lives in the mailbox until expiry.
package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"time"
)

type quickInvitation struct {
	verifier [32]byte
	personal bool
}

func (m *mailbox) quickCode(token [32]byte, personal bool) dict {
	secret := hex.EncodeToString(token[:])
	m.quick = &quickInvitation{
		verifier: sha256.Sum256([]byte(secret)),
		personal: personal && m.key != nil && m.emptyProfile(),
	}
	return m.showCode("genie-mac://connect/v3/" + m.state.Address + "/" + secret)
}

// Only remote's native frame dispatch enters here. Keep the lock from
// validating the candidate through the durable single-use commit.
func (m *mailbox) confirmQuick(digest string, body []byte) bool {
	q := m.quick
	if q == nil || !m.state.Internet || m.state.linked() || m.pending != digest || m.pendingBrowser || !time.Now().Before(m.until) {
		return false
	}
	fields := bytes.SplitN(body, []byte{'\n'}, 4)
	if len(fields) != 4 || len(fields[0]) != 64 || len(fields[1]) != 6 || len(fields[2]) != 1 ||
		(fields[2][0] != '0' && fields[2][0] != '1') || len(fields[3]) == 0 || len(fields[3]) > 160 || bytes.ContainsAny(fields[3], "\n\r") {
		return false
	}
	proof := sha256.Sum256(fields[0])
	if subtle.ConstantTimeCompare(proof[:], q.verifier[:]) != 1 || string(fields[1]) != m.code {
		return false
	}
	return m.finishPair(digest, fields[3], false, q.personal && fields[2][0] == '1')
}
