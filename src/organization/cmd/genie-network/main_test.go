package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func TestPolicyCommands(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "policy.json")
	initArgs := []string{"init", "-dir", dir}
	check := []string{"check", "-policy", path}
	var out bytes.Buffer
	for _, args := range [][]string{nil, {"unexpected"}, {"serve", "-dir", dir}, initArgs, check, {"check", "-private-flag"}} {
		if err := run(args, &out); err == nil || strings.Contains(err.Error(), dir) || strings.Contains(err.Error(), "-private-flag") {
			t.Fatal("missing, invalid or disclosing command error")
		}
	}
	if out.Len() != 0 {
		t.Fatal("unexpected command output")
	}
	data := []byte(`{"schema":1,"mode":"independent","network":"demo","revision":1,"owner":"owner","members":{"owner":{"devices":["` + strings.Repeat("a", 64) + `"]}},"spaces":{"root":{}}}`)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(check, &out); err != nil {
		t.Fatal(err)
	}
	if err := run(initArgs, &out); err != nil {
		t.Fatal(err)
	}
	if err := run(initArgs, &out); err == nil {
		t.Fatal("reinitialized existing network")
	}
	if err := os.WriteFile(path, append(data, 'X'), 0600); err != nil {
		t.Fatal(err)
	}
	if err := run(check, &out); err == nil {
		t.Fatal("accepted corrupt document")
	}
}

// No persistent fixtures. Use a temporary CA and separate server and client identities.
func identities(t *testing.T) (string, string, string, tls.Certificate) {
	t.Helper()
	dir := t.TempDir()
	write := func(name, kind string, data []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: kind, Bytes: data}), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	var ca *x509.Certificate
	var caKey ed25519.PrivateKey
	issue := func(serial int64, usage x509.ExtKeyUsage) (*x509.Certificate, ed25519.PrivateKey) {
		pub, key, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		tpl := &x509.Certificate{SerialNumber: big.NewInt(serial), NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), BasicConstraintsValid: true}
		if ca == nil {
			tpl.IsCA = true
			tpl.KeyUsage = x509.KeyUsageCertSign
			ca, caKey = tpl, key
		} else {
			tpl.KeyUsage = x509.KeyUsageDigitalSignature
			tpl.ExtKeyUsage = []x509.ExtKeyUsage{usage}
			tpl.IPAddresses = []net.IP{net.ParseIP("127.0.0.1")}
		}
		raw, err := x509.CreateCertificate(rand.Reader, tpl, ca, pub, caKey)
		if err != nil {
			t.Fatal(err)
		}
		cert, err := x509.ParseCertificate(raw)
		if err != nil {
			t.Fatal(err)
		}
		return cert, key
	}
	ca, caKey = issue(1, 0)
	host, hostKey := issue(2, x509.ExtKeyUsageServerAuth)
	device, clientKey := issue(3, x509.ExtKeyUsageClientAuth)
	key, err := x509.MarshalPKCS8PrivateKey(hostKey)
	if err != nil {
		t.Fatal(err)
	}
	return write("server", "CERTIFICATE", host.Raw), write("key", "PRIVATE KEY", key), write("ca", "CERTIFICATE", ca.Raw),
		tls.Certificate{Certificate: [][]byte{device.Raw}, PrivateKey: clientKey}
}

func TestMutualTLSAndSignals(t *testing.T) {
	cert, key, ca, device := identities(t)
	if _, err := credentials(cert, key, key); err == nil {
		t.Fatal("invalid CA")
	}
	if _, err := credentials(cert, key, cert); err == nil {
		t.Fatal("accepted a leaf as the client CA")
	}
	cfg, err := credentials(cert, key, ca)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(key, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := credentials(cert, key, ca); err == nil {
		t.Fatal("world-readable private key")
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	s := server(cfg, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.TLS == nil || r.TLS.Version != tls.VersionTLS13 || len(r.TLS.VerifiedChains) == 0 || r.ProtoMajor != 1 {
			t.Error("request without verified TLS 1.3 client")
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	if s.ReadHeaderTimeout <= 0 || s.IdleTimeout <= 0 || s.MaxHeaderBytes <= 0 || s.ReadTimeout <= 0 || s.WriteTimeout <= s.ReadTimeout+30*time.Second {
		t.Fatal("missing resource bound or model response headroom")
	}
	sig := make(chan os.Signal, 4)
	var log bytes.Buffer
	var reloads atomic.Int32
	done := make(chan error, 1)
	go func() {
		done <- serve(ln, s, sig, func() error {
			if reloads.Add(1) == 1 {
				return errors.New("synthetic-sensitive-path")
			}
			return nil
		}, &log)
	}()
	request := func(client tls.Certificate, version uint16) bool {
		conf := &tls.Config{RootCAs: cfg.ClientCAs, MaxVersion: version}
		if client.PrivateKey != nil {
			conf.Certificates = []tls.Certificate{client}
		}
		c := &http.Client{Transport: &http.Transport{TLSClientConfig: conf, DisableKeepAlives: true}, Timeout: 3 * time.Second}
		resp, err := c.Get("https://" + ln.Addr().String())
		if err != nil {
			return false
		}
		defer resp.Body.Close()
		return resp.StatusCode == http.StatusNoContent
	}
	_, _, _, stranger := identities(t)
	if !request(device, tls.VersionTLS13) || request(device, tls.VersionTLS12) || request(stranger, tls.VersionTLS13) || request(tls.Certificate{}, tls.VersionTLS13) {
		t.Fatal("mutual TLS boundary failed")
	}
	sig <- syscall.SIGHUP
	sig <- syscall.SIGHUP
	sig <- syscall.SIGTERM
	select {
	case err := <-done:
		if err != nil || reloads.Load() != 2 || !strings.Contains(log.String(), "Network unavailable") || strings.Contains(log.String(), "synthetic-sensitive-path") {
			t.Fatal("reload, privacy or shutdown failure")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("shutdown timeout")
	}
}

func TestConnectionBound(t *testing.T) {
	raw, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	ln := boundedListener{raw, make(chan struct{}, 1)}
	dial := func() net.Conn {
		c, err := net.DialTimeout("tcp", raw.Addr().String(), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		return c
	}
	dial()
	first, err := ln.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	extra := dial()
	next := make(chan net.Conn, 1)
	go func() {
		c, _ := ln.Accept()
		next <- c
	}()
	extra.SetReadDeadline(time.Now().Add(2 * time.Second))
	if _, err := extra.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
		t.Fatal("over-limit connection was not closed")
	}
	first.Close()
	dial()
	select {
	case c := <-next:
		if c == nil {
			t.Fatal("capacity was not released")
		}
		c.Close()
	case <-time.After(2 * time.Second):
		t.Fatal("cannot serve after saturation")
	}
}
