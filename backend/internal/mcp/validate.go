package mcp

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Argument validation, as the MCP SDK does it with the tools' zod schemas
// (zod 4): driven by the JSON Schema each tool lists, with zod's own
// messages and order, so an agent gets the same "Input validation error: …"
// text from either server. What passes comes back stripped of unknown keys,
// in the schema's key order (zod's output), and is what the tool runs with.

type issue struct {
	path []string
	msg  string
}

func (i issue) String() string {
	if len(i.path) == 0 {
		return i.msg
	}
	return strings.Join(i.path, ".") + ": " + i.msg
}

const maxSafeInt = 9007199254740991

var (
	patternMu    sync.Mutex
	patternCache = map[string]*regexp.Regexp{}
)

func pattern(p string) *regexp.Regexp {
	patternMu.Lock()
	defer patternMu.Unlock()
	if re, ok := patternCache[p]; ok {
		return re
	}
	re := regexp.MustCompile(p)
	patternCache[p] = re
	return re
}

// parsedType is zod's name for a value's type in "received …".
func parsedType(v any) string {
	switch v.(type) {
	case nil:
		return "null"
	case string:
		return "string"
	case bool:
		return "boolean"
	case json.Number:
		return "number"
	case []any:
		return "array"
	case jscompat.Object:
		return "object"
	}
	return "unknown"
}

func received(v any, present bool) string {
	if !present {
		return "undefined"
	}
	return parsedType(v)
}

func num(v any) (float64, bool) {
	n, ok := v.(json.Number)
	if !ok {
		return 0, false
	}
	f, err := strconv.ParseFloat(string(n), 64)
	return f, err == nil
}

func schemaNum(s jscompat.Object, k string) (float64, bool) {
	v, ok := s.Get(k)
	if !ok {
		return 0, false
	}
	return num(v)
}

func joinValues(values []any) string {
	parts := make([]string, len(values))
	for i, v := range values {
		if s, ok := v.(string); ok {
			parts[i] = jscompat.MustStringify(s)
		} else {
			parts[i] = jscompat.MustStringify(v)
		}
	}
	return strings.Join(parts, "|")
}

// validateArgs checks a tools/call's arguments against a tool's input
// schema. It returns the parsed arguments, or the issues joined as the SDK
// joins them.
func validateArgs(schema jscompat.Object, args jscompat.Object) (jscompat.Object, string) {
	out, issues := validateObject(schema, args, nil)
	if len(issues) == 0 {
		return out, ""
	}
	parts := make([]string, len(issues))
	for i, is := range issues {
		parts[i] = is.String()
	}
	return nil, strings.Join(parts, ", ")
}

func with(path []string, k string) []string {
	p := make([]string, len(path), len(path)+1)
	copy(p, path)
	return append(p, k)
}

func validateObject(schema jscompat.Object, obj jscompat.Object, path []string) (jscompat.Object, []issue) {
	props, _ := schema.Get("properties")
	shape, _ := props.(jscompat.Object)
	required := map[string]bool{}
	if req, ok := schema.Get("required"); ok {
		for _, r := range req.([]any) {
			required[r.(string)] = true
		}
	}
	out := jscompat.Object{}
	var issues []issue
	for _, prop := range shape {
		ps := prop.V.(jscompat.Object)
		v, present := obj.Get(prop.K)
		if !present && !required[prop.K] {
			continue
		}
		val, is := validateValue(ps, v, present, with(path, prop.K))
		issues = append(issues, is...)
		if len(is) == 0 && present {
			out = append(out, jscompat.KV{K: prop.K, V: val})
		}
	}
	if ap, ok := schema.Get("additionalProperties"); ok && ap == false {
		var unknown []any
		for _, kv := range obj {
			if _, known := shape.Get(kv.K); !known {
				unknown = append(unknown, kv.K)
			}
		}
		if len(unknown) > 0 {
			keys := make([]string, len(unknown))
			for i, k := range unknown {
				keys[i] = jscompat.MustStringify(k)
			}
			s := ""
			if len(unknown) > 1 {
				s = "s"
			}
			issues = append(issues, issue{path, "Unrecognized key" + s + ": " + strings.Join(keys, ", ")})
		}
	}
	return out, issues
}

func validateValue(s jscompat.Object, v any, present bool, path []string) (any, []issue) {
	if anyOf, ok := s.Get("anyOf"); ok {
		// Only `X | null` (zod .nullable()) appears in memex's schemas.
		if present && v == nil {
			return nil, nil
		}
		for _, alt := range anyOf.([]any) {
			alt := alt.(jscompat.Object)
			if t, _ := alt.Get("type"); t != "null" {
				return validateValue(alt, v, present, path)
			}
		}
	}
	if enum, ok := s.Get("enum"); ok {
		for _, e := range enum.([]any) {
			if present && v == e {
				return v, nil
			}
		}
		return nil, []issue{{path, "Invalid option: expected one of " + joinValues(enum.([]any))}}
	}
	t, _ := s.Get("type")
	typeIssue := func(expected string) []issue {
		return []issue{{path, "Invalid input: expected " + expected + ", received " + received(v, present)}}
	}
	switch t {
	case "string":
		str, ok := v.(string)
		if !ok || !present {
			return nil, typeIssue("string")
		}
		var issues []issue
		if f, _ := s.Get("format"); f == "uuid" {
			p, _ := s.Get("pattern")
			if !pattern(p.(string)).MatchString(str) {
				issues = append(issues, issue{path, "Invalid UUID"})
			}
			return str, issues
		}
		n := jscompat.Len(str)
		if min, ok := schemaNum(s, "minLength"); ok && float64(n) < min {
			issues = append(issues, issue{path, "Too small: expected string to have >=" + jscompat.NumberString(min) + " characters"})
		}
		if max, ok := schemaNum(s, "maxLength"); ok && float64(n) > max {
			issues = append(issues, issue{path, "Too big: expected string to have <=" + jscompat.NumberString(max) + " characters"})
		}
		if p, ok := s.Get("pattern"); ok && !matchJS(p.(string), str) {
			issues = append(issues, issue{path, "Invalid string: must match pattern /" + p.(string) + "/"})
		}
		return str, issues
	case "integer", "number":
		f, ok := num(v)
		if !ok || !present {
			return nil, typeIssue("number")
		}
		var issues []issue
		if t == "integer" {
			if f != math.Trunc(f) {
				return nil, []issue{{path, "Invalid input: expected int, received number"}}
			}
			if f > maxSafeInt {
				issues = append(issues, issue{path, "Too big: expected int to be <=" + jscompat.NumberString(maxSafeInt)})
			}
			if f < -maxSafeInt {
				issues = append(issues, issue{path, "Too small: expected int to be >=" + jscompat.NumberString(-maxSafeInt)})
			}
		}
		if min, ok := schemaNum(s, "minimum"); ok && f < min {
			issues = append(issues, issue{path, "Too small: expected number to be >=" + jscompat.NumberString(min)})
		}
		if max, ok := schemaNum(s, "maximum"); ok && f > max {
			issues = append(issues, issue{path, "Too big: expected number to be <=" + jscompat.NumberString(max)})
		}
		return v, issues
	case "boolean":
		if _, ok := v.(bool); !ok || !present {
			return nil, typeIssue("boolean")
		}
		return v, nil
	case "array":
		arr, ok := v.([]any)
		if !ok || !present {
			return nil, typeIssue("array")
		}
		if max, ok := schemaNum(s, "maxItems"); ok && float64(len(arr)) > max {
			return nil, []issue{{path, "Too big: expected array to have <=" + jscompat.NumberString(max) + " items"}}
		}
		items, _ := s.Get("items")
		itemSchema, _ := items.(jscompat.Object)
		out := make([]any, 0, len(arr))
		var issues []issue
		for i, e := range arr {
			val, is := validateValue(itemSchema, e, true, with(path, strconv.Itoa(i)))
			issues = append(issues, is...)
			out = append(out, val)
		}
		return out, issues
	case "object":
		obj, ok := v.(jscompat.Object)
		if !ok || !present {
			return nil, typeIssue("object")
		}
		return validateObject(s, obj, path)
	}
	return v, nil
}

// matchJS tests a JSON Schema pattern (a JavaScript regex source). memex's
// patterns (dates, idempotency keys, UUIDs) are valid RE2 as written.
func matchJS(p, s string) bool { return pattern(p).MatchString(s) }
