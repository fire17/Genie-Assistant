// A private, transport-bound QR grants a short-lived opportunity to pair.
// Save only its verifier in process memory. Neither scanning nor a challenge
// request approves a device or extends the lifetime of the invitation.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"strings"
	"time"
)

type quickInvitation struct {
	verifier                 [32]byte
	personal, browser, extra bool
}

// Mac sleep can pause a monotonic clock. Use the earlier deadline, and
// never extend the invitation in response to a wall clock adjustment.
func (m *mailbox) remaining(now time.Time) int64 {
	left := min(m.until.Sub(now), m.until.Round(0).Sub(now.Round(0)))
	if left <= 0 {
		return 0
	}
	return (left + time.Millisecond - 1).Milliseconds()
}

func (m *mailbox) issueQuick(personal, browser, extra bool) dict {
	if m.linkKey == nil || m.state.linked() != extra || len(m.state.Members) >= maxMembers ||
		m.state.ResetLink != "" || !m.state.Internet && (browser || m.server == nil) ||
		personal && (browser || extra) {
		return unavailable
	}
	m.cancelInvitation()
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		if !extra {
			m.stop()
		}
		return unavailable
	}
	return m.quickCode(token, personal, browser, extra)
}

func (m *mailbox) quickCode(token [32]byte, personal, browser, extra bool) dict {
	secret := hex.EncodeToString(token[:])
	m.quick = &quickInvitation{
		verifier: sha256.Sum256([]byte(secret)),
		personal: personal && m.key != nil && m.emptyProfile(),
		browser:  browser, extra: extra,
	}
	// Browser cameras consume raw text locally. No web URL, navigation,
	// online QR service or general-purpose browser handler is involved.
	if browser {
		return m.showCode("GENIE-MAC-V3 " + m.state.Address + " " + secret)
	}
	endpoint := m.state.Address
	if !m.state.Internet {
		endpoint = strings.ReplaceAll(endpoint, ":", "/") + "/" + hash(m.state.Cert)
	}
	code := "genie-mac://connect/v3/" + endpoint + "/" + secret
	if extra {
		code += "/extra"
	}
	return m.showCode(code)
}

// Keep the mailbox lock from proof validation through durable consumption.
// Browser and additional-device QRs are always directory-only. A native
// phone that already has another primary Mac can choose the same restriction
// on a primary invitation (flag 2). It never inherits account access.
func (m *mailbox) confirmQuick(digest string, body []byte, browser bool) bool {
	q := m.quick
	if q == nil || q.browser != browser || browser && !m.state.Internet ||
		m.state.linked() != q.extra || m.state.ResetLink != "" || m.state.position(digest) >= 0 ||
		m.pending != digest || m.pendingBrowser != browser || m.remaining(time.Now()) == 0 {
		return false
	}
	fields := bytes.SplitN(body, []byte{'\n'}, 4)
	if len(fields) != 4 || len(fields[0]) != 64 || len(fields[1]) != 6 || len(fields[2]) != 1 ||
		len(fields[3]) == 0 || len(fields[3]) > 160 || bytes.ContainsAny(fields[3], "\n\r") {
		return false
	}
	flag := fields[2][0]
	if flag < '0' || flag > '2' || (browser || q.extra) && flag != '0' {
		return false
	}
	proof := sha256.Sum256(fields[0])
	if subtle.ConstantTimeCompare(proof[:], q.verifier[:]) != 1 || string(fields[1]) != m.code {
		return false
	}
	return m.finishPair(digest, fields[3], browser, q.personal && flag == '1', browser || q.extra || flag == '2')
}
