package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	org "genie/organization"
)

func TestCreateNetwork(t *testing.T) {
	_, _, _, device := identities(t)
	dir := t.TempDir()
	owner := filepath.Join(dir, "device.pem")
	der := device.Certificate[0]
	sum := sha256.Sum256(der)
	leaf := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	if err := os.WriteFile(owner, leaf, 0600); err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"independent", "managed"} {
		t.Run(mode, func(t *testing.T) {
			path := filepath.Join(dir, mode)
			args := []string{"create", "-dir", path, "-mode", mode, "-network", "demo", "-owner-cert", owner}
			var status bytes.Buffer
			start := time.Now().Unix()
			if err := run(args, &status); err != nil {
				t.Fatal(err)
			}
			end := time.Now().Unix()
			if err := run(args, io.Discard); err == nil {
				t.Fatal("overwrote existing directory")
			}
			entries, err := os.ReadDir(path)
			if err != nil || len(entries) != 3 {
				t.Fatal("unexpected network files")
			}
			var data []byte
			for _, name := range []string{"", "text-welcome", "policy.json", "control.json"} {
				filename := filepath.Join(path, name)
				info, err := os.Lstat(filename)
				if err != nil || info.Mode().Perm()&0077 != 0 {
					t.Fatal("missing or non-private files")
				}
				if name == "" {
					continue
				}
				b, err := os.ReadFile(filename)
				if err != nil || len(b) == 0 || bytes.Contains(b, der) || bytes.Contains(b, []byte("-----BEGIN")) {
					t.Fatal("unexpected bootstrap data")
				}
				if name == "policy.json" {
					data = b
				}
			}
			g, err := org.Open(path)
			if err != nil {
				t.Fatal("invalid revision guard")
			}
			if err := g.Close(); err != nil {
				t.Fatal(err)
			}
			p, err := org.Parse(data)
			if err != nil {
				t.Fatal(err)
			}
			var doc org.Document
			if json.Unmarshal(data, &doc) != nil || doc.Network != "demo" || doc.Mode != mode || doc.Revision != 1 || doc.Owner != "owner" ||
				len(doc.Members) != 1 || len(doc.Members["owner"].Devices) != 1 || doc.Members["owner"].Devices[0] != hex.EncodeToString(sum[:]) ||
				len(doc.Providers) > 0 || !doc.Spaces["root"].LocalOnly || doc.Resources["welcome"] != (org.Resource{Space: "root", Class: "internal"}) {
				t.Fatal("incorrect initial policy")
			}
			if strings.Contains(status.String(), owner) || strings.Contains(status.String(), hex.EncodeToString(sum[:])) || strings.Contains(status.String(), "CERTIFICATE") {
				t.Fatal("revealed owner certificate information")
			}
			q := org.Request{Network: "demo", Member: "owner", Space: "root", Class: "internal"}
			for _, action := range []string{org.Read, org.Export, org.Local, org.External, org.Workflow} {
				q.Action = action
				want := mode == "independent" && (action == org.Read || action == org.Export)
				if p.Access(q, time.Now()).Allowed != want {
					t.Fatalf("unexpected default for %s", action)
				}
			}
			if mode == "independent" {
				if doc.Expires != 0 || len(doc.Grants) != 1 {
					t.Fatal("unexpected independent defaults")
				}
				return
			}
			const validity = 30 * 24 * 3600
			if doc.Expires < start+validity || doc.Expires > end+validity || len(doc.Grants) != 0 {
				t.Fatal("unexpected managed defaults")
			}
			doc.Revision++
			doc.Grants = []org.Grant{{Member: "owner", Space: "root", Role: "reader"}}
			data, err = json.Marshal(doc)
			if err != nil {
				t.Fatal(err)
			}
			p, err = org.Parse(data)
			if err != nil {
				t.Fatal(err)
			}
			q.Action = org.Read
			if !p.Access(q, time.Now()).Allowed {
				t.Fatal("explicit managed reader grant failed")
			}
			q.Action = org.Export
			if p.Access(q, time.Now()).Allowed {
				t.Fatal("reader could export")
			}
		})
	}
}

func TestCreateRejectsInvalidInput(t *testing.T) {
	server, key, ca, device := identities(t)
	dir := t.TempDir()
	path := filepath.Join(dir, "new")
	leaf := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: device.Certificate[0]})
	cert, err := x509.ParseCertificate(device.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	if ownerFingerprint(leaf, cert.NotBefore.Add(-time.Second)) != "" || ownerFingerprint(leaf, cert.NotAfter) != "" {
		t.Fatal("accepted outside certificate lifetime")
	}
	args := func(network, owner string) []string {
		return []string{"create", "-dir", path, "-mode", "managed", "-network", network, "-owner-cert", owner}
	}
	bundle := filepath.Join(dir, "bundle")
	if err := os.WriteFile(bundle, bytes.Repeat(leaf, 2), 0600); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{server, key, ca, bundle} {
		if err := run(args("demo", file), io.Discard); err == nil {
			t.Fatal("accepted invalid owner certificate")
		}
	}
	if err := os.WriteFile(bundle, leaf, 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(args("bad/id", bundle), io.Discard); err == nil {
		t.Fatal("accepted invalid network ID")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("failed validation created network state")
	}
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	if err := run(args("demo", bundle), io.Discard); err == nil {
		t.Fatal("accepted empty existing directory")
	}
}
