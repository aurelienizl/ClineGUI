package main

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"runtime"
	"slices"
	"time"

	"github.com/skeema/knownhosts"
	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
)

func openAgent(ctx context.Context, socket string) (io.ReadWriteCloser, error) {
	if runtime.GOOS == "windows" {
		return os.OpenFile(socket, os.O_RDWR, 0)
	}
	return (&net.Dialer{}).DialContext(ctx, "unix", socket)
}

func (t target) signers(ctx context.Context) []ssh.Signer {
	var keys, available []ssh.Signer
	if t.agentSocket != "" {
		if socket, err := openAgent(ctx, t.agentSocket); err == nil {
			context.AfterFunc(ctx, func() { socket.Close() })
			available, _ = agent.NewClient(socket).Signers()
		}
	}
	for _, path := range t.identities {
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		key, err := ssh.ParsePrivateKey(data)
		if err == nil {
			if runtime.GOOS == "windows" || info.Mode().Perm()&0077 == 0 {
				keys = append(keys, key)
			}
			continue
		}
		// An encrypted key or a public file can select an agent identity.
		pub, _, _, _, _ := ssh.ParseAuthorizedKey(data)
		if encrypted, ok := errors.AsType[*ssh.PassphraseMissingError](err); ok {
			pub = encrypted.PublicKey
		}
		if pub != nil {
			for i, signer := range available {
				if ssh.FingerprintSHA256(signer.PublicKey()) == ssh.FingerprintSHA256(pub) {
					keys = append(keys, signer)
					available = slices.Delete(available, i, i+1)
					break
				}
			}
		}
	}
	if !t.identitiesOnly {
		keys = append(keys, available...)
	}
	return keys
}

func (t target) connect(ctx context.Context, jump *ssh.Client) (*ssh.Client, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	db, err := knownhosts.NewDB(t.knownHosts)
	if err != nil {
		return nil, errors.New("Cannot read SSH known_hosts. Configure a verified host key first.")
	}
	algorithms := db.HostKeyAlgorithms(t.hostKeyName)
	if len(algorithms) == 0 {
		return nil, errors.New("Unknown SSH host. Verify its key independently and add it to known_hosts.")
	}
	supported := ssh.SupportedAlgorithms().HostKeys
	algorithms = slices.DeleteFunc(algorithms, func(a string) bool { return !slices.Contains(supported, a) })
	if len(algorithms) == 0 {
		return nil, errors.New("No supported SSH host key in known_hosts.")
	}
	config := &ssh.ClientConfig{
		User:              t.username,
		HostKeyCallback:   db.HostKeyCallback(),
		HostKeyAlgorithms: algorithms,
		Auth: []ssh.AuthMethod{ssh.PublicKeysCallback(func() ([]ssh.Signer, error) {
			return t.signers(ctx), nil
		})},
	}
	var conn net.Conn
	if jump == nil {
		conn, err = (&net.Dialer{}).DialContext(ctx, "tcp", t.address)
	} else {
		conn, err = jump.DialContext(ctx, "tcp", t.address)
	}
	if err != nil {
		return nil, errors.New("SSH connection failed. Check the host, port and network.")
	}
	// A tunneled connection has no SetDeadline support.
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	transport, channels, requests, err := ssh.NewClientConn(conn, t.hostKeyName, config)
	if err != nil {
		if knownhosts.IsHostKeyChanged(err) {
			return nil, errors.New("SSH host key changed. Stop and verify the host independently.")
		}
		return nil, errors.New("SSH handshake failed. Verify the host key, account and private key or agent.")
	}
	return ssh.NewClient(transport, channels, requests), nil
}

func execute(ctx context.Context, host string, port *int, command string, stdout, stderr io.Writer) (int, error) {
	hops, err := route(host, port)
	if err != nil {
		return 0, err
	}
	var client *ssh.Client
	for _, hop := range hops {
		client, err = hop.connect(ctx, client)
		if err != nil {
			return 0, err
		}
		defer client.Close()
	}
	stop := context.AfterFunc(ctx, func() { client.Close() })
	defer stop()
	session, err := client.NewSession()
	if err != nil {
		return 0, errors.New("SSH server refused a command session.")
	}
	defer session.Close()
	session.Stdout, session.Stderr = stdout, stderr
	if err := session.Run(command); err != nil {
		if exit, ok := errors.AsType[*ssh.ExitError](err); ok {
			return exit.ExitStatus(), nil
		}
		return 0, errors.New("SSH command did not complete. Check remote state before retrying.")
	}
	return 0, nil
}
