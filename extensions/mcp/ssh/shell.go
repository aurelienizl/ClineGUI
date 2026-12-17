package main

import (
	"bufio"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Named, non-interactive POSIX shells keep cwd and exports between calls.
// An unguessable frame terminates each command, including output without a newline.
type shell struct {
	input  io.WriteCloser
	output *bufio.Reader
}

func (c *routeConn) runShell(command string, dst io.Writer) (int, error) {
	if c.shell == nil {
		session, err := c.client.NewSession()
		if err != nil {
			return 0, err
		}
		input, err := session.StdinPipe()
		if err != nil {
			return 0, err
		}
		output, err := session.StdoutPipe()
		if err != nil {
			return 0, err
		}
		if err = session.Start("exec sh -s 2>&1"); err != nil {
			return 0, err
		}
		c.shell = &shell{input, bufio.NewReader(output)}
		fmt.Fprintln(dst, "[New shell]")
	}
	marker := rand.Text()
	quoted := "'" + strings.ReplaceAll(command, "'", "'\\''") + "'"
	if _, err := fmt.Fprintf(c.shell.input, "eval %s </dev/null; printf '\\036%s%%d\\n' \"$?\"\n", quoted, marker); err != nil {
		return 0, err
	}
	reader := c.shell.output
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
