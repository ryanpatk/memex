package agent

import (
	"sort"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

var keptStrings = map[string]bool{"type": true, "id": true, "space_id": true, "source": true, "from": true, "to": true, "timezone": true, "bucket": true, "direction": true}

const (
	auditMaxKeys      = 20
	auditMaxKeptChars = 64
)

// Audit statuses (AUDIT_STATUSES).
const (
	AuditOK          = "ok"
	AuditError       = "error"
	AuditDenied      = "denied"
	AuditInvalid     = "invalid"
	AuditRateLimited = "rate_limited"
)

// SummarizeArgs is summarizeArgs: what the audit log keeps about a call's
// arguments. args is a JSON value as parsed by jscompat.Parse (an Object
// keeps the argument order, which the summary repeats).
func SummarizeArgs(args any) jscompat.Object {
	out := jscompat.Object{}
	obj, ok := args.(jscompat.Object)
	if !ok {
		if m, isMap := args.(map[string]any); isMap {
			keys := make([]string, 0, len(m))
			for k := range m {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				obj = append(obj, jscompat.KV{K: k, V: m[k]})
			}
		} else {
			return out
		}
	}
	// Object.entries lists integer-like keys first, ascending (JS property order).
	obj = jscompat.PropertyOrder(obj)
	if len(obj) > auditMaxKeys {
		obj = obj[:auditMaxKeys]
	}
	for _, kv := range obj {
		name := jscompat.Slice(kv.K, 40)
		switch v := kv.V.(type) {
		case nil, bool:
			out = out.Set(name, v)
		case string:
			switch {
			case kv.K == "cursor":
				out = out.Set(name, "present")
			case keptStrings[kv.K] && jscompat.Len(v) <= auditMaxKeptChars:
				out = out.Set(name, v)
			default:
				out = out.Set(name, jscompat.Object{{K: "chars", V: jscompat.Len(v)}})
			}
		case []any:
			keep := kv.K == "types" && len(v) <= 10
			if keep {
				for _, e := range v {
					s, ok := e.(string)
					if !ok || jscompat.Len(s) > 16 {
						keep = false
						break
					}
				}
			}
			if keep {
				out = out.Set(name, v)
			} else {
				out = out.Set(name, jscompat.Object{{K: "items", V: len(v)}})
			}
		case jscompat.Object:
			out = out.Set(name, jscompat.Object{{K: "items", V: len(v)}})
		default: // numbers
			out = out.Set(name, v)
		}
	}
	return out
}
