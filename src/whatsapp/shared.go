package whatsapp

import (
	"encoding/json"
	"math"
	"strings"
	"unicode"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

// Keep only what a received card displays. A vCard can contain arbitrary
// private notes and embedded data. Never follow URLs supplied by the sender.
type sharedContact struct {
	Name  string `json:"name"`
	Phone string `json:"phone,omitempty"`
}
type sharedPlace struct {
	Name    string  `json:"name"`
	Address string  `json:"address"`
	Lat     float64 `json:"lat"`
	Lon     float64 `json:"lon"`
}
type sharedCard struct {
	Contacts []sharedContact `json:"contacts,omitempty"`
	Place    *sharedPlace    `json:"place,omitempty"`
}

func (c sharedCard) valid(kind string) bool {
	if p := c.Place; p != nil {
		return kind == "location" && len(c.Contacts) == 0 && math.Abs(p.Lat) <= 90 && math.Abs(p.Lon) <= 180
	}
	if kind != "contact" || len(c.Contacts) == 0 {
		return false
	}
	for _, v := range c.Contacts {
		if v.Name == "" || v.Phone != "" && (!strings.HasPrefix(v.Phone, "+") || !number.MatchString(v.Phone[1:])) {
			return false
		}
	}
	return true
}
func cardText(src string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return -1
		}
		return r
	}, src))
}
func sharedNumbers(vcard string) []string {
	var phones []string
	seen := map[string]bool{}
	for _, line := range strings.Split(vcard, "\n") {
		header, val, ok := strings.Cut(strings.TrimSpace(line), ":")
		if !ok {
			continue
		}
		fields := strings.Split(header, ";")
		field := strings.ToUpper(fields[0])
		if field != "TEL" && !strings.HasSuffix(field, ".TEL") {
			continue
		}
		val = strings.TrimSpace(val)
		if strings.HasPrefix(strings.ToLower(val), "tel:") {
			val = val[4:]
		}
		val = strings.NewReplacer(" ", "", "-", "", "(", "", ")", "").Replace(val)
		if strings.HasPrefix(val, "+") {
			val = val[1:]
		} else {
			// Local-format numbers cannot be resolved without a country prefix.
			var account string
			for _, f := range fields[1:] {
				if k, v, ok := strings.Cut(f, "="); ok && strings.EqualFold(k, "waid") {
					account = v
				}
			}
			if !number.MatchString(val) || !strings.HasSuffix(account, val) {
				continue
			}
			val = account
		}
		if number.MatchString(val) && !seen[val] {
			phones = append(phones, "+"+val)
			seen[val] = true
		}
	}
	return phones
}
func sharePayload(m *e2e.Message, kind string) []byte {
	var c sharedCard
	add := func(x *e2e.ContactMessage) {
		if x == nil {
			return
		}
		name := first(cardText(x.GetDisplayName()), "Contact")
		phones := sharedNumbers(x.GetVcard())
		if len(phones) == 0 {
			c.Contacts = append(c.Contacts, sharedContact{Name: name})
		}
		for _, phone := range phones {
			c.Contacts = append(c.Contacts, sharedContact{Name: name, Phone: phone})
		}
	}
	if kind == "contact" {
		if x := m.GetContactMessage(); x != nil {
			add(x)
		} else {
			for _, x := range m.GetContactsArrayMessage().GetContacts() {
				add(x)
			}
		}
	} else if p := m.GetLocationMessage(); p != nil && !p.GetIsLive() && p.DegreesLatitude != nil && p.DegreesLongitude != nil {
		c.Place = &sharedPlace{cardText(p.GetName()), cardText(p.GetAddress()), p.GetDegreesLatitude(), p.GetDegreesLongitude()}
	}
	if !c.valid(kind) {
		return nil
	}
	raw, err := json.Marshal(c)
	if err != nil || len(raw) > maxEnvelope {
		return nil
	}
	return raw
}
