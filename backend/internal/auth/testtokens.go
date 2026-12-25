package auth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"strings"
)

// TestTokens maps fixed bearer tokens to users, for local development and
// the parity test only: config refuses them when APP_ENV=production. Tokens
// are compared as SHA-256 digests in constant time, so neither a token's
// length nor its prefix leaks through timing.
type TestTokens struct {
	entries []testToken
}

type testToken struct {
	digest [32]byte
	userID string
}

// MinTestTokenLength keeps test tokens from being guessable words.
const MinTestTokenLength = 16

// ParseTestTokens reads "token=user-uuid,token2=user-uuid2".
func ParseTestTokens(spec string) (*TestTokens, error) {
	t := &TestTokens{}
	for _, pair := range strings.Split(spec, ",") {
		pair = strings.TrimSpace(pair)
		if pair == "" {
			continue
		}
		token, user, ok := strings.Cut(pair, "=")
		if !ok {
			return nil, fmt.Errorf("AUTH_TEST_TOKENS: an entry has no '=' (want token=user-uuid)")
		}
		token = strings.TrimSpace(token)
		if len(token) < MinTestTokenLength {
			return nil, fmt.Errorf("AUTH_TEST_TOKENS: a token is shorter than %d characters", MinTestTokenLength)
		}
		id, valid := NormalizeUUID(user)
		if !valid {
			return nil, fmt.Errorf("AUTH_TEST_TOKENS: a user id is not a UUID")
		}
		t.entries = append(t.entries, testToken{digest: sha256.Sum256([]byte(token)), userID: id})
	}
	if len(t.entries) == 0 {
		return nil, fmt.Errorf("AUTH_TEST_TOKENS: no tokens")
	}
	return t, nil
}

// Len is how many tokens are configured.
func (t *TestTokens) Len() int { return len(t.entries) }

// Verify implements Verifier.
func (t *TestTokens) Verify(_ context.Context, token string) (Identity, error) {
	digest := sha256.Sum256([]byte(token))
	match := ""
	for _, e := range t.entries {
		if subtle.ConstantTimeCompare(digest[:], e.digest[:]) == 1 {
			match = e.userID
		}
	}
	if match == "" {
		return Identity{}, fmt.Errorf("%w: not a test token", ErrUnauthorized)
	}
	return Identity{UserID: match, Method: "test-token"}, nil
}
