// typst-mcp serves the bundled documentation without workspace or network access.
package main

import (
	"compress/gzip"
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"

	"clinegui/extensions/internal/mcp"
)

//go:embed docs.json.gz
var snapshot string

type object = map[string]any

func tool(name, key, description string) object {
	return object{
		"name": name, "description": description,
		"inputSchema": object{
			"type": "object", "properties": object{key: object{"type": "string", "minLength": 1, "maxLength": 160}},
			"required": []string{key}, "additionalProperties": false,
		},
		"annotations": object{"readOnlyHint": true, "destructiveHint": false, "openWorldHint": false},
	}
}

func main() {
	reader, err := gzip.NewReader(strings.NewReader(snapshot))
	if err != nil {
		panic(err)
	}
	var docs reference
	if err := json.NewDecoder(reader).Decode(&docs); err != nil {
		panic(err)
	}
	tools := []object{
		tool("search", "query", "Search offline Typst 0.15.1 documentation by keywords or function, e.g. table.header. Returns section IDs for read."),
		tool("read", "id", "Read a Typst documentation section by exact ID from search, e.g. model/table#definitions-header."),
	}
	mcp.Serve(context.Background(), "typst-mcp", "0.15.1", tools, docs.run)
}

type reference map[string]string

var words = regexp.MustCompile(`[a-z0-9]+`)

func (docs reference) run(_ context.Context, name string, raw json.RawMessage) (string, bool) {
	var args struct{ Query, ID string }
	if json.Unmarshal(raw, &args) != nil {
		return "Expected a string argument.", true
	}
	if name == "read" {
		if body, ok := docs[args.ID]; ok {
			return body, false
		}
		return "Unknown section. Use an exact ID from search.", true
	}
	query := strings.ToLower(strings.TrimSpace(args.Query))
	terms := words.FindAllString(query, -1)
	if len(terms) == 0 || len(args.Query) > 160 {
		return "Use short Typst keywords.", true
	}
	var hits []string
	scores := map[string]int{}
	for id, body := range docs {
		text := strings.ToLower(body)
		if strings.Contains(text, query) {
			scores[id] += 2
		}
		for _, term := range terms {
			if strings.Contains(id, term) {
				scores[id] += 4
			}
			if strings.Contains(text, term) {
				scores[id]++
			}
		}
		if scores[id] > 0 {
			hits = append(hits, id)
		}
	}
	sort.Slice(hits, func(i, j int) bool {
		a, b := hits[i], hits[j]
		if scores[a] != scores[b] {
			return scores[a] > scores[b]
		}
		return a < b
	})
	if len(hits) == 0 {
		return "No results. Try a Typst function name.", false
	}
	var result strings.Builder
	for _, id := range hits[:min(8, len(hits))] {
		fmt.Fprintf(&result, "%s — %.100s\n", id, strings.ReplaceAll(docs[id], "\n", " "))
	}
	return result.String(), false
}
