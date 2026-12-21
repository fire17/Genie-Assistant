// Command genie-network runs one local policy authority. No route in the
// service accepts a replacement policy, trust store or listening address.
package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	org "genie/organization"
)

const (
	defaultListen  = "127.0.0.1:8443"
	maxConnections = 64
	fileLimit      = 2 << 20
)

func main() {
	if err := run(os.Args[1:], os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

var usage = errors.New("usage: genie-network create -dir NEW_DIR -mode independent|managed -network NAME -owner-cert LEAF_PEM\n" +
	"       genie-network check -policy FILE\n" +
	"       genie-network init -dir DIR\n" +
	"       genie-network serve -dir DIR -cert FILE -key FILE -client-ca FILE [-listen " + defaultListen + "]")

func run(args []string, status io.Writer) error {
	if len(args) == 0 {
		return usage
	}
	// Don't echo operator-supplied paths, arguments or parser errors to logs.
	f := flag.NewFlagSet("genie-network", flag.ContinueOnError)
	f.SetOutput(io.Discard)
	switch args[0] {
	case "create":
		dir := f.String("dir", "", "new private network directory")
		mode := f.String("mode", "", "independent or managed")
		network := f.String("network", "", "network ID")
		owner := f.String("owner-cert", "", "owner client certificate")
		if f.Parse(args[1:]) != nil || f.NArg() != 0 || *dir == "" || *network == "" || *owner == "" || (*mode != "managed" && *mode != "independent") {
			return usage
		}
		if err := create(*dir, *mode, *network, *owner); err != nil {
			return err
		}
		fmt.Fprintln(status, "Network created. No model providers enabled.")
		return nil
	case "check":
		path := f.String("policy", "", "policy file")
		if f.Parse(args[1:]) != nil || f.NArg() != 0 || *path == "" {
			return usage
		}
		data := readFile(*path, false)
		if _, err := org.Parse(data); err != nil {
			return errors.New("cannot read or validate policy")
		}
		fmt.Fprintln(status, "Policy structure is valid.")
		return nil
	case "init":
		dir := f.String("dir", "", "private network directory")
		if f.Parse(args[1:]) != nil || f.NArg() != 0 || *dir == "" {
			return usage
		}
		if org.Init(*dir) != nil {
			return errors.New("network initialization failed")
		}
		fmt.Fprintln(status, "Network initialized.")
		return nil
	case "serve":
		dir := f.String("dir", "", "private network directory")
		cert := f.String("cert", "", "server certificate chain")
		key := f.String("key", "", "private server key")
		ca := f.String("client-ca", "", "trusted client CA bundle")
		addr := f.String("listen", defaultListen, "explicit host and port")
		if f.Parse(args[1:]) != nil || f.NArg() != 0 || *dir == "" || *cert == "" || *key == "" || *ca == "" {
			return usage
		}
		if host, port, err := net.SplitHostPort(*addr); err != nil || host == "" || port == "" {
			return usage
		}
		cfg, err := credentials(*cert, *key, *ca)
		if err != nil {
			return err
		}
		g, err := org.Open(*dir)
		if err != nil {
			return errors.New("network unavailable")
		}
		sig := make(chan os.Signal, 4)
		signal.Notify(sig, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
		defer signal.Stop(sig)
		ln, err := net.Listen("tcp", *addr)
		if err != nil {
			g.Close()
			return errors.New("cannot bind listener")
		}
		err = serve(ln, server(cfg, g), sig, g.Reload, status)
		if g.Close() != nil {
			return errors.New("network shutdown failed")
		}
		return err
	default:
		return usage
	}
}

// Empty input fails validation. Limit reads even if the file grows.
func readFile(path string, private bool) []byte {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > fileLimit || private && info.Mode().Perm()&0077 != 0 {
		return nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	if current, err := f.Stat(); err != nil || !os.SameFile(info, current) {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(f, fileLimit+1))
	if err != nil || len(data) > fileLimit {
		return nil
	}
	return data
}

func credentials(cert, key, ca string) (*tls.Config, error) {
	pair, err := tls.X509KeyPair(readFile(cert, false), readFile(key, true))
	if err != nil {
		return nil, errors.New("invalid server identity or key permissions")
	}
	// Trust only explicit CA certificates. Accidentally passing a client
	// or server leaf as the CA bundle should fail at startup.
	bundle := bytes.TrimSpace(readFile(ca, false))
	roots := x509.NewCertPool()
	for {
		block, rest := pem.Decode(bundle)
		if block == nil || block.Type != "CERTIFICATE" || !bytes.HasPrefix(bundle, []byte("-----BEGIN CERTIFICATE-----")) {
			return nil, errors.New("invalid client CA bundle")
		}
		root, err := x509.ParseCertificate(block.Bytes)
		if err != nil || !root.IsCA || !root.BasicConstraintsValid || root.KeyUsage != 0 && root.KeyUsage&x509.KeyUsageCertSign == 0 {
			return nil, errors.New("invalid client CA certificate")
		}
		roots.AddCert(root)
		bundle = bytes.TrimSpace(rest)
		if len(bundle) == 0 {
			break
		}
	}
	return &tls.Config{
		MinVersion:             tls.VersionTLS13,
		Certificates:           []tls.Certificate{pair},
		ClientAuth:             tls.RequireAndVerifyClientCert,
		ClientCAs:              roots,
		SessionTicketsDisabled: true,
	}, nil
}

func server(cfg *tls.Config, handler http.Handler) *http.Server {
	// Keep a single in-flight request per connection, including on slow links.
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	return &http.Server{
		Handler: handler, TLSConfig: cfg, Protocols: protocols,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second,
		WriteTimeout: 50 * time.Second, IdleTimeout: 30 * time.Second,
		MaxHeaderBytes: 16 << 10,
		// The gateway owns the audit log. net/http diagnostics can name peers.
		ErrorLog: log.New(io.Discard, "", 0),
	}
}

// Limit sockets before TLS and goroutine allocation. Shed overload instead of
// blocking Accept on capacity, so closing the listener can always stop it.
type boundedListener struct {
	net.Listener
	slots chan struct{}
}

type countedConn struct {
	net.Conn
	release func()
}

func (l boundedListener) Accept() (net.Conn, error) {
	for {
		c, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		select {
		case l.slots <- struct{}{}:
			return &countedConn{c, sync.OnceFunc(func() { <-l.slots })}, nil
		default:
			c.Close()
		}
	}
}

func (c countedConn) Close() error {
	defer c.release()
	return c.Conn.Close()
}

func serve(ln net.Listener, s *http.Server, sig <-chan os.Signal, reload func() error, status io.Writer) error {
	listener := boundedListener{ln, make(chan struct{}, maxConnections)}
	done := make(chan error, 1)
	go func() { done <- s.ServeTLS(listener, "", "") }()
	fmt.Fprintln(status, "Serving network over mutual TLS.")
	var result error
running:
	for {
		select {
		case <-done:
			result = errors.New("listener failed")
			break running
		case event := <-sig:
			if event != syscall.SIGHUP {
				break running
			}
			if reload() != nil {
				fmt.Fprintln(status, "Policy reload failed. Network unavailable.")
			} else {
				fmt.Fprintln(status, "Policy reloaded.")
			}
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 55*time.Second)
	defer cancel()
	if s.Shutdown(ctx) != nil {
		s.Close()
		return errors.New("graceful shutdown failed")
	}
	return result
}
