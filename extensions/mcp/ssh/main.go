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
var destination = regexp.MustCompile(`^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_:][a-zA-Z0-9_.:-]*$`)

var tools = json.RawMessage(`{"tools":[{
 "name":"ssh_exec",
 "description":"Connect to an authorized SSH host using the built-in SSH client and local keys or an agent. Supply host alone to verify access with hostname && whoami. Include command to run a noninteractive remote command. Each call starts a fresh shell. Never send credentials.",
 "inputSchema":{"type":"object","properties":{
  "host":{"type":"string","description":"SSH alias, hostname or IP, optionally prefixed with user@."},
  "port":{"type":"integer","minimum":1,"maximum":65535},
  "command":{"type":"string","description":"Remote shell command, without an ssh prefix. Use absolute paths or set the working directory in this command."}
 },"required":["host"],"additionalProperties":false},
 "annotations":{"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
}]}`)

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
	if left := 12000 - out.data.Len(); left > 0 {
		if left > len(p) {
			left = len(p)
		}
		out.data.Write(p[:left])
	}
	return len(p), nil
}

func run(ctx context.Context, args json.RawMessage) (string, bool) {
	var input struct {
		Host    string
		Port    *int
		Command string
	}
	input.Command = "hostname && whoami"
	decoder := json.NewDecoder(bytes.NewReader(args))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil {
		return "Provide only host, optional integer port and optional command.", true
	}
	if !destination.MatchString(input.Host) {
		return "Specify an SSH alias, hostname or IP, optionally prefixed with user@.", true
	}
	if strings.TrimSpace(input.Command) == "" || strings.ContainsRune(input.Command, 0) {
		return "Provide a non-empty remote command.", true
	}

	if input.Port != nil && (*input.Port < 1 || *input.Port > 65535) {
		return "Choose an SSH port between 1 and 65535.", true
	}

	ctx, cancel := context.WithTimeout(ctx, *timeout)
	defer cancel()
	stdout, stderr := &output{cancel: cancel}, &output{cancel: cancel}
	status, err := execute(ctx, input.Host, input.Port, input.Command, stdout, stderr)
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
	if len(text) > 12000 {
		text = text[:12000] + "\n[Output truncated]"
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
	input := bufio.NewScanner(os.Stdin)
	input.Buffer(nil, 1024*1024)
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
			reply(req.ID, object{"protocolVersion": req.Params.ProtocolVersion, "capabilities": object{"tools": object{}}, "serverInfo": object{"name": "ssh-mcp", "version": "1"}})
		case "ping":
			reply(req.ID, object{})
		case "tools/list":
			reply(req.ID, tools)
		case "tools/call":
			if req.Params.Name != "ssh_exec" {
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
				text, failed := run(call, req.Params.Arguments)
				reply(req.ID, object{"isError": failed, "content": []object{{"type": "text", "text": text}}})
			}()
		default:
			reply(req.ID, nil)
		}
	}
	// Closing stdin ends the session and closes outstanding SSH connections.
	stop()
	workers.Wait()
}
