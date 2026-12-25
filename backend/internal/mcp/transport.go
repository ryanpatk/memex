package mcp

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// The MCP SDK's side of a POST (@modelcontextprotocol/server 2.x,
// createMcpHandler): which protocol era a body speaks, the ladder of
// transport errors, then the 2025 transport (SSE answers) or the 2026-07-28
// one (one JSON answer). Messages, codes, statuses and key order are the
// SDK's, as recorded in testdata/golden.json.

const (
	metaVersion      = "io.modelcontextprotocol/protocolVersion"
	metaCapabilities = "io.modelcontextprotocol/clientCapabilities"
	metaClientInfo   = "io.modelcontextprotocol/clientInfo"
	metaServerInfo   = "io.modelcontextprotocol/serverInfo"
)

// Errors the SDK's transport ladder writes (its own key order: error before id).
func ladderError(status, code int, message string, data any, id any) reply {
	e := jscompat.Object{{K: "code", V: code}, {K: "message", V: message}}
	if data != nil {
		e = append(e, jscompat.KV{K: "data", V: data})
	}
	body := jscompat.MustStringify(jscompat.Object{{K: "jsonrpc", V: "2.0"}, {K: "error", V: e}, {K: "id", V: id}})
	return reply{status: status, headers: [][2]string{{"Content-Type", "application/json"}}, body: body}
}

func mismatch(header, body string, id any) reply {
	return ladderError(400, -32020, "Bad Request: the request headers and body disagree: "+body,
		jscompat.Object{{K: "mismatch", V: jscompat.Object{{K: "header", V: header}, {K: "body", V: body}}}}, id)
}

// rpcErr is a JSON-RPC error answered in band.
type rpcErr struct {
	code    int
	message string
}

func errorResponse(id any, e rpcErr) jscompat.Object {
	return jscompat.Object{{K: "jsonrpc", V: "2.0"}, {K: "id", V: id},
		{K: "error", V: jscompat.Object{{K: "code", V: e.code}, {K: "message", V: e.message}}}}
}

func resultResponse(id any, result jscompat.Object) jscompat.Object {
	return jscompat.Object{{K: "result", V: result}, {K: "jsonrpc", V: "2.0"}, {K: "id", V: id}}
}

// ── message shapes ─────────────────────────────────────────────────────────

func validID(v any) bool {
	switch v.(type) {
	case string, json.Number:
		return true
	}
	return false
}

// messageKind is what a JSON-RPC message is: "request", "notification",
// "response", or "" when it isn't a valid message.
func messageKind(v any) string {
	o, ok := v.(jscompat.Object)
	if !ok {
		return ""
	}
	if j, _ := o.Get("jsonrpc"); j != "2.0" {
		return ""
	}
	if params, has := o.Get("params"); has {
		if _, ok := params.(jscompat.Object); !ok {
			return ""
		}
	}
	id, hasID := o.Get("id")
	if m, has := o.Get("method"); has {
		if _, ok := m.(string); !ok {
			return ""
		}
		if !hasID {
			return "notification"
		}
		if validID(id) {
			return "request"
		}
		return ""
	}
	if !hasID || !validID(id) {
		return ""
	}
	if _, ok := o.Get("result"); ok {
		return "response"
	}
	if e, ok := o.Get("error"); ok {
		if eo, ok := e.(jscompat.Object); ok {
			if _, ok := eo.Get("code"); ok {
				return "response"
			}
		}
	}
	return ""
}

func envelope(msg any) (jscompat.Object, bool) {
	meta, ok := get(get(msg, "params"), "_meta").(jscompat.Object)
	return meta, ok
}

func claimsEnvelope(msg any) bool {
	meta, ok := envelope(msg)
	if !ok {
		return false
	}
	_, has := meta.Get(metaVersion)
	return has
}

// envelopeProblem is validateEnvelopeMeta: the first problem with a modern
// request's _meta envelope, as {key, problem}.
func envelopeProblem(meta jscompat.Object) (string, string) {
	for _, k := range []string{metaVersion, metaCapabilities} {
		if _, ok := meta.Get(k); !ok {
			return k, "missing"
		}
	}
	expect := func(v any, want string) string {
		if parsedType(v) == want {
			return ""
		}
		return "Invalid input: expected " + want + ", received " + parsedType(v)
	}
	v, _ := meta.Get(metaVersion)
	if p := expect(v, "string"); p != "" {
		return metaVersion, p
	}
	v, _ = meta.Get(metaCapabilities)
	if p := expect(v, "object"); p != "" {
		return metaCapabilities, p
	}
	if v, ok := meta.Get(metaClientInfo); ok {
		if p := expect(v, "object"); p != "" {
			return metaClientInfo, p
		}
		for _, k := range []string{"name", "version"} {
			f, present := v.(jscompat.Object).Get(k)
			if !present || parsedType(f) != "string" {
				return metaClientInfo, k + ": Invalid input: expected string, received " + received(f, present)
			}
		}
	}
	return "", ""
}

// ── the ladder ─────────────────────────────────────────────────────────────

func (ex *exchange) serve(r *http.Request, body any) reply {
	if !strings.Contains(r.Header.Get("Content-Type"), "application/json") {
		return ladderError(415, -32000, "Unsupported Media Type: Content-Type must be application/json", nil, nil)
	}
	if batch, ok := body.([]any); ok {
		for _, m := range batch {
			if claimsEnvelope(m) {
				return ladderError(400, -32600, "Bad Request: JSON-RPC batches may not contain requests for protocol revision "+firstModernVersion+" or later", nil, nil)
			}
		}
		for _, m := range batch {
			if messageKind(m) == "" {
				return ladderError(400, -32600, "Bad Request: JSON-RPC batch contains an invalid message", nil, nil)
			}
		}
		return ex.serveLegacy(r, batch)
	}
	kind := messageKind(body)
	if kind == "" {
		var id any
		if o, ok := body.(jscompat.Object); ok {
			if v, _ := o.Get("id"); validID(v) {
				id = v
			}
		}
		return ladderError(400, -32600, "Bad Request: the request body is not a valid JSON-RPC message", nil, id)
	}
	if kind == "response" {
		return ex.serveLegacy(r, []any{body})
	}
	id, _ := body.(jscompat.Object).Get("id")
	method := get(body, "method").(string)
	header := r.Header.Get("Mcp-Protocol-Version")
	modernHeader := header != "" && isModernVersion(header)
	meta, hasMeta := envelope(body)
	claim := claimsEnvelope(body)

	if method == "initialize" && kind == "request" {
		valid := false
		if claim {
			k, _ := envelopeProblem(meta)
			valid = k == ""
		}
		if !valid {
			if modernHeader {
				return mismatch(header, "an initialize request (legacy handshake) was sent with a modern MCP-Protocol-Version header", id)
			}
			return ex.serveLegacy(r, []any{body})
		}
	}
	if claim {
		if k, problem := envelopeProblem(meta); k != "" {
			return ladderError(400, -32602, "Invalid _meta envelope for protocol revision "+firstModernVersion+": "+k+": "+problem,
				jscompat.Object{{K: "envelope", V: jscompat.Object{{K: "key", V: k}, {K: "problem", V: problem}}}}, id)
		}
		version, _ := meta.Get(metaVersion)
		v := version.(string)
		if header != "" && header != v {
			return mismatch(header, "the body envelope names protocol version "+v+" but the MCP-Protocol-Version header names "+header, id)
		}
		if mh := r.Header.Get("Mcp-Method"); mh != "" && mh != method {
			return mismatch(mh, "the body names method "+method+" but the Mcp-Method header names "+mh, id)
		}
		return ex.serveModern(r, body.(jscompat.Object), kind, v, header)
	}
	if modernHeader {
		var missing []any
		if !hasMeta {
			missing = []any{"_meta"}
		} else {
			for _, k := range []string{metaVersion, metaCapabilities} {
				if _, ok := meta.Get(k); !ok {
					missing = append(missing, k)
				}
			}
		}
		names := make([]string, len(missing))
		for i, m := range missing {
			names[i] = m.(string)
		}
		return ladderError(400, -32602, "Invalid params: the MCP-Protocol-Version header names protocol revision "+header+", but the request is missing the required per-request envelope key(s): "+strings.Join(names, ", "),
			jscompat.Object{{K: "envelope", V: jscompat.Object{{K: "missing", V: missing}}}}, id)
	}
	return ex.serveLegacy(r, []any{body})
}

// ── 2026-07-28: one request, one JSON answer ───────────────────────────────

func (ex *exchange) serveModern(r *http.Request, msg jscompat.Object, kind, version, header string) reply {
	id, _ := msg.Get("id")
	supported := false
	for _, v := range ModernProtocolVersions {
		supported = supported || v == version
	}
	if !supported {
		list := make([]any, len(ModernProtocolVersions))
		for i, v := range ModernProtocolVersions {
			list[i] = v
		}
		return ladderError(400, -32022, "Unsupported protocol version: "+version,
			jscompat.Object{{K: "supported", V: list}, {K: "requested", V: version}}, id)
	}
	if kind == "notification" {
		return reply{status: http.StatusAccepted}
	}
	method := get(msg, "method").(string)
	if header == "" {
		return mismatch("(missing)", "the body envelope names protocol version "+version+" but the required MCP-Protocol-Version header is absent", id)
	}
	if r.Header.Get("Mcp-Method") == "" {
		return mismatch("(missing)", "the body names method "+method+" but the required Mcp-Method header is absent", id)
	}
	if method == "tools/call" {
		if name, ok := get(get(msg, "params"), "name").(string); ok {
			mn := r.Header.Get("Mcp-Name")
			quoted := jscompat.MustStringify(name)
			if mn == "" {
				return mismatch("(missing)", "the body carries params.name="+quoted+" but the required Mcp-Name header is absent", id)
			}
			if mn != name {
				return mismatch(mn, "the body carries params.name="+quoted+" but the Mcp-Name header names "+jscompat.MustStringify(mn), id)
			}
		}
	}
	params, _ := msg.Get("params")
	var result jscompat.Object
	cacheable := false
	switch method {
	case "server/discover":
		result = jscompat.Object{
			{K: "supportedVersions", V: []any{firstModernVersion}},
			{K: "capabilities", V: capabilities()},
			{K: "instructions", V: Instructions(ex.p.Scope)},
		}
		cacheable = true
	case "tools/list":
		result = jscompat.Object{{K: "tools", V: listedTools(ex.p.Scope)}}
		cacheable = true
	case "tools/call":
		res, e, _ := ex.toolsCall(params)
		if e != nil {
			return jsonReply(200, errorResponse(id, *e))
		}
		result = res
	default:
		return jsonReply(404, errorResponse(id, rpcErr{-32601, "Method not found"}))
	}
	result = append(result, jscompat.KV{K: "resultType", V: "complete"})
	if cacheable {
		result = append(result, jscompat.KV{K: "ttlMs", V: 0}, jscompat.KV{K: "cacheScope", V: "private"})
	}
	result = append(result, jscompat.KV{K: "_meta", V: jscompat.Object{{K: metaServerInfo, V: ServerInfo}}})
	return jsonReply(200, resultResponse(id, result))
}

func jsonReply(status int, v any) reply {
	return reply{status: status, headers: [][2]string{{"Content-Type", "application/json"}}, body: jscompat.MustStringify(v)}
}

func capabilities() jscompat.Object {
	return jscompat.Object{{K: "tools", V: jscompat.Object{{K: "listChanged", V: true}}}}
}

// ── 2025: the Streamable HTTP transport, answers as SSE ────────────────────

func (ex *exchange) serveLegacy(r *http.Request, messages []any) reply {
	accept := r.Header.Get("Accept")
	if !strings.Contains(accept, "application/json") || !strings.Contains(accept, "text/event-stream") {
		return ladderError(406, -32000, "Not Acceptable: Client must accept both application/json and text/event-stream", nil, nil)
	}
	hasInit := false
	for _, m := range messages {
		if messageKind(m) == "request" && get(m, "method") == "initialize" {
			hasInit = true
		}
	}
	if hasInit && len(messages) > 1 {
		return ladderError(400, -32600, "Invalid Request: Only one initialization request is allowed", nil, nil)
	}
	if !hasInit {
		if v := r.Header.Get("Mcp-Protocol-Version"); v != "" && !contains(LegacyProtocolVersions, v) {
			return ladderError(400, -32000, "Bad Request: Unsupported protocol version: "+v+" (supported versions: "+strings.Join(LegacyProtocolVersions, ", ")+")", nil, nil)
		}
	}
	type answer struct {
		msg     jscompat.Object
		touched bool
	}
	var answers []answer
	for _, m := range messages {
		if messageKind(m) != "request" {
			continue
		}
		msg, touched := ex.legacyRequest(m.(jscompat.Object))
		answers = append(answers, answer{msg, touched})
	}
	if len(answers) == 0 {
		return reply{status: http.StatusAccepted}
	}
	// The SDK writes each answer as it completes: those that waited on the
	// database come after those that didn't.
	var b strings.Builder
	for _, pass := range []bool{false, true} {
		for _, a := range answers {
			if a.touched == pass {
				b.WriteString("event: message\ndata: ")
				b.WriteString(jscompat.MustStringify(a.msg))
				b.WriteString("\n\n")
			}
		}
	}
	return reply{status: 200, headers: [][2]string{
		{"Content-Type", "text/event-stream"},
		{"Cache-Control", "no-cache, no-transform"},
		{"Connection", "keep-alive"},
		{"X-Accel-Buffering", "no"},
	}, body: b.String()}
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func (ex *exchange) legacyRequest(msg jscompat.Object) (jscompat.Object, bool) {
	id, _ := msg.Get("id")
	params, _ := msg.Get("params")
	switch get(msg, "method") {
	case "initialize":
		if issues := initializeIssues(params); len(issues) > 0 {
			return errorResponse(id, rpcErr{-32603, zodIssuesJSON(issues)}), false
		}
		requested := get(params, "protocolVersion").(string)
		version := LegacyProtocolVersions[0]
		if contains(LegacyProtocolVersions, requested) {
			version = requested
		}
		return resultResponse(id, jscompat.Object{
			{K: "protocolVersion", V: version},
			{K: "capabilities", V: capabilities()},
			{K: "serverInfo", V: ServerInfo},
			{K: "instructions", V: Instructions(ex.p.Scope)},
		}), false
	case "ping":
		return resultResponse(id, jscompat.Object{}), false
	case "tools/list":
		return resultResponse(id, jscompat.Object{{K: "tools", V: listedTools(ex.p.Scope)}}), false
	case "tools/call":
		res, e, touched := ex.toolsCall(params)
		if e != nil {
			return errorResponse(id, *e), touched
		}
		return resultResponse(id, res), touched
	}
	return errorResponse(id, rpcErr{-32601, "Method not found"}), false
}

// ── request params (the SDK's zod request schemas) ─────────────────────────

type zodIssue struct {
	expected string
	path     []string
	received string
}

func (z zodIssue) object() jscompat.Object {
	path := make([]any, len(z.path))
	for i, p := range z.path {
		path[i] = p
	}
	return jscompat.Object{
		{K: "expected", V: z.expected},
		{K: "code", V: "invalid_type"},
		{K: "path", V: path},
		{K: "message", V: "Invalid input: expected " + z.expected + ", received " + z.received},
	}
}

// zodIssuesJSON is JSON.stringify(issues, null, 2).
func zodIssuesJSON(issues []zodIssue) string {
	list := make([]any, len(issues))
	for i, z := range issues {
		list[i] = z.object()
	}
	var out bytes.Buffer
	if err := json.Indent(&out, []byte(jscompat.MustStringify(list)), "", "  "); err != nil {
		return jscompat.MustStringify(list)
	}
	return out.String()
}

func typeIssue(v any, present bool, want string, path ...string) []zodIssue {
	got := received(v, present)
	if got == want || (want == "record" && got == "object") {
		return nil
	}
	return []zodIssue{{expected: want, path: path, received: got}}
}

func initializeIssues(params any) []zodIssue {
	p, ok := params.(jscompat.Object)
	if !ok {
		return typeIssue(params, params != nil, "object", "params")
	}
	var out []zodIssue
	v, has := p.Get("protocolVersion")
	out = append(out, typeIssue(v, has, "string", "params", "protocolVersion")...)
	v, has = p.Get("capabilities")
	out = append(out, typeIssue(v, has, "object", "params", "capabilities")...)
	v, has = p.Get("clientInfo")
	if info, ok := v.(jscompat.Object); ok {
		for _, k := range []string{"name", "version"} {
			f, present := info.Get(k)
			out = append(out, typeIssue(f, present, "string", "params", "clientInfo", k)...)
		}
	} else {
		out = append(out, typeIssue(v, has, "object", "params", "clientInfo")...)
	}
	return out
}

// toolsCall is the SDK's tools/call handler around runTool: request shape,
// tool lookup (a tool the scope can't use isn't registered), argument
// validation, then the run. It reports whether the run touched storage.
func (ex *exchange) toolsCall(params any) (jscompat.Object, *rpcErr, bool) {
	p, _ := params.(jscompat.Object)
	name, hasName := p.Get("name")
	issues := typeIssue(name, hasName, "string", "params", "name")
	args, hasArgs := p.Get("arguments")
	if hasArgs {
		issues = append(issues, typeIssue(args, true, "record", "params", "arguments")...)
	}
	if len(issues) > 0 {
		return nil, &rpcErr{-32602, "Invalid tools/call request: " + zodIssuesJSON(issues)}, false
	}
	t, ok := toolByName[name.(string)]
	if !ok || !agent.ScopeAllows(ex.p.Scope, t.Access) {
		return nil, &rpcErr{-32602, "Tool " + name.(string) + " not found"}, false
	}
	argObj, _ := args.(jscompat.Object)
	if argObj == nil {
		argObj = jscompat.Object{}
	}
	parsed, problem := validateArgs(t.Schema, argObj)
	if problem != "" {
		return jscompat.Object{
			{K: "content", V: []any{textContent("Input validation error: Invalid arguments for tool " + t.Name + ": " + problem)}},
			{K: "isError", V: true},
		}, nil, false
	}
	res, touched := ex.callTool(t, parsed)
	return res, nil, touched
}
