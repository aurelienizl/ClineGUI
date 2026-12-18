package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"sync"
	"time"
	"unicode/utf8"
)

type job struct {
	mu          sync.Mutex
	stop        context.CancelFunc
	host, state string
	data        []byte
	clipped     bool
}

func (j *job) Write(b []byte) (int, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	n := min(len(b), 8*1024*1024-len(j.data))
	if n < len(b) {
		j.clipped = true
	}
	j.data = append(j.data, b[:n]...)
	return len(b), nil
}

func (s *service) start(in arguments) (string, bool) {
	id := rand.Text()
	ctx, cancel := context.WithCancel(s.life)
	j := &job{host: in.Host, state: "running", stop: cancel}
	s.jobs.Store(id, j)
	s.workers.Go(func() {
		defer cancel()
		code, err := s.pool.execute(ctx, in, j, j)
		j.mu.Lock()
		defer j.mu.Unlock()
		if ctx.Err() != nil {
			j.state = "cancelled. Check remote state."
		} else if err != nil {
			j.state = "failed: " + err.Error()
		} else {
			j.state = fmt.Sprintf("exit %d", code)
		}
		time.AfterFunc(15*time.Minute, func() { s.jobs.Delete(id) })
	})
	return fmt.Sprintf("Host %s\nJob %s started. Use ssh_job with this id.", in.Host, id), false
}

func (s *service) poll(in arguments) (string, bool) {
	value, ok := s.jobs.Load(in.ID)
	if !ok {
		return "Unknown or expired SSH job.", true
	}
	j := value.(*job)
	j.mu.Lock()
	defer j.mu.Unlock()
	if in.Action == "cancel" {
		if j.state == "running" {
			j.stop()
			j.state = "cancellation requested. Check remote state."
		}
	} else if in.Action != "read" {
		return "Choose read or cancel.", true
	}
	if in.Offset < 0 || in.Offset > int64(len(j.data)) {
		return "Offset outside available output.", true
	}
	// Preserve complete characters across pages, including when a running
	// command splits one character across two writes.
	start := int(in.Offset)
	for start > 0 && start < len(j.data) && int(in.Offset)-start < utf8.UTFMax-1 && !utf8.RuneStart(j.data[start]) {
		start--
	}
	limit := min(start+8192, len(j.data))
	end := start
	for end < limit {
		if !utf8.FullRune(j.data[end:limit]) && (limit < len(j.data) || j.state == "running") {
			break
		}
		_, size := utf8.DecodeRune(j.data[end:limit])
		end += size
	}
	warning := ""
	if j.clipped {
		warning = " Only the first 8 MiB retained."
	}
	return fmt.Sprintf("Host %s · %s · next offset %d of %d.%s\n%s", j.host, j.state, end, len(j.data), warning, j.data[start:end]), false
}
