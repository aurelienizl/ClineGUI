// Package mcp serves the bundled tools over newline-delimited JSON-RPC.
package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"os"
	"sync"
)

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

func Serve(parent context.Context, name, version string, tools []object, run func(context.Context, string, json.RawMessage) (string, bool)) {
	var running sync.Map
	var workers sync.WaitGroup
	ctx, stop := context.WithCancel(parent)
	defer stop()
	known := map[string]bool{}
	for _, tool := range tools {
		known[tool["name"].(string)] = true
	}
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
			reply(req.ID, object{"protocolVersion": req.Params.ProtocolVersion, "capabilities": object{"tools": object{}}, "serverInfo": object{"name": name, "version": version}})
		case "ping":
			reply(req.ID, object{})
		case "tools/list":
			reply(req.ID, object{"tools": tools})
		case "tools/call":
			if !known[req.Params.Name] {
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
				text, failed := run(call, req.Params.Name, req.Params.Arguments)
				reply(req.ID, object{"isError": failed, "content": []object{{"type": "text", "text": text}}})
			}()
		default:
			reply(req.ID, nil)
		}
	}
	// Closing stdin cancels outstanding calls.
	stop()
	workers.Wait()
}
