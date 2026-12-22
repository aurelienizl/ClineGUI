// ssh-mcp is a standalone stdio MCP server. Only the remote shell parses commands.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"clinegui/extensions/internal/mcp"
)

var timeout = flag.Duration("timeout", 30*time.Second, "maximum duration of an SSH command")
var shellName = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")
var destination = regexp.MustCompile(`^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_:][a-zA-Z0-9_.:-]*$`)

type arguments struct {
	Host                                  string
	Port                                  *int
	Command, Shell                        string
	Action, ID, Path, LocalPath, Revision string
	Content                               *string
	Offset                                int64
	Length                                int
}
type service struct {
	shells  shellPool
	jobs    sync.Map
	life    context.Context
	workers sync.WaitGroup
}

func descriptor(name, description string, fields object, required ...string) object {
	return object{"name": name, "description": description, "inputSchema": object{"type": "object", "properties": fields, "required": required, "additionalProperties": false}, "annotations": object{"readOnlyHint": false, "destructiveHint": true, "openWorldHint": true}}
}
func descriptors() []object {
	str := object{"type": "string"}
	integer := object{"type": "integer", "minimum": 0}
	remote := func(name, description string, fields object, required ...string) object {
		if os.Getenv("SSH_HOST") != "" {
			description = "Use the configured SSH destination. " + description
			if required == nil {
				required = []string{}
			}
		} else {
			fields["host"] = object{"type": "string", "description": "SSH alias, hostname or IP, optionally user@host"}
			required = append(required, "host")
			if os.Getenv("SSH_PORT") == "" {
				fields["port"] = object{"type": "integer", "minimum": 1, "maximum": 65535}
			}
		}
		return descriptor(name, description, fields, required...)
	}
	tools := []object{
		remote("ssh_exec", "Omit command to verify identity, or supply a remote command. Fresh shell by default. Optional shell name reuses a POSIX shell and its directory and exports for 5 idle minutes. Never send credentials.",
			object{"command": str, "shell": str}),
		remote("ssh_files", "SFTP on an absolute remote path. List a directory, read UTF-8 by byte offset and length (up to 256 KiB), or write UTF-8 using revision from read or 'new' to create. Upload/download binary files using absolute localPath and a new destination.",
			object{
				"action": object{"enum": []string{"list", "read", "write", "upload", "download"}, "type": "string"},
				"path":   str, "offset": integer, "length": integer, "content": str, "revision": str, "localPath": str,
			}, "action", "path"),
		remote("ssh_job_start", "Run a remote command in the background. Use ssh_job to read incremental output or cancel. Jobs live in the current plugin process.",
			object{"command": str}, "command"),
		descriptor("ssh_job", "Read remote job status and incremental output from byte offset, or cancel the SSH channel. Check remote state after cancellation.",
			object{"id": str, "offset": integer, "action": object{"type": "string", "enum": []string{"read", "cancel"}}}, "id", "action"),
	}
	return tools
}

type output struct {
	data   bytes.Buffer
	total  int
	cancel context.CancelFunc
}

func (out *output) Write(p []byte) (int, error) {
	out.total += len(p)
	if out.total > 1024*1024 {
		out.cancel()
	}
	if left := 1024*1024 - out.data.Len(); left > 0 {
		if left > len(p) {
			left = len(p)
		}
		out.data.Write(p[:left])
	}
	return len(p), nil
}

func (s *service) run(ctx context.Context, name string, args json.RawMessage) (string, bool) {
	var input arguments
	if name == "ssh_exec" {
		input.Command = "hostname && whoami"
	}
	decoder := json.NewDecoder(bytes.NewReader(args))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil {
		return "Provide only host, optional integer port and valid fields for this tool.", true
	}
	if name == "ssh_job" {
		return s.poll(input)
	}
	if err := input.resolve(); err != nil {
		return err.Error(), true
	}
	if input.Shell != "" && (name != "ssh_exec" || !shellName.MatchString(input.Shell)) {
		return "Use letters, numbers, underscores or hyphens for the shell name.", true
	}
	ctx, cancel := context.WithTimeout(ctx, *timeout)
	defer cancel()
	if name == "ssh_files" {
		text, err := s.files(ctx, input)
		if err != nil {
			return err.Error(), true
		}
		return text, false
	}
	if strings.TrimSpace(input.Command) == "" || strings.ContainsRune(input.Command, 0) {
		return "Provide a non-empty remote command.", true
	}
	if name == "ssh_job_start" {
		return s.start(input)
	}
	stdout, stderr := &output{cancel: cancel}, &output{cancel: cancel}
	status, err := s.execute(ctx, input, stdout, stderr)
	if stdout.total > 1024*1024 || stderr.total > 1024*1024 {
		return "SSH output exceeded 1 MiB. Narrow the query. Remote state is unknown.", true
	}
	if ctx.Err() != nil {
		return "SSH interrupted or timed out. Check remote state before retrying.", true
	}
	if err != nil {
		return err.Error(), true
	}
	text := fmt.Sprintf("Host %s\nExit %d", input.Host, status)
	if stderr.data.Len() > 0 {
		text += "\nstderr:\n" + stderr.data.String()
	}
	if stdout.data.Len() > 0 {
		text += "\nstdout:\n" + stdout.data.String()
	}

	return text, status != 0
}

type object = map[string]any

func main() {
	if askpass() {
		return
	}
	flag.Parse()
	ctx, stop := context.WithCancel(context.Background())
	svc := service{life: ctx}
	mcp.Serve(ctx, "ssh-mcp", "3", descriptors(), svc.run)
	stop()
	svc.workers.Wait()
	svc.shells.close()
}
