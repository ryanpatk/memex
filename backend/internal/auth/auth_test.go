package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Invented for these tests only.
var testSecret = []byte("unit-test-secret-not-used-anywhere-else-0123456789")

const (
	testUser   = "a0000000-0000-4000-8000-00000000000a"
	testIssuer = "https://project.example.test/auth/v1"
)

func claims(mod func(jwt.MapClaims)) jwt.MapClaims {
	now := time.Now()
	c := jwt.MapClaims{
		"sub":  testUser,
		"role": "authenticated",
		"aud":  "authenticated",
		"iss":  testIssuer,
		"iat":  now.Unix(),
		"exp":  now.Add(time.Hour).Unix(),
	}
	if mod != nil {
		mod(c)
	}
	return c
}

func signHS(t *testing.T, c jwt.MapClaims, secret []byte) string {
	t.Helper()
	s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(secret)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestSupabaseHS256(t *testing.T) {
	v, err := NewSupabaseVerifier(SupabaseConfig{HS256Secret: testSecret, Issuer: testIssuer})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	id, err := v.Verify(ctx, signHS(t, claims(nil), testSecret))
	if err != nil || id.UserID != testUser || id.Method != "supabase-jwt" {
		t.Fatalf("valid token: %+v %v", id, err)
	}
	// Upper-case sub is normalised.
	id, err = v.Verify(ctx, signHS(t, claims(func(c jwt.MapClaims) { c["sub"] = strings.ToUpper(testUser) }), testSecret))
	if err != nil || id.UserID != testUser {
		t.Fatalf("upper-case sub: %+v %v", id, err)
	}

	refused := map[string]string{
		"wrong secret": signHS(t, claims(nil), []byte("another-secret-of-sufficient-length-000000")),
		"expired":      signHS(t, claims(func(c jwt.MapClaims) { c["exp"] = time.Now().Add(-time.Hour).Unix() }), testSecret),
		"no exp":       signHS(t, claims(func(c jwt.MapClaims) { delete(c, "exp") }), testSecret),
		"future iat":   signHS(t, claims(func(c jwt.MapClaims) { c["iat"] = time.Now().Add(time.Hour).Unix() }), testSecret),
		"anon role":    signHS(t, claims(func(c jwt.MapClaims) { c["role"] = "anon" }), testSecret),
		"service role": signHS(t, claims(func(c jwt.MapClaims) { c["role"] = "service_role" }), testSecret),
		"wrong aud":    signHS(t, claims(func(c jwt.MapClaims) { c["aud"] = "somebody-else" }), testSecret),
		"wrong iss":    signHS(t, claims(func(c jwt.MapClaims) { c["iss"] = "https://other.example.test/auth/v1" }), testSecret),
		"sub not uuid": signHS(t, claims(func(c jwt.MapClaims) { c["sub"] = "1; DROP TABLE links" }), testSecret),
		"no sub":       signHS(t, claims(func(c jwt.MapClaims) { delete(c, "sub") }), testSecret),
		"garbage":      "not.a.jwt",
		"alg none":     unsignedToken(claims(nil)),
		"tampered":     tamper(signHS(t, claims(nil), testSecret)),
	}
	for name, tok := range refused {
		if _, err := v.Verify(ctx, tok); !errors.Is(err, ErrUnauthorized) {
			t.Errorf("%s: want ErrUnauthorized, got %v", name, err)
		}
	}
}

func unsignedToken(c jwt.MapClaims) string {
	s, _ := jwt.NewWithClaims(jwt.SigningMethodNone, c).SignedString(jwt.UnsafeAllowNoneSignatureType)
	return s
}

// tamper swaps the payload for one naming another user, keeping the signature.
func tamper(tok string) string {
	parts := strings.Split(tok, ".")
	payload, _ := json.Marshal(claims(func(c jwt.MapClaims) { c["sub"] = "b0000000-0000-4000-8000-00000000000b" }))
	parts[1] = base64.RawURLEncoding.EncodeToString(payload)
	return strings.Join(parts, ".")
}

func TestSupabaseConfigChecks(t *testing.T) {
	if _, err := NewSupabaseVerifier(SupabaseConfig{}); err == nil {
		t.Error("no key material should be refused")
	}
	if _, err := NewSupabaseVerifier(SupabaseConfig{HS256Secret: []byte("short")}); err == nil {
		t.Error("a short secret should be refused")
	}
}

func TestSupabaseJWKS(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		enc := base64.RawURLEncoding
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kid": "key-1", "kty": "EC", "crv": "P-256", "alg": "ES256", "use": "sig",
			"x": enc.EncodeToString(key.X.FillBytes(make([]byte, 32))),
			"y": enc.EncodeToString(key.Y.FillBytes(make([]byte, 32))),
		}}})
	}))
	defer srv.Close()

	// HS256 secret configured too: an HS256 token must still need the secret,
	// and an ES256 token is checked against the JWKS only.
	v, err := NewSupabaseVerifier(SupabaseConfig{JWKS: NewJWKS(srv.URL), HS256Secret: testSecret, Issuer: testIssuer})
	if err != nil {
		t.Fatal(err)
	}
	sign := func(kid string, k *ecdsa.PrivateKey) string {
		tok := jwt.NewWithClaims(jwt.SigningMethodES256, claims(nil))
		tok.Header["kid"] = kid
		s, err := tok.SignedString(k)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	ctx := context.Background()
	if id, err := v.Verify(ctx, sign("key-1", key)); err != nil || id.UserID != testUser {
		t.Fatalf("ES256 via JWKS: %+v %v", id, err)
	}
	other, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if _, err := v.Verify(ctx, sign("key-1", other)); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("wrong EC key accepted: %v", err)
	}
	before := hits.Load()
	if _, err := v.Verify(ctx, sign("unknown", key)); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("unknown kid accepted: %v", err)
	}
	// An unknown kid refetches at most once per MinRefresh.
	_, _ = v.Verify(ctx, sign("unknown-2", key))
	if got := hits.Load() - before; got > 1 {
		t.Errorf("unknown kids fetched the JWKS %d times, want at most 1", got)
	}
}

func TestParseJWKSRefusesSymmetricKeys(t *testing.T) {
	if _, err := ParseJWKS([]byte(`{"keys":[{"kty":"oct","k":"c2VjcmV0","kid":"x"}]}`)); err == nil {
		t.Error("an oct key must not be usable")
	}
}

func TestTestTokens(t *testing.T) {
	tt, err := ParseTestTokens("tok-for-user-a-123456=" + testUser + ", tok-for-user-b-123456=B0000000-0000-4000-8000-00000000000B")
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if id, err := tt.Verify(ctx, "tok-for-user-a-123456"); err != nil || id.UserID != testUser || id.Method != "test-token" {
		t.Errorf("token a: %+v %v", id, err)
	}
	if id, err := tt.Verify(ctx, "tok-for-user-b-123456"); err != nil || id.UserID != "b0000000-0000-4000-8000-00000000000b" {
		t.Errorf("token b: %+v %v", id, err)
	}
	for _, bad := range []string{"", "tok-for-user-a-12345", "tok-for-user-a-1234567", "TOK-FOR-USER-A-123456"} {
		if _, err := tt.Verify(ctx, bad); !errors.Is(err, ErrUnauthorized) {
			t.Errorf("%q accepted", bad)
		}
	}
	for _, spec := range []string{"", "short=" + testUser, "long-enough-token-1=not-a-uuid", "no-equals-sign-here"} {
		if _, err := ParseTestTokens(spec); err == nil {
			t.Errorf("ParseTestTokens(%q) should fail", spec)
		}
	}
}

func TestChain(t *testing.T) {
	tt, _ := ParseTestTokens("tok-for-user-a-123456=" + testUser)
	sv, _ := NewSupabaseVerifier(SupabaseConfig{HS256Secret: testSecret})
	c := Chain{tt, sv}
	ctx := context.Background()
	if id, err := c.Verify(ctx, "tok-for-user-a-123456"); err != nil || id.Method != "test-token" {
		t.Errorf("test token via chain: %+v %v", id, err)
	}
	if id, err := c.Verify(ctx, signHS(t, claims(nil), testSecret)); err != nil || id.Method != "supabase-jwt" {
		t.Errorf("jwt via chain: %+v %v", id, err)
	}
	if _, err := c.Verify(ctx, "nope"); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("chain accepted junk: %v", err)
	}
	if _, err := (Chain{}).Verify(ctx, "x"); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("empty chain accepted: %v", err)
	}
}

func TestValidRole(t *testing.T) {
	for _, ok := range []string{"", "authenticated", "memex_app"} {
		if !ValidRole(ok) {
			t.Errorf("%q should be valid", ok)
		}
	}
	for _, bad := range []string{"Authenticated", "a b", "x;drop", `"x"`, strings.Repeat("a", 70)} {
		if ValidRole(bad) {
			t.Errorf("%q should be invalid", bad)
		}
	}
}
