// Package auth answers "who is this request for?" and carries the answer
// down to the database.
//
// Phases 1–4 accept a Supabase access token (the session the web app and the
// iPhone app already hold), verified with the project's JWT secret (HS256)
// and/or its JWKS (ES256/RS256 signing keys); built-in Go sessions replace it
// later. Outside production, fixed test bearer tokens can stand in for a user
// (AUTH_TEST_TOKENS), for local runs and the parity test.
package auth

import (
	"context"
	"errors"
	"regexp"
	"strings"
)

// ErrUnauthorized is every reason a token is refused. The reason itself is
// logged, never sent to the client.
var ErrUnauthorized = errors.New("unauthorized")

// Identity is the signed-in user a request acts for.
type Identity struct {
	// UserID is auth.users.id (a UUID, lower case).
	UserID string
	// Method says how it was proven: "supabase-jwt" or "test-token".
	Method string
}

// Verifier turns a bearer token into an Identity, or fails with an error
// wrapping ErrUnauthorized.
type Verifier interface {
	Verify(ctx context.Context, token string) (Identity, error)
}

type ctxKey struct{}

// WithIdentity stores the request's user in its context.
func WithIdentity(ctx context.Context, id Identity) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}

// FromContext is the request's user, if the auth middleware let it through.
func FromContext(ctx context.Context) (Identity, bool) {
	id, ok := ctx.Value(ctxKey{}).(Identity)
	return id, ok && id.UserID != ""
}

var uuidRE = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// IsUUID reports whether s is a canonical lower-case UUID.
func IsUUID(s string) bool { return uuidRE.MatchString(s) }

// NormalizeUUID lower-cases s and reports whether it is then a UUID.
func NormalizeUUID(s string) (string, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	return s, IsUUID(s)
}

// Chain tries each verifier in turn and returns the first success.
type Chain []Verifier

// Verify implements Verifier.
func (c Chain) Verify(ctx context.Context, token string) (Identity, error) {
	var errs []error
	for _, v := range c {
		id, err := v.Verify(ctx, token)
		if err == nil {
			return id, nil
		}
		errs = append(errs, err)
	}
	if len(errs) == 0 {
		return Identity{}, errors.Join(ErrUnauthorized, errors.New("no verifier configured"))
	}
	return Identity{}, errors.Join(append([]error{ErrUnauthorized}, errs...)...)
}
