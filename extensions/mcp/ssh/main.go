// ssh-mcp is a standalone stdio MCP server. Only the remote shell parses commands.
package main

import (
	"bufio"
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
)

var timeout = flag.Duration("timeout", 30*time.Second, "maximum duration of an SSH command")
var shellName = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")
var destination = regexp.MustCompile(`^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_:][a-zA-Z0-9_.:-]*$`)

type credential struct {
	Host  string
	Port  int
	Value string
}
type arguments struct {
	NotebookPassword                      *credential
	Host                                  string
	Port                                  *int
	Command, Shell                        string
	Action, ID, Path, LocalPath, Revision string
	Content                               *string
	Offset                                int64
	Length                                int
}
type service struct {
	pool    pool
	jobs    sync.Map
	life    context.Context
	workers sync.WaitGroup
}

func descriptor(name, description string, fields object, required ...string) object {
	return object{"name": name, "description": description, "inputSchema": object{"type": "object", "properties": fields, "required": required, "additionalProperties": false}, "annotations": object{"readOnlyHint": false, "destructiveHint": true, "openWorldHint": true}}
}
func descriptors() object {
	str := object{"type": "string"}
	integer := object{"type": "integer", "minimum": 0}
	host := func(fields object) object {
		fields["host"] = object{"type": "string", "description": "SSH alias, hostname or IP, optionally user@host. For a notebook login use the exact user@host and explicit port"}
		fields["port"] = object{"type": "integer", "minimum": 1, "maximum": 65535}
		return fields
	}
	return object{"tools": []object{
		descriptor("ssh_exec", "Verify identity with host only or execute a command. Fresh shell by default. Optional shell name reuses a POSIX shell and its directory and exports for 5 idle minutes. Never send credentials.", host(object{"command": str, "shell": str}), "host"),
		descriptor("ssh_files", "SFTP on an absolute remote path. List a directory, read UTF-8 by byte offset and length (up to 256 KiB), or write UTF-8 using revision from read or 'new' to create. Upload/download binary files using absolute localPath and a new destination.", host(object{"action": object{"enum": []string{"list", "read", "write", "upload", "download"}, "type": "string"}, "path": str, "offset": integer, "length": integer, "content": str, "revision": str, "localPath": str}), "host", "action", "path"),
		descriptor("ssh_job_start", "Run a remote command in the background. Use ssh_job to read incremental output or cancel. Jobs live in the current plugin process.", host(object{"command": str}), "host", "command"),
		descriptor("ssh_job", "Read remote job status and incremental output from byte offset, or cancel the SSH channel. Check remote state after cancellation.", object{"id": str, "offset": integer, "action": object{"type": "string", "enum": []string{"read", "cancel"}}}, "id", "action"),
	}}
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
	if secret := input.NotebookPassword; secret != nil && (secret.Host != input.Host || input.Port == nil || secret.Port != *input.Port || !strings.Contains(input.Host, "@") || secret.Value == "") {
		return "SSH notebook destination mismatch.", true
	}
	if name == "ssh_job" {
		return s.poll(input)
	}
	if !destination.MatchString(input.Host) {
		return "Specify an SSH alias, hostname or IP, optionally prefixed with user@.", true
	}
	if input.Port != nil && (*input.Port < 1 || *input.Port > 65535) {
		return "Choose an SSH port between 1 and 65535.", true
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
	status, err := s.pool.execute(ctx, input, stdout, stderr)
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
type request struct {
	ID     json.RawMessage
	Method string
	Params struct {
		ProtocolVersion string
		RequestID       json.RawMessage
		Name            string
		Arguments       json.RawMessage
	}
}

func reply(id json.RawMessage, result any) {
	response := object{"jsonrpc": "2.0", "id": id}
	if result == nil {
		response["error"] = object{"code": -32601, "message": "Unknown method or tool"}
	} else {
		response["result"] = result
	}
	json.NewEncoder(os.Stdout).Encode(response)
}

func main() {
	flag.Parse()
	var running sync.Map
	var workers sync.WaitGroup
	ctx, stop := context.WithCancel(context.Background())
	svc := service{pool: pool{idle: make(map[string]*routeConn), busy: make(map[string]bool)}, life: ctx}
	input := bufio.NewScanner(os.Stdin)
	input.Buffer(nil, 2*1024*1024)
	for input.Scan() {
		var req request
		if json.Unmarshal(input.Bytes(), &req) != nil {
			continue
		}
		if req.Method == "notifications/cancelled" {
			if cancel, ok := running.Load(string(req.Params.RequestID)); ok {
				cancel.(context.CancelFunc)()
			}
		}
		if req.ID == nil {
			continue
		}
		switch req.Method {
		case "initialize":
			reply(req.ID, object{"protocolVersion": req.Params.ProtocolVersion, "capabilities": object{"tools": object{}}, "serverInfo": object{"name": "ssh-mcp", "version": "2"}})
		case "ping":
			reply(req.ID, object{})
		case "tools/list":
			reply(req.ID, descriptors())
		case "tools/call":
			switch req.Params.Name {
			case "ssh_exec", "ssh_files", "ssh_job_start", "ssh_job":
			default:
				reply(req.ID, nil)
				continue
			}
			call, cancel := context.WithCancel(ctx)
			running.Store(string(req.ID), cancel)
			workers.Add(1)
			go func() {
				defer workers.Done()
				defer running.Delete(string(req.ID))
				defer cancel()
				text, failed := svc.run(call, req.Params.Name, req.Params.Arguments)
				reply(req.ID, object{"isError": failed, "content": []object{{"type": "text", "text": text}}})
			}()
		default:
			reply(req.ID, nil)
		}
	}
	// Closing stdin ends the session and closes outstanding SSH connections.
	stop()
	workers.Wait()
	svc.workers.Wait()
	svc.pool.close()
}
