package capture

import (
	"bytes"
	"encoding/json"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Request bodies are decoded the way JSON.parse would see them, so typeof
// checks port directly: nil (null or absent), bool, json.Number (number),
// string, []any (array), map[string]any (object).

// DecodeBody decodes a JSON request body with numbers kept as json.Number.
func DecodeBody(data []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	if dec.More() {
		return nil, &json.SyntaxError{}
	}
	return v, nil
}

func utf8Valid(s string) bool { return utf8.ValidString(s) }

// jsNumber is the value of a JSON number as JavaScript holds it.
func jsNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case json.Number:
		f, err := strconv.ParseFloat(string(n), 64)
		if err != nil {
			// Out of range: JavaScript reads ±Infinity.
			if strings.HasPrefix(string(n), "-") {
				return math.Inf(-1), true
			}
			return math.Inf(1), true
		}
		return f, true
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	}
	return 0, false
}

// isInt is `typeof v === 'number' && Number.isInteger(v)`.
func isInt(v any) (float64, bool) {
	f, ok := jsNumber(v)
	if !ok || math.IsInf(f, 0) || math.IsNaN(f) || f != math.Trunc(f) {
		return 0, false
	}
	return f, true
}

// jsString is String(v) for a JSON value.
func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case bool:
		if x {
			return "true"
		}
		return "false"
	case string:
		return x
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			if e != nil {
				parts[i] = jsString(e)
			}
		}
		return strings.Join(parts, ",")
	case map[string]any:
		return "[object Object]"
	}
	if f, ok := jsNumber(v); ok {
		if math.IsInf(f, 1) {
			return "Infinity"
		}
		if math.IsInf(f, -1) {
			return "-Infinity"
		}
		return jsNumberString(f)
	}
	return ""
}

// truthy is JavaScript truthiness for a JSON value.
func truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	}
	if f, ok := jsNumber(v); ok {
		return f != 0 && !math.IsNaN(f)
	}
	return true
}

func strPtr(s string) *string { return &s }
