package config

import (
	"testing"
	"time"
)

func lookup(m map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) { v, ok := m[k]; return v, ok }
}

func TestFromLookup(t *testing.T) {
	c, err := FromLookup(lookup(map[string]string{
		"DATABASE_URL": "postgres://localhost/x", "SUPABASE_URL": "https://p.example.test/",
		"CORS_ALLOWED_ORIGINS": "https://app.example.test/, http://localhost:5173",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if c.SupabaseJWKSURL != "https://p.example.test/auth/v1/.well-known/jwks.json" || c.SupabaseIssuer != "https://p.example.test/auth/v1" {
		t.Errorf("derived supabase urls: %q %q", c.SupabaseJWKSURL, c.SupabaseIssuer)
	}
	if c.Port != "8080" || c.RLSRole != "authenticated" || c.Env != "development" || c.DBMaxConns != 10 {
		t.Errorf("defaults: %+v", c)
	}
	if len(c.CORSOrigins) != 2 || c.CORSOrigins[0] != "https://app.example.test" {
		t.Errorf("cors: %v", c.CORSOrigins)
	}
}

func TestFromLookupRefusesUnsafe(t *testing.T) {
	base := func(extra map[string]string) map[string]string {
		m := map[string]string{"DATABASE_URL": "postgres://localhost/x", "SUPABASE_JWT_SECRET": "x"}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	bad := map[string]map[string]string{
		"no database":                {"DATABASE_URL": ""},
		"test tokens in production":  {"APP_ENV": "production", "AUTH_TEST_TOKENS": "t", "SUPABASE_URL": "https://p.example.test"},
		"test tokens in staging":     {"APP_ENV": "staging", "AUTH_TEST_TOKENS": "t"},
		"test retries in production": {"APP_ENV": "production", "JOBS_TEST_RETRY_DELAY": "100ms", "SUPABASE_URL": "https://p.example.test"},
		"test retries in staging":    {"APP_ENV": "staging", "JOBS_TEST_RETRY_DELAY": "100ms"},
		"bad retry delay":            {"JOBS_TEST_RETRY_DELAY": "-1s"},
		"production without issuer":  {"APP_ENV": "production"},
		"wildcard cors":              {"CORS_ALLOWED_ORIGINS": "*"},
		"unknown env":                {"APP_ENV": "prod"},
		"pool too big":               {"DB_MAX_CONNS": "1000"},
	}
	for name, extra := range bad {
		if _, err := FromLookup(lookup(base(extra))); err == nil {
			t.Errorf("%s: should be refused", name)
		}
	}
	if _, err := FromLookup(lookup(map[string]string{"DATABASE_URL": "postgres://localhost/x"})); err == nil {
		t.Error("no sign-in method should be refused")
	}
	c, err := FromLookup(lookup(base(map[string]string{"APP_ENV": "test", "JOBS_TEST_RETRY_DELAY": "100ms"})))
	if err != nil || c.JobsTestRetryDelay != 100*time.Millisecond {
		t.Errorf("JOBS_TEST_RETRY_DELAY in test: %v %v", c.JobsTestRetryDelay, err)
	}
	c, err = FromLookup(lookup(base(map[string]string{"DB_RLS_ROLE": "none"})))
	if err != nil || c.RLSRole != "" {
		t.Errorf("DB_RLS_ROLE=none: %q %v", c.RLSRole, err)
	}
}
