package jscompat

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strings"
)

// Object is a JSON object that keeps its keys in insertion order, the way a
// JavaScript object literal does, so Stringify writes the same bytes as
// JSON.stringify. A nil *Object... is never produced; an empty Object is {}.
type Object []KV

// KV is one member of an Object.
type KV struct {
	K string
	V any
}

// Set replaces the value of k, or appends it (as `obj[k] = v` does).
func (o Object) Set(k string, v any) Object {
	for i := range o {
		if o[i].K == k {
			o[i].V = v
			return o
		}
	}
	return append(o, KV{k, v})
}

// Get returns the value of k.
func (o Object) Get(k string) (any, bool) {
	for _, kv := range o {
		if kv.K == k {
			return kv.V, true
		}
	}
	return nil, false
}

// MarshalJSON writes the members in order.
func (o Object) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, kv := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, err := Stringify(kv.K)
		if err != nil {
			return nil, err
		}
		b.WriteString(k)
		b.WriteByte(':')
		v, err := Stringify(kv.V)
		if err != nil {
			return nil, err
		}
		b.WriteString(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// Stringify is JSON.stringify: no HTML escaping, U+2028 and U+2029 written
// as themselves, control characters as JavaScript escapes them.
func Stringify(v any) (string, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return "", err
	}
	out := strings.TrimSuffix(b.String(), "\n")
	if strings.Contains(out, `\u202`) {
		out = unescapeLineSeparators(out)
	}
	return out, nil
}

// MustStringify is Stringify for values that always encode.
func MustStringify(v any) string {
	s, err := Stringify(v)
	if err != nil {
		panic(err)
	}
	return s
}

// unescapeLineSeparators turns encoding/json's \u2028 and \u2029 back into
// the characters (only where the backslash is a real escape, not an
// escaped backslash before the letters).
func unescapeLineSeparators(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+5 < len(s) && s[i+1] == 'u' && s[i+2] == '2' && s[i+3] == '0' && s[i+4] == '2' && (s[i+5] == '8' || s[i+5] == '9') {
			if s[i+5] == '8' {
				b.WriteString("\u2028")
			} else {
				b.WriteString("\u2029")
			}
			i += 5
			continue
		}
		if s[i] == '\\' && i+1 < len(s) {
			b.WriteByte(s[i])
			b.WriteByte(s[i+1])
			i++
			continue
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

// Parse reads JSON into Object (ordered), []any, string, json.Number (in
// JavaScript's canonical form, NumberString), bool or nil, keeping key order so a value can be re-written unchanged. Like
// JSON.parse, a repeated key keeps its first position and last value.
func Parse(data []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	v, err := parseValue(dec)
	if err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, fmt.Errorf("jscompat: trailing data after JSON value")
	}
	return v, nil
}

func parseValue(dec *json.Decoder) (any, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch t := tok.(type) {
	case json.Delim:
		switch t {
		case '{':
			obj := Object{}
			for dec.More() {
				kt, err := dec.Token()
				if err != nil {
					return nil, err
				}
				k, _ := kt.(string)
				v, err := parseValue(dec)
				if err != nil {
					return nil, err
				}
				obj = obj.Set(k, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			return PropertyOrder(obj), nil
		case '[':
			arr := []any{}
			for dec.More() {
				v, err := parseValue(dec)
				if err != nil {
					return nil, err
				}
				arr = append(arr, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			return arr, nil
		}
		return nil, fmt.Errorf("jscompat: unexpected %v", t)
	case json.Number:
		return jsNumber(t), nil
	default:
		return t, nil
	}
}

// PropertyOrder reorders members as JavaScript enumerates them: array-index
// keys ("0", "1", …) first in numeric order, then the rest in insertion order.
func PropertyOrder(o Object) Object {
	var idx, rest Object
	for _, kv := range o {
		if isArrayIndex(kv.K) {
			idx = append(idx, kv)
		} else {
			rest = append(rest, kv)
		}
	}
	if len(idx) == 0 {
		return o
	}
	sort.SliceStable(idx, func(i, j int) bool {
		if len(idx[i].K) != len(idx[j].K) {
			return len(idx[i].K) < len(idx[j].K)
		}
		return idx[i].K < idx[j].K
	})
	return append(idx, rest...)
}

func isArrayIndex(k string) bool {
	if k == "" || len(k) > 10 || (len(k) > 1 && k[0] == '0') {
		return false
	}
	for _, c := range k {
		if c < '0' || c > '9' {
			return false
		}
	}
	return len(k) < 10 || k <= "4294967294"
}
