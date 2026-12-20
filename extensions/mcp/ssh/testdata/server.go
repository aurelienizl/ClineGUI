// Loopback SSH fixture for test/ssh.test.mjs. Never evaluates received commands.
package main

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/pem"
	"errors"
	"fmt"
	"github.com/pkg/sftp"
	"io"
	"net"
	"os"
	"regexp"
	"runtime"
	"strings"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
	"golang.org/x/crypto/ssh/knownhosts"
)

func must[T any](value T, err error) T {
	if err != nil {
		panic(err)
	}
	return value
}

func key() ed25519.PrivateKey {
	_, private, err := ed25519.GenerateKey(rand.Reader)
	return must(private, err)
}

func write(name string, data []byte) {
	if err := os.WriteFile(".ssh/"+name, data, 0600); err != nil {
		panic(err)
	}
}

func main() {
	listener := must(net.Listen("tcp", "127.0.0.1:0"))
	address := listener.Addr().String()
	server := must(ssh.NewSignerFromKey(key()))
	private := key()
	public := must(ssh.NewSignerFromKey(private)).PublicKey()
	write("identity", pem.EncodeToMemory(must(ssh.MarshalPrivateKey(private, ""))))
	write("identity.pub", ssh.MarshalAuthorizedKey(public))
	write("known_hosts", []byte(knownhosts.Line([]string{address, "private-key:22"}, server.PublicKey())+"\n"))
	write("changed", []byte(knownhosts.Line([]string{address}, public)+"\n"))

	if runtime.GOOS != "windows" {
		ring := agent.NewKeyring()
		if err := ring.Add(agent.AddedKey{PrivateKey: private}); err != nil {
			panic(err)
		}
		socket := must(net.Listen("unix", "agent.sock"))
		go func() {
			for {
				conn := must(socket.Accept())
				go func() { defer conn.Close(); agent.ServeAgent(ring, conn) }()
			}
		}()
	}
	config := &ssh.ServerConfig{PublicKeyCallback: func(c ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
		if c.User() == "ops" && bytes.Equal(public.Marshal(), k.Marshal()) {
			return nil, nil
		}
		return nil, errors.New("denied")
	}}
	config.PasswordCallback = func(c ssh.ConnMetadata, p []byte) (*ssh.Permissions, error) {
		if c.User() == "fixture" && string(p) == "local-only-441" {
			return nil, nil
		}
		return nil, errors.New("denied")
	}
	config.AddHostKey(server)
	fmt.Println(listener.Addr().(*net.TCPAddr).Port)
	for {
		go serve(must(listener.Accept()), config)
	}
}

func serve(conn net.Conn, config *ssh.ServerConfig) {
	defer conn.Close()
	server, channels, requests, err := ssh.NewServerConn(conn, config)
	if err != nil {
		return
	}
	defer server.Close()
	go ssh.DiscardRequests(requests)
	for ch := range channels {
		go handle(ch, conn, server)
	}
}

var fs = sftp.InMemHandler()
var marker = regexp.MustCompile("036([A-Za-z0-9]+)%d")

func handle(ch ssh.NewChannel, conn net.Conn, server *ssh.ServerConn) {
	if ch.ChannelType() == "direct-tcpip" {
		// The fixture can forward only to itself. This name never resolves locally.
		var request struct {
			Host       string
			Port       uint32
			Source     string
			SourcePort uint32
		}
		if ssh.Unmarshal(ch.ExtraData(), &request) != nil || request.Host != "private.invalid" || request.Port != 2222 {
			return
		}
		channel, reqs, err := ch.Accept()
		if err != nil {
			return
		}
		defer channel.Close()
		go ssh.DiscardRequests(reqs)
		local, err := net.Dial("tcp", conn.LocalAddr().String())
		if err != nil {
			return
		}
		defer local.Close()
		go io.Copy(local, channel)
		io.Copy(channel, local)
		return
	}
	if ch.ChannelType() != "session" {
		return
	}
	channel, reqs, err := ch.Accept()
	if err != nil {
		return
	}
	defer channel.Close()
	req, ok := <-reqs
	for ok && req.Type == "env" {
		req.Reply(true, nil)
		req, ok = <-reqs
	}
	var payload struct{ Command string }
	if ok && req.Type == "subsystem" && ssh.Unmarshal(req.Payload, &payload) == nil && payload.Command == "sftp" {
		req.Reply(true, nil)
		files := sftp.NewRequestServer(channel, fs)
		defer files.Close()
		files.Serve()
		return
	}
	if !ok || req.Type != "exec" || ssh.Unmarshal(req.Payload, &payload) != nil {
		return
	}
	req.Reply(true, nil)
	var status uint32
	switch payload.Command {
	case "exec sh -s 2>&1":
		lines := bufio.NewScanner(channel)
		count := 0
		for lines.Scan() {
			parts := marker.FindStringSubmatch(lines.Text())
			if len(parts) != 2 {
				return
			}
			count++
			fmt.Fprintf(channel, "line %d\036%s0\n", count, parts[1])
		}
		return
	case "identity":
		fmt.Fprintf(channel, "%x", server.SessionID())
	case "fail":
		io.WriteString(channel.Stderr(), "diagnostic")
		io.WriteString(channel, "partial")
		status = 17
	case "large":
		io.WriteString(channel, strings.Repeat("x", 15000))
	case "excess":
		io.WriteString(channel, strings.Repeat("x", 1200000))
	case "wait":
		io.WriteString(channel, "started")
		server.Wait()
		return
	default:
		io.WriteString(channel, payload.Command)
	}
	channel.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{status}))
	channel.Close()
}
