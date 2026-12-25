// Package mcp is memexd's hosted MCP server: POST /mcp, stateless Streamable
// HTTP, a port of memex-api's api/src/mcp (handler.ts, tools.ts, fence.ts,
// auth.ts) with the MCP SDK's JSON-RPC handling done here by hand.
//
// The tool list (names, titles, descriptions, input schemas, annotations) and
// the instructions are not written out in Go: they are embedded from
// testdata/golden.json, which api/src/mcp/goTools.test.ts records from the
// TypeScript server, so the two can't drift. Argument validation reads the
// same JSON Schemas (validate.go).
package mcp

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

//go:embed testdata/golden.json
var goldenJSON []byte

// ServerInfo is what initialize and server/discover name.
var ServerInfo = jscompat.Object{{K: "name", V: "memex"}, {K: "title", V: "memex"}, {K: "version", V: "0.1.0"}}

// Protocol revisions: the 2025 era's initialize list (preference order) and the modern one.
var (
	LegacyProtocolVersions = []string{"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"}
	ModernProtocolVersions = []string{"2026-07-28"}
)

const firstModernVersion = "2026-07-28"

func isModernVersion(v string) bool { return v >= firstModernVersion }

// Tool is one MCP tool as tools/list shows it, with the access it needs.
type Tool struct {
	Name   string
	Access string // agent.AccessRead or agent.AccessWrite
	// Listed is the tools/list entry exactly as the TypeScript server lists it.
	Listed jscompat.Object
	// Schema is its inputSchema (JSON Schema, draft 2020-12).
	Schema jscompat.Object
}

var (
	tools            []Tool
	toolByName       = map[string]*Tool{}
	readInstructions string
	rwInstructions   string
)

func init() {
	v, err := jscompat.Parse(goldenJSON)
	if err != nil {
		panic(fmt.Sprintf("mcp: testdata/golden.json: %v", err))
	}
	g := v.(jscompat.Object)
	instr, _ := g.Get("instructions")
	readInstructions = get(instr, "read").(string)
	rwInstructions = get(instr, "read_write").(string)
	access, _ := g.Get("access")
	list, _ := g.Get("tools")
	for _, t := range list.([]any) {
		obj := t.(jscompat.Object)
		name := get(obj, "name").(string)
		schema, _ := get(obj, "inputSchema").(jscompat.Object)
		a, _ := get(access, name).(string)
		if a != agent.AccessRead && a != agent.AccessWrite {
			panic("mcp: no access for tool " + name)
		}
		tools = append(tools, Tool{Name: name, Access: a, Listed: obj, Schema: schema})
	}
	for i := range tools {
		toolByName[tools[i].Name] = &tools[i]
	}
}

func get(v any, k string) any {
	o, ok := v.(jscompat.Object)
	if !ok {
		return nil
	}
	x, _ := o.Get(k)
	return x
}

// Tools is every tool, in the order tools/list shows them.
func Tools() []Tool { return tools }

// Instructions is what initialize and server/discover tell a client with this scope.
func Instructions(scope string) string {
	if agent.ScopeAllows(scope, agent.AccessWrite) {
		return rwInstructions
	}
	return readInstructions
}

// listedTools is tools/list's answer for a scope.
func listedTools(scope string) []any {
	out := []any{}
	for _, t := range tools {
		if agent.ScopeAllows(scope, t.Access) {
			out = append(out, t.Listed)
		}
	}
	return out
}

// ── running tools ──────────────────────────────────────────────────────────

// toolServices are the per-request services a tool runs over.
type toolServices struct {
	reads  *agent.ReadService
	writes *agent.WriteService // nil unless the token may write
}

var errNoWrites = fmt.Errorf("write tools need a read_write token")

func runTool(name string, s toolServices, ctx context.Context, args agent.Args) (jscompat.Object, error) {
	r := s.reads
	w := s.writes
	needW := func() error {
		if w == nil {
			return errNoWrites
		}
		return nil
	}
	switch name {
	case "search":
		return r.Search(ctx, args)
	case "get_item":
		return r.GetItem(ctx, args)
	case "get_journal":
		return r.GetJournal(ctx, args)
	case "list_spaces":
		return r.ListSpaces(ctx, args)
	case "space_overview":
		return r.SpaceOverview(ctx, args)
	case "timeline_stats":
		return r.TimelineStats(ctx, args)
	case "get_images":
		return r.GetImages(ctx, args)
	}
	if err := needW(); err != nil {
		return nil, err
	}
	switch name {
	case "add_jot":
		return w.AddJot(ctx, args)
	case "save_link":
		return w.SaveLink(ctx, args)
	case "create_note":
		return w.CreateNote(ctx, args)
	case "create_task":
		return w.CreateTask(ctx, args)
	case "append_to_note":
		return w.AppendToNote(ctx, args)
	case "propose_change":
		return w.ProposeChange(ctx, args)
	}
	return nil, fmt.Errorf("mcp: no tool %q", name)
}

func lenOf(v any) int {
	if a, ok := v.([]any); ok {
		return len(a)
	}
	if b, err := json.Marshal(v); err == nil {
		var arr []json.RawMessage
		if json.Unmarshal(b, &arr) == nil {
			return len(arr)
		}
	}
	return 0
}

func flag(o jscompat.Object, k string) bool { v, _ := o.Get(k); b, _ := v.(bool); return b }

// toolCount is each tool's count(): how many things the result holds, for the audit log.
func toolCount(name string, r jscompat.Object) int {
	switch name {
	case "search":
		return lenOf(get(r, "items"))
	case "get_item":
		return 1
	case "get_journal":
		n := 0
		if days, ok := get(r, "days").([]any); ok {
			for _, d := range days {
				n += lenOf(get(d, "items"))
			}
		}
		return n
	case "list_spaces":
		return lenOf(get(r, "spaces"))
	case "space_overview":
		return lenOf(get(r, "recent"))
	case "timeline_stats":
		return lenOf(get(r, "series"))
	case "get_images":
		n := 0
		if items, ok := get(r, "items").([]any); ok {
			for _, it := range items {
				n += lenOf(get(it, "images"))
			}
		}
		return n
	case "save_link":
		if flag(r, "duplicate") || flag(r, "replayed") {
			return 0
		}
		return 1
	case "propose_change":
		if s, _ := get(r, "status").(string); s == "pending" && !flag(r, "replayed") {
			return 1
		}
		return 0
	}
	// add_jot, create_note, create_task, append_to_note
	if flag(r, "replayed") {
		return 0
	}
	return 1
}
