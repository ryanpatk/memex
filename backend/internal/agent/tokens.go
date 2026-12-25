package agent

import (
	"regexp"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Agent tokens (tokens.ts): `mxa_` + 43 base64url characters; only the
// SHA-256 hex is stored.
const AgentTokenPrefix = "mxa_"

var agentTokenRE = regexp.MustCompile(`^mxa_[A-Za-z0-9_-]{43}$`)

// Scopes.
const (
	ScopeRead      = "read"
	ScopeReadWrite = "read_write"
)

// Tool access levels.
const (
	AccessRead  = "read"
	AccessWrite = "write"
)

// IsScope is isAgentScope.
func IsScope(v string) bool { return v == ScopeRead || v == ScopeReadWrite }

// ScopeAllows is scopeAllows.
func ScopeAllows(scope, access string) bool {
	if access == AccessRead {
		return scope == ScopeRead || scope == ScopeReadWrite
	}
	return scope == ScopeReadWrite
}

// ScopeList is scopeList: the scopes advertised to the MCP layer.
func ScopeList(scope string) []string {
	if scope == ScopeReadWrite {
		return []string{AccessRead, AccessWrite}
	}
	return []string{AccessRead}
}

// TokenRow is an agent_tokens row as auth reads it (never the hash).
type TokenRow struct {
	ID         string  `json:"id"`
	UserID     string  `json:"user_id"`
	ClientName string  `json:"client_name"`
	Scope      string  `json:"scope"`
	ExpiresAt  *string `json:"expires_at"`
	RevokedAt  *string `json:"revoked_at"`
	LastUsedAt *string `json:"last_used_at"`
}

// TokenCheck is checkAgentToken's answer: OK with Scope, or Reason
// (revoked · expired · invalid).
type TokenCheck struct {
	OK     bool
	Scope  string
	Reason string
}

// CheckAgentToken is checkAgentToken: whether a found token may be used now.
// Revocation wins over everything.
func CheckAgentToken(row TokenRow, now time.Time) TokenCheck {
	if row.RevokedAt != nil && *row.RevokedAt != "" {
		return TokenCheck{Reason: "revoked"}
	}
	if row.ExpiresAt != nil && *row.ExpiresAt != "" {
		if ms, ok := dateParse(*row.ExpiresAt); ok && ms <= now.UnixMilli() {
			return TokenCheck{Reason: "expired"}
		}
	}
	if !IsUUID(row.UserID) || !IsScope(row.Scope) {
		return TokenCheck{Reason: "invalid"}
	}
	return TokenCheck{OK: true, Scope: row.Scope}
}

var bearerRE = regexp.MustCompile(`(?i)^(?:Bearer\s+)?(\S+)\s*$`)

// AgentBearerToken is agentBearerToken: the token in `Authorization: Bearer
// mxa_…` (or a bare `mxa_…`), or "" when it isn't shaped like one.
func AgentBearerToken(header string) string {
	m := bearerRE.FindStringSubmatch(jscompat.Trim(header))
	if m == nil || !agentTokenRE.MatchString(m[1]) {
		return ""
	}
	return m[1]
}

var clientCtrlRE = regexp.MustCompile("[\u0000-\u001f\u007f]")

// NormalizeClientName is normalizeClientName: short and printable, or "" / false.
func NormalizeClientName(v any) (string, bool) {
	s, ok := v.(string)
	if !ok {
		return "", false
	}
	name := jscompat.Trim(jscompat.CollapseSpace(clientCtrlRE.ReplaceAllString(s, "")))
	if n := jscompat.Len(name); n < 1 || n > 80 {
		return "", false
	}
	return strings.Clone(name), true
}
