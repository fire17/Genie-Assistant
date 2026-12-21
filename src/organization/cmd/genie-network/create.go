package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"time"

	org "genie/organization"
)

// Bootstrap binds one device by its leaf fingerprint. It does not install
// trust anchors. Serve verifies the client chain against the configured CA.
func ownerFingerprint(data []byte, now time.Time) string {
	data = bytes.TrimSpace(data)
	block, rest := pem.Decode(data)
	if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 || len(rest) != 0 ||
		!bytes.HasPrefix(data, []byte("-----BEGIN CERTIFICATE-----")) || bytes.Count(data, []byte("-----BEGIN ")) != 1 {
		return ""
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil || cert.IsCA || now.Before(cert.NotBefore) || !now.Before(cert.NotAfter) ||
		len(cert.UnhandledCriticalExtensions) > 0 || !slices.Contains(cert.ExtKeyUsage, x509.ExtKeyUsageClientAuth) ||
		cert.KeyUsage != 0 && cert.KeyUsage&x509.KeyUsageDigitalSignature == 0 {
		return ""
	}
	sum := sha256.Sum256(cert.Raw)
	return hex.EncodeToString(sum[:])
}

func create(dir, mode, network, owner string) error {
	now := time.Now()
	fp := ownerFingerprint(readFile(owner, false), now)
	if fp == "" {
		return errors.New("a single current client authentication certificate is required")
	}
	doc := org.Document{
		Schema: 1, Revision: 1, Network: network, Mode: mode, Owner: "owner",
		Members:   map[string]org.Member{"owner": {Devices: []string{fp}}},
		Spaces:    map[string]org.Space{"root": {LocalOnly: true}},
		Resources: map[string]org.Resource{"welcome": {Space: "root", Class: "internal"}},
	}
	switch mode {
	case "managed":
		doc.Expires = now.Add(30 * 24 * time.Hour).Unix()
		doc.Roles = map[string]org.Role{"reader": {Allow: []string{org.Read}, Classes: []string{"internal"}}}
	case "independent":
		doc.Roles = map[string]org.Role{"personal": {Allow: []string{org.Read, org.Export}, Classes: []string{"internal"}}}
		doc.Grants = []org.Grant{{Member: "owner", Space: "root", Role: "personal"}}
	default:
		return usage
	}
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return errors.New("cannot prepare policy")
	}
	data = append(data, '\n')
	if _, err := org.Parse(data); err != nil {
		return errors.New("invalid initial policy or network ID")
	}
	// Use the same path normalization as Init, including for relative paths.
	dir, err = filepath.Abs(dir)
	if err != nil || os.Mkdir(dir, 0700) != nil {
		return errors.New("network requires a new directory")
	}
	// Publish the revision guard last. A partial setup is unusable by serve.
	root, err := os.OpenRoot(dir)
	if err != nil {
		return errors.New("cannot open new directory")
	}
	defer root.Close()
	write := func(name string, body []byte) error {
		f, err := root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return err
		}
		if _, err = f.Write(body); err == nil {
			err = f.Sync()
		}
		return errors.Join(err, f.Close())
	}
	if write("text-welcome", []byte("Welcome to Genie. This is a sample document for testing network access.\n")) != nil ||
		write("policy.json", data) != nil || org.Init(dir) != nil {
		return errors.New("network setup incomplete. Inspect the new directory before retrying")
	}
	return nil
}
