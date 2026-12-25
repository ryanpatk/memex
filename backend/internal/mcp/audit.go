package mcp

import (
	"bytes"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/agent"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// AuditRow is one mcp_audit_log row (user_id is stamped by the writer).
// Field order and JSON names are the table's and handler.ts's.
type AuditRow struct {
	TokenID     string          `json:"token_id"`
	ClientName  string          `json:"client_name"`
	Method      string          `json:"method"`
	Tool        *string         `json:"tool"`
	ArgsSummary jscompat.Object `json:"args_summary"`
	Status      string          `json:"status"`
	Error       *string         `json:"error"`
	ResultCount *int            `json:"result_count"`
	DurationMS  *int64          `json:"duration_ms"`
	// ResultRef is what a write produced ("note:<id>", "proposal:<id>"); ids only.
	ResultRef *string `json:"result_ref,omitempty"`
}

// toolOutcome is what a tool run reports about itself.
type toolOutcome struct {
	tool   string
	status string
	err    *string
	count  *int
	ref    *string
	ms     int64
}

// responseInfo is what the reply said to one request id.
type responseInfo struct {
	errCode    *string // the code as written, for "<code> <message>"
	errMessage *string
	hasError   bool
	isError    bool
	text       *string
}

func strp(s string) *string { return &s }

// clip is handler.ts's clip: at most n UTF-16 units, "…" when cut.
func clip(s string, n int) string {
	if jscompat.Len(s) > n {
		return jscompat.Slice(s, n-1) + "…"
	}
	return s
}

// responsesByID reads the JSON-RPC responses in a reply (JSON or SSE), by
// JSON.stringify(id), as handler.ts's responsesById does.
func responsesByID(contentType, body string) map[string]responseInfo {
	out := map[string]responseInfo{}
	var payloads []any
	if strings.Contains(contentType, "text/event-stream") {
		for _, line := range strings.Split(body, "\n") {
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			if v, err := jscompat.Parse([]byte(jscompat.Trim(line[5:]))); err == nil {
				payloads = append(payloads, v)
			}
		}
	} else if body != "" {
		v, err := jscompat.Parse([]byte(body))
		if err != nil {
			return out
		}
		payloads = append(payloads, v)
	}
	var flat []any
	for _, p := range payloads {
		if arr, ok := p.([]any); ok {
			flat = append(flat, arr...)
		} else {
			flat = append(flat, p)
		}
	}
	for _, p := range flat {
		m, ok := p.(jscompat.Object)
		if !ok {
			continue
		}
		id, has := m.Get("id")
		if !has || id == nil {
			continue
		}
		info := responseInfo{}
		if e, ok := m.Get("error"); ok && e != nil {
			info.hasError = true
			if eo, ok := e.(jscompat.Object); ok {
				if c, ok := eo.Get("code"); ok && c != nil {
					info.errCode = strp(jsString(c))
				}
				if msg, ok := eo.Get("message"); ok && msg != nil {
					info.errMessage = strp(jsString(msg))
				}
			}
		}
		if r, ok := m.Get("result"); ok {
			if ro, ok := r.(jscompat.Object); ok {
				if ie, _ := ro.Get("isError"); ie == true {
					info.isError = true
				}
				if content, ok := ro.Get("content"); ok {
					if arr, ok := content.([]any); ok {
						for _, c := range arr {
							if t, _ := get(c, "type").(string); t == "text" {
								if txt, ok := get(c, "text").(string); ok {
									info.text = &txt
								}
								break
							}
						}
					}
				}
			}
		}
		out[jscompat.MustStringify(id)] = info
	}
	return out
}

// jsString is String(v) for a JSON value.
func jsString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return strings.Trim(jscompat.MustStringify(v), `"`)
}

// buildAuditRows is one row per message the client sent, completed from the
// reply and the tools' own reports (handler.ts buildAuditRows).
func buildAuditRows(p Principal, messages []any, responses map[string]responseInfo, outcomes []*toolOutcome) []AuditRow {
	pending := append([]*toolOutcome(nil), outcomes...)
	rows := make([]AuditRow, 0, len(messages))
	for _, msg := range messages {
		obj, _ := msg.(jscompat.Object)
		method, isStr := get(obj, "method").(string)
		row := AuditRow{TokenID: p.TokenID, ClientName: p.ClientName, Method: "(invalid)", ArgsSummary: jscompat.Object{}, Status: agent.AuditInvalid}
		if !isStr {
			rows = append(rows, row)
			continue
		}
		row.Method = clip(method, 100)
		row.Status = agent.AuditOK
		params, _ := get(obj, "params").(jscompat.Object)
		if params == nil {
			params = jscompat.Object{}
		}
		var res *responseInfo
		if id, has := obj.Get("id"); has && id != nil {
			if r, ok := responses[jscompat.MustStringify(id)]; ok {
				res = &r
			}
		}
		if row.Method == "initialize" {
			info, _ := params.Get("clientInfo")
			var pv, client any
			if s, ok := get(params, "protocolVersion").(string); ok {
				pv = clip(s, 32)
			}
			if s, ok := get(info, "name").(string); ok {
				client = clip(s, 64)
			}
			row.ArgsSummary = jscompat.Object{{K: "protocol_version", V: pv}, {K: "client", V: client}}
		}
		if row.Method == "tools/call" {
			var tool *string
			if s, ok := get(params, "name").(string); ok {
				tool = strp(clip(s, 100))
			}
			row.Tool = tool
			args, _ := params.Get("arguments")
			row.ArgsSummary = agent.SummarizeArgs(args)
			var outcome *toolOutcome
			for i, o := range pending {
				if tool != nil && o.tool == *tool {
					outcome = o
					pending = append(pending[:i], pending[i+1:]...)
					break
				}
			}
			var access string
			if tool != nil {
				if t, ok := toolByName[*tool]; ok {
					access = t.Access
				}
			}
			switch {
			case outcome != nil:
				row.Status = outcome.status
				row.Error = outcome.err
				row.ResultCount = outcome.count
				ms := outcome.ms
				row.DurationMS = &ms
				if outcome.ref != nil && *outcome.ref != "" {
					row.ResultRef = outcome.ref
				}
			case access != "" && !agent.ScopeAllows(p.Scope, access):
				row.Status = agent.AuditDenied
				row.Error = strp("scope " + p.Scope + " does not allow " + access + " tools")
			case res != nil && (res.hasError || res.isError):
				row.Status = agent.AuditError
				msg := "error"
				switch {
				case res.errMessage != nil:
					msg = *res.errMessage
				case res.text != nil:
					msg = *res.text
				}
				row.Error = strp(clip(msg, 200))
			}
			rows = append(rows, row)
			continue
		}
		if res != nil && res.hasError {
			row.Status = agent.AuditError
			code, message := "", ""
			if res.errCode != nil {
				code = *res.errCode
			}
			if res.errMessage != nil {
				message = *res.errMessage
			}
			row.Error = strp(clip(jscompat.Trim(code+" "+message), 200))
		}
		rows = append(rows, row)
	}
	return rows
}

// singleRow is one audit row for something refused before any message ran.
func singleRow(p Principal, method, status, errText string) AuditRow {
	return AuditRow{TokenID: p.TokenID, ClientName: p.ClientName, Method: method, ArgsSummary: jscompat.Object{}, Status: status, Error: &errText}
}

func trimBOM(b []byte) []byte { return bytes.TrimPrefix(b, []byte("\xef\xbb\xbf")) }
