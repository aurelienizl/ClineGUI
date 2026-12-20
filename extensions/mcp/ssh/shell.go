package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Named, non-interactive POSIX shells keep cwd and exports between calls.
// An unguessable frame terminates each command, including output without a newline.
type shell struct {
	*pipe
	reader *bufio.Reader
	idle   *time.Timer
}
type shellPool struct {
	mu    sync.Mutex
	slots map[string]*shell
}

func (p *shellPool) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for key, c := range p.slots {
		c.idle.Stop()
		c.close()
		delete(p.slots, key)
	}
}
func (p *shellPool) execute(ctx context.Context, in arguments, dst io.Writer) (int, error) {
	port := 0
	if in.Port != nil {
		port = *in.Port
	}
	key := fmt.Sprintf("%s/%d/%s", in.Host, port, in.Shell)
	p.mu.Lock()
	if p.slots == nil {
		p.slots = make(map[string]*shell)
	}
	c, exists := p.slots[key]
	if exists && c == nil {
		p.mu.Unlock()
		return 0, errors.New("Named shell is busy. Wait before sending another command.")
	}
	if exists {
		c.idle.Stop()
	}
	p.slots[key] = nil
	p.mu.Unlock()
	if c == nil {
		conn, err := in.openPipe(context.Background(), false, "exec sh -s 2>&1")
		if err != nil {
			p.mu.Lock()
			delete(p.slots, key)
			p.mu.Unlock()
			return 0, err
		}
		c = &shell{pipe: conn, reader: bufio.NewReader(conn.output)}
		fmt.Fprintln(dst, "[New shell]")
	}
	stop := context.AfterFunc(ctx, func() { c.cmd.Process.Kill() })
	code, err := c.run(in.Command, dst)
	p.mu.Lock()
	defer p.mu.Unlock()
	if !stop() || ctx.Err() != nil || err != nil {
		delete(p.slots, key)
		c.close()
	} else {
		p.slots[key] = c
		var timer *time.Timer
		timer = time.AfterFunc(5*time.Minute, func() {
			p.mu.Lock()
			defer p.mu.Unlock()
			if p.slots[key] == c && c.idle == timer {
				delete(p.slots, key)
				c.close()
			}
		})
		c.idle = timer
	}
	return code, err
}

func (c *shell) run(command string, dst io.Writer) (int, error) {
	marker := rand.Text()
	quoted := "'" + strings.ReplaceAll(command, "'", "'\\''") + "'"
	if _, err := fmt.Fprintf(c.input, "eval %s </dev/null; printf '\\036%s%%d\\n' \"$?\"\n", quoted, marker); err != nil {
		return 0, err
	}
	reader := c.reader
	for {
		data, err := reader.ReadSlice(30)
		if err == bufio.ErrBufferFull {
			dst.Write(data)
			continue
		}
		if err != nil {
			return 0, errors.New("SSH shell ended before completion. Check remote state.")
		}
		dst.Write(data[:len(data)-1])
		tag, err := reader.Peek(len(marker))
		if err != nil {
			return 0, err
		}
		if string(tag) != marker {
			dst.Write([]byte{30})
			continue
		}
		reader.Discard(len(marker))
		code, err := reader.ReadSlice('\n')
		if err != nil {
			return 0, err
		}
		return strconv.Atoi(strings.TrimSpace(string(code)))
	}
}
