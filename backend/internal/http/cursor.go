package httpapi

import (
	"encoding/base64"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/auth"
)

// cursor is a keyset position: the last row's sort key and id, plus the
// ordering it belongs to, so a cursor from one ordering can't be replayed
// against another. Clients treat it as opaque.
type cursor struct {
	Order string `json:"o"`
	Key   string `json:"k"`
	ID    string `json:"id"`
}

func encodeCursor(c cursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

// decodeCursor reads s for ordering order. Empty s is no cursor.
func decodeCursor(s, order string) (*cursor, error) {
	if s == "" {
		return nil, nil
	}
	if len(s) > 512 {
		return nil, badRequest("cursor is too long")
	}
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil, badRequest("cursor is not valid")
	}
	var c cursor
	if err := json.Unmarshal(raw, &c); err != nil || !auth.IsUUID(c.ID) || c.Order != order {
		return nil, badRequest("cursor is not valid for this ordering")
	}
	// The key goes into a ::timestamptz or ::bigint cast; check its form here
	// so a forged cursor is a 400, not a database error.
	switch order {
	case "created", "changed", "deletions":
		if c.Key != "infinity" || order != "created" {
			if _, err := time.Parse(time.RFC3339Nano, c.Key); err != nil {
				return nil, badRequest("cursor is not valid")
			}
		}
	case "manual":
		if _, err := strconv.ParseInt(c.Key, 10, 64); err != nil {
			return nil, badRequest("cursor is not valid")
		}
	default:
		return nil, badRequest("cursor is not valid")
	}
	return &c, nil
}

// parseTime accepts the ISO times clients send (Date.toISOString(), or
// Postgres' own "+00:00" form) and returns it for a ::timestamptz cast.
func parseTime(name, v string) (*string, error) {
	if v == "" {
		return nil, nil
	}
	if _, err := time.Parse(time.RFC3339Nano, strings.Replace(v, " ", "+", 1)); err != nil {
		return nil, badRequest(name + " must be an ISO 8601 time with a zone")
	}
	v = strings.Replace(v, " ", "+", 1) // a '+' sent unescaped in a query string
	return &v, nil
}
