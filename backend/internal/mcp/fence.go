package mcp

import (
	"strings"
	"unicode/utf8"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Fetched text is untrusted (fence.ts): a saved link's title, description
// and content were written by whoever wrote the page. Every tool result
// passes through FenceFetched, which wraps those strings in
// <untrusted_content source="fetched-link">…</untrusted_content>; the fence
// can't be closed from inside, because any `<untrusted_content` or
// `</untrusted_content` in the text has its `<` turned into `&lt;`.

const (
	FenceOpen  = `<untrusted_content source="fetched-link">`
	FenceClose = `</untrusted_content>`
)

var (
	linkFields    = []string{"title", "excerpt", "text"}
	contentFields = []string{"text", "author_name", "quoted_text"}
)

// startsMarker is the lookahead in /<(?=\s*\/?\s*untrusted_content)/gi.
func startsMarker(rest string) bool {
	rest = jscompat.TrimStart(rest)
	rest = strings.TrimPrefix(rest, "/")
	rest = jscompat.TrimStart(rest)
	const word = "untrusted_content"
	if len(rest) < len(word) {
		return false
	}
	head := rest[:len(word)]
	if !utf8.ValidString(head) {
		return false
	}
	return strings.EqualFold(head, word) && isASCII(head)
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

// Fence wraps text in the fence, defusing anything shaped like its tags.
func Fence(text string) string {
	var b strings.Builder
	b.WriteString(FenceOpen)
	for i := 0; i < len(text); i++ {
		if text[i] == '<' && startsMarker(text[i+1:]) {
			b.WriteString("&lt;")
			continue
		}
		b.WriteByte(text[i])
	}
	b.WriteString(FenceClose)
	return b.String()
}

func fenceField(o jscompat.Object, k string) jscompat.Object {
	if v, ok := o.Get(k); ok {
		if s, isStr := v.(string); isStr && s != "" {
			return o.Set(k, Fence(s))
		}
	}
	return o
}

// FenceFetched is a copy of a parsed tool result (jscompat.Parse output)
// with every link's fetched strings fenced: anything that says
// "type": "link" is a link, wherever it sits.
func FenceFetched(v any) any {
	switch x := v.(type) {
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = FenceFetched(e)
		}
		return out
	case jscompat.Object:
		out := make(jscompat.Object, len(x))
		for i, kv := range x {
			out[i] = jscompat.KV{K: kv.K, V: FenceFetched(kv.V)}
		}
		if t, _ := out.Get("type"); t == "link" {
			for _, k := range linkFields {
				out = fenceField(out, k)
			}
			if c, ok := out.Get("content"); ok {
				if co, isObj := c.(jscompat.Object); isObj {
					for _, k := range contentFields {
						co = fenceField(co, k)
					}
					out = out.Set("content", co)
				}
			}
		}
		return out
	}
	return v
}
