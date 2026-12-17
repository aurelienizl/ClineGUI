package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"
)

// A lease owns the whole route, including jump hosts. Concurrent calls get
// independent routes so cancelling one never tears down another operation.
type routeConn struct {
	hops   []*ssh.Client
	client *ssh.Client
	idle   *time.Timer
	shell  *shell
}

func (c *routeConn) close() {
	for i := len(c.hops) - 1; i >= 0; i-- {
		c.hops[i].Close()
	}
}

type pool struct {
	mu   sync.Mutex
	idle map[string]*routeConn
	busy map[string]bool
}

func (p *pool) acquire(ctx context.Context, in arguments) (*routeConn, func(bool), error) {
	port := 0
	if in.Port != nil {
		port = *in.Port
	}
	key := fmt.Sprintf("%s/%d/%s", in.Host, port, in.Shell)
	if in.NotebookPassword != nil {
		key += fmt.Sprintf("/%x", sha256.Sum256([]byte(in.NotebookPassword.Value)))
	}
	p.mu.Lock()
	if p.busy[key] {
		p.mu.Unlock()
		return nil, nil, errors.New("Named shell is busy. Wait before sending another command.")
	}
	c := p.idle[key]
	if c != nil {
		c.idle.Stop()
		delete(p.idle, key)
	}
	if in.Shell != "" {
		p.busy[key] = true
	}
	p.mu.Unlock()
	release := func(keep bool) {
		p.mu.Lock()
		delete(p.busy, key)
		if keep && p.idle[key] == nil {
			p.idle[key] = c
			var timer *time.Timer
			timer = time.AfterFunc(5*time.Minute, func() {
				p.mu.Lock()
				if p.idle[key] == c && c.idle == timer {
					delete(p.idle, key)
					c.close()
				}
				p.mu.Unlock()
			})
			c.idle = timer
		} else {
			c.close()
		}
		p.mu.Unlock()
	}
	if c == nil {
		c = &routeConn{}
		hops, err := route(in.Host, in.Port)
		if err != nil {
			release(false)
			return nil, nil, err
		}
		for i, hop := range hops {
			if i == len(hops)-1 && in.NotebookPassword != nil {
				hop.password = in.NotebookPassword.Value
			}
			client, err := hop.connect(ctx, c.client)
			if err != nil {
				release(false)
				return nil, nil, err
			}
			c.hops = append(c.hops, client)
			c.client = client
		}
	}
	stop := context.AfterFunc(ctx, c.close)
	return c, func(keep bool) { release(stop() && keep && ctx.Err() == nil) }, nil
}

func (p *pool) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for key, c := range p.idle {
		c.idle.Stop()
		c.close()
		delete(p.idle, key)
	}
}

func (p *pool) execute(ctx context.Context, in arguments, stdout, stderr io.Writer) (int, error) {
	c, release, err := p.acquire(ctx, in)
	if err != nil {
		return 0, err
	}
	keep := false
	defer func() { release(keep) }()
	if in.Shell != "" {
		status, err := c.runShell(in.Command, stdout)
		keep = err == nil
		return status, err
	}
	session, err := c.client.NewSession()
	if err != nil {
		return 0, errors.New("SSH command channel unavailable. No command was sent.")
	}
	defer session.Close()
	session.Stdout, session.Stderr = stdout, stderr
	if err := session.Run(in.Command); err != nil {
		if exit, ok := errors.AsType[*ssh.ExitError](err); ok {
			keep = true
			return exit.ExitStatus(), nil
		}
		return 0, errors.New("SSH command did not complete. Check remote state before retrying.")
	}
	keep = true
	return 0, nil
}
