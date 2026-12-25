// Package config reads memexd's settings from the environment. Secrets
// (DATABASE_URL, SUPABASE_JWT_SECRET, AUTH_TEST_TOKENS) come only from the
// environment and are never logged.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config is everything memexd needs to start.
type Config struct {
	Env         string // development | test | staging | production
	Port        string
	DatabaseURL string
	// DBMaxConns caps the pool (Render's small Postgres plans allow few).
	DBMaxConns int32
	// RLSRole is the role each request's transaction switches to; "" turns
	// the switch off (RLS then only applies if the login role is subject to it).
	RLSRole string
	// ServiceRole is the role token lookups and MCP bookkeeping switch to
	// (auth.ServiceTx); "" keeps the login role.
	ServiceRole string
	// ScraperURL is memex-scraper's base URL for the read behind a capture;
	// "" turns that read off.
	ScraperURL string
	// JobsTestRetryDelay replaces River's backoff between attempts with a
	// fixed wait (JOBS_TEST_RETRY_DELAY, scripts/worker_parity.sh); 0 keeps
	// River's own. Refused in staging and production.
	JobsTestRetryDelay time.Duration
	// Rate limits per minute (internal/ratelimit); 0 turns one off.
	RateLimitIP, RateLimitToken, RateLimitMCP, RateLimitShare int

	SupabaseJWTSecret string
	SupabaseJWKSURL   string
	SupabaseIssuer    string
	// TestTokens is AUTH_TEST_TOKENS ("token=user-uuid,..."); refused in production.
	TestTokens string

	CORSOrigins     []string
	LogLevel        slog.Level
	ShutdownTimeout time.Duration
}

// FromEnv reads the config, or says what is missing or unsafe.
func FromEnv() (Config, error) { return FromLookup(os.LookupEnv) }

// FromLookup is FromEnv over any lookup function (tests).
func FromLookup(lookup func(string) (string, bool)) (Config, error) {
	get := func(k, d string) string {
		if v, ok := lookup(k); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
		return d
	}
	c := Config{
		Env:               get("APP_ENV", "development"),
		Port:              get("PORT", "8080"),
		DatabaseURL:       get("DATABASE_URL", ""),
		RLSRole:           get("DB_RLS_ROLE", "authenticated"),
		ServiceRole:       get("DB_SERVICE_ROLE", "service_role"),
		ScraperURL:        strings.TrimRight(get("SCRAPER_URL", ""), "/"),
		SupabaseJWTSecret: get("SUPABASE_JWT_SECRET", ""),
		SupabaseJWKSURL:   get("SUPABASE_JWKS_URL", ""),
		SupabaseIssuer:    get("SUPABASE_JWT_ISSUER", ""),
		TestTokens:        get("AUTH_TEST_TOKENS", ""),
		ShutdownTimeout:   20 * time.Second,
	}
	if c.RLSRole == "none" {
		c.RLSRole = ""
	}
	if c.ServiceRole == "none" {
		c.ServiceRole = ""
	}
	// The Worker's limits (api/wrangler.jsonc → ratelimits; 30 a minute for shares, publicDeck.ts).
	for _, l := range []struct {
		key string
		def int
		to  *int
	}{
		{"RATE_LIMIT_IP_PER_MIN", 600, &c.RateLimitIP},
		{"RATE_LIMIT_TOKEN_PER_MIN", 120, &c.RateLimitToken},
		{"RATE_LIMIT_MCP_PER_MIN", 60, &c.RateLimitMCP},
		{"RATE_LIMIT_SHARE_PER_MIN", 30, &c.RateLimitShare},
	} {
		n, err := strconv.Atoi(get(l.key, strconv.Itoa(l.def)))
		if err != nil || n < 0 {
			return c, fmt.Errorf("%s must be a whole number (0 = off)", l.key)
		}
		*l.to = n
	}
	if v := get("JOBS_TEST_RETRY_DELAY", ""); v != "" {
		d, err := time.ParseDuration(v)
		if err != nil || d <= 0 {
			return c, errors.New("JOBS_TEST_RETRY_DELAY must be a positive duration, such as 100ms")
		}
		c.JobsTestRetryDelay = d
	}
	// SUPABASE_URL alone gives both the JWKS address and the issuer.
	if base := strings.TrimRight(get("SUPABASE_URL", ""), "/"); base != "" {
		if c.SupabaseJWKSURL == "" {
			c.SupabaseJWKSURL = base + "/auth/v1/.well-known/jwks.json"
		}
		if c.SupabaseIssuer == "" {
			c.SupabaseIssuer = base + "/auth/v1"
		}
	}
	n, err := strconv.Atoi(get("DB_MAX_CONNS", "10"))
	if err != nil || n < 1 || n > 100 {
		return c, errors.New("DB_MAX_CONNS must be 1–100")
	}
	c.DBMaxConns = int32(n)
	for _, o := range strings.Split(get("CORS_ALLOWED_ORIGINS", ""), ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			c.CORSOrigins = append(c.CORSOrigins, o)
		}
	}
	if err := c.LogLevel.UnmarshalText([]byte(get("LOG_LEVEL", "info"))); err != nil {
		return c, fmt.Errorf("LOG_LEVEL: %w", err)
	}

	switch c.Env {
	case "development", "test", "staging", "production":
	default:
		return c, fmt.Errorf("APP_ENV must be development, test, staging or production")
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is required")
	}
	if c.SupabaseJWTSecret == "" && c.SupabaseJWKSURL == "" && c.TestTokens == "" {
		return c, errors.New("no way to sign in: set SUPABASE_JWT_SECRET, SUPABASE_JWKS_URL or SUPABASE_URL")
	}
	if c.TestTokens != "" && (c.Env == "production" || c.Env == "staging") {
		return c, errors.New("AUTH_TEST_TOKENS is only allowed in development and test")
	}
	if c.JobsTestRetryDelay != 0 && (c.Env == "production" || c.Env == "staging") {
		return c, errors.New("JOBS_TEST_RETRY_DELAY is only allowed in development and test")
	}
	if c.Env == "production" && c.SupabaseIssuer == "" {
		return c, errors.New("production needs SUPABASE_URL or SUPABASE_JWT_ISSUER, so tokens from another project are refused")
	}
	for _, o := range c.CORSOrigins {
		if o == "*" {
			return c, errors.New("CORS_ALLOWED_ORIGINS can't be *: name the app's origins")
		}
	}
	return c, nil
}
