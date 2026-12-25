package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/auth"
)

const (
	// maxBody caps an ordinary write's JSON body.
	maxBody = 1 << 20
	// maxBatchBody caps a bulk write (links.createMany: an import's batch).
	maxBatchBody = 16 << 20
)

// readBody reads at most limit bytes of a JSON body.
func readBody(r *http.Request, limit int64) ([]byte, error) {
	if ct := r.Header.Get("Content-Type"); ct != "" && !strings.HasPrefix(strings.ToLower(ct), "application/json") {
		return nil, &apiError{http.StatusUnsupportedMediaType, "unsupported_media_type", "send the body as application/json"}
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return nil, badRequest("could not read the body")
	}
	if int64(len(b)) > limit {
		return nil, &apiError{http.StatusRequestEntityTooLarge, "too_large", "the body is too large"}
	}
	return b, nil
}

// decodeStrict decodes a JSON object body into v, refusing unknown fields
// and anything after the object.
func decodeStrict(r *http.Request, limit int64, v any) error {
	b, err := readBody(r, limit)
	if err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return badRequest("invalid body: " + jsonProblem(err))
	}
	if dec.More() {
		return badRequest("invalid body: one JSON object expected")
	}
	return nil
}

func jsonProblem(err error) string {
	var syntax *json.SyntaxError
	var typ *json.UnmarshalTypeError
	switch {
	case errors.As(err, &syntax):
		return "not valid JSON"
	case errors.As(err, &typ):
		if typ.Field != "" {
			return fmt.Sprintf("%s has the wrong type", typ.Field)
		}
		return "a value has the wrong type"
	case errors.Is(err, io.EOF):
		return "empty"
	}
	msg := err.Error()
	if strings.HasPrefix(msg, "json: unknown field ") {
		return "unknown field " + strings.TrimPrefix(msg, "json: unknown field ")
	}
	return "not the expected shape"
}

// patch is a presence-aware JSON object: a key left out keeps the column's
// value, a key sent as null sets NULL (as PostgREST's PATCH does).
type patch map[string]json.RawMessage

// decodePatch reads a JSON object whose keys must all be in allowed.
func decodePatch(r *http.Request, allowed ...string) (patch, error) {
	b, err := readBody(r, maxBody)
	if err != nil {
		return nil, err
	}
	var p patch
	dec := json.NewDecoder(bytes.NewReader(b))
	if err := dec.Decode(&p); err != nil || p == nil {
		return nil, badRequest("invalid body: a JSON object is expected")
	}
	if dec.More() {
		return nil, badRequest("invalid body: one JSON object expected")
	}
	ok := map[string]bool{}
	for _, k := range allowed {
		ok[k] = true
	}
	var unknown []string
	for k := range p {
		if !ok[k] {
			unknown = append(unknown, k)
		}
	}
	if len(unknown) > 0 {
		sort.Strings(unknown)
		return nil, badRequest("invalid body: unknown field " + strings.Join(unknown, ", "))
	}
	return p, nil
}

func isNull(raw json.RawMessage) bool { return bytes.Equal(bytes.TrimSpace(raw), []byte("null")) }

func (p patch) has(key string) bool { _, ok := p[key]; return ok }

// field decodes p[key] into a *T: (false, nil) when absent, (true, nil) for null.
func field[T any](p patch, key string) (bool, *T, error) {
	raw, ok := p[key]
	if !ok {
		return false, nil, nil
	}
	if isNull(raw) {
		return true, nil, nil
	}
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		return true, nil, badRequest(key + " has the wrong type")
	}
	return true, &v, nil
}

// uuidField is field for an id column: a UUID or null.
func uuidField(p patch, key string) (bool, *string, error) {
	set, v, err := field[string](p, key)
	if err != nil || v == nil {
		return set, v, err
	}
	id, ok := auth.NormalizeUUID(*v)
	if !ok {
		return true, nil, badRequest(key + " must be a UUID")
	}
	return true, &id, nil
}

// jsonField is field for a jsonb column: any JSON, null meaning SQL NULL.
func jsonField(p patch, key string) (bool, json.RawMessage) {
	raw, ok := p[key]
	if !ok {
		return false, nil
	}
	if isNull(raw) {
		return true, nil
	}
	return true, raw
}

// fieldErr collects the first decoding error of several fields.
type fieldErr struct{ err error }

func (f *fieldErr) str(p patch, key string) (bool, *string) {
	set, v, err := field[string](p, key)
	f.keep(err)
	return set, v
}

func (f *fieldErr) int(p patch, key string) (bool, *int32) {
	set, v, err := field[int32](p, key)
	f.keep(err)
	return set, v
}

func (f *fieldErr) bool(p patch, key string) (bool, *bool) {
	set, v, err := field[bool](p, key)
	f.keep(err)
	return set, v
}

func (f *fieldErr) uuid(p patch, key string) (bool, *string) {
	set, v, err := uuidField(p, key)
	f.keep(err)
	return set, v
}

func (f *fieldErr) strings(p patch, key string) (bool, []string) {
	set, v, err := field[[]string](p, key)
	f.keep(err)
	if v == nil {
		return set, nil
	}
	return set, *v
}

func (f *fieldErr) keep(err error) {
	if f.err == nil && err != nil {
		f.err = err
	}
}

// optUUID checks an optional id from a typed body.
func optUUID(v *string, key string) (*string, error) {
	if v == nil {
		return nil, nil
	}
	id, ok := auth.NormalizeUUID(*v)
	if !ok {
		return nil, badRequest(key + " must be a UUID")
	}
	return &id, nil
}

// uuids checks a list of ids from a typed body.
func uuids(in []string, key string) ([]string, error) {
	out := make([]string, len(in))
	for i, v := range in {
		id, ok := auth.NormalizeUUID(v)
		if !ok {
			return nil, badRequest(key + " must be UUIDs")
		}
		out[i] = id
	}
	return out, nil
}

// pathUUID is a named path segment as a UUID; anything else is a 404.
func pathUUID(r *http.Request, name, what string) (string, error) {
	id, ok := auth.NormalizeUUID(r.PathValue(name))
	if !ok {
		return "", notFound("no such " + what)
	}
	return id, nil
}
