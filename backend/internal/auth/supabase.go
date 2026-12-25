package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// SupabaseConfig says how to check a Supabase access token. At least one of
// HS256Secret (the project's legacy JWT secret) and JWKS (its signing keys,
// <SUPABASE_URL>/auth/v1/.well-known/jwks.json) must be set; with both, a
// token is checked against whichever its `alg` names.
type SupabaseConfig struct {
	HS256Secret []byte
	JWKS        *JWKS
	// Issuer, when set, must equal the token's iss (<SUPABASE_URL>/auth/v1).
	Issuer string
	// Audience the token must carry; Supabase signs "authenticated".
	Audience string
	// Leeway allowed on exp/nbf/iat for clock skew.
	Leeway time.Duration
	// Now is the clock (tests); time.Now when nil.
	Now func() time.Time
}

// SupabaseVerifier checks Supabase access tokens.
type SupabaseVerifier struct {
	cfg    SupabaseConfig
	parser *jwt.Parser
}

type supabaseClaims struct {
	jwt.RegisteredClaims
	Role string `json:"role"`
}

// NewSupabaseVerifier checks the config and builds the verifier.
func NewSupabaseVerifier(cfg SupabaseConfig) (*SupabaseVerifier, error) {
	if len(cfg.HS256Secret) == 0 && cfg.JWKS == nil {
		return nil, errors.New("supabase verifier: set a JWT secret or a JWKS URL")
	}
	if len(cfg.HS256Secret) > 0 && len(cfg.HS256Secret) < 32 {
		return nil, errors.New("supabase verifier: the JWT secret is shorter than 32 bytes")
	}
	if cfg.Audience == "" {
		cfg.Audience = "authenticated"
	}
	if cfg.Leeway == 0 {
		cfg.Leeway = 30 * time.Second
	}
	var methods []string
	if len(cfg.HS256Secret) > 0 {
		methods = append(methods, "HS256")
	}
	if cfg.JWKS != nil {
		methods = append(methods, "ES256", "RS256")
	}
	opts := []jwt.ParserOption{
		jwt.WithValidMethods(methods),
		jwt.WithAudience(cfg.Audience),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(cfg.Leeway),
	}
	if cfg.Issuer != "" {
		opts = append(opts, jwt.WithIssuer(cfg.Issuer))
	}
	if cfg.Now != nil {
		opts = append(opts, jwt.WithTimeFunc(cfg.Now))
	}
	return &SupabaseVerifier{cfg: cfg, parser: jwt.NewParser(opts...)}, nil
}

// Verify implements Verifier.
func (v *SupabaseVerifier) Verify(ctx context.Context, token string) (Identity, error) {
	claims := &supabaseClaims{}
	_, err := v.parser.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
		switch t.Method.Alg() {
		case "HS256":
			if len(v.cfg.HS256Secret) == 0 {
				return nil, errors.New("HS256 not configured")
			}
			return v.cfg.HS256Secret, nil
		case "ES256", "RS256":
			if v.cfg.JWKS == nil {
				return nil, errors.New("JWKS not configured")
			}
			kid, _ := t.Header["kid"].(string)
			return v.cfg.JWKS.Key(ctx, kid, t.Method.Alg())
		}
		return nil, fmt.Errorf("alg %q not accepted", t.Method.Alg())
	})
	if err != nil {
		return Identity{}, fmt.Errorf("%w: supabase jwt: %v", ErrUnauthorized, err)
	}
	// Only a signed-in user's token: never anon or service_role keys.
	if claims.Role != "authenticated" {
		return Identity{}, fmt.Errorf("%w: supabase jwt: role %q", ErrUnauthorized, claims.Role)
	}
	id, ok := NormalizeUUID(claims.Subject)
	if !ok {
		return Identity{}, fmt.Errorf("%w: supabase jwt: sub is not a user id", ErrUnauthorized)
	}
	return Identity{UserID: id, Method: "supabase-jwt"}, nil
}
