// Package testdb gives integration tests a fresh, throwaway Postgres
// database built from db/migrations/0001_baseline.sql and seeded with the
// synthetic fixtures. It needs MEMEX_TEST_DATABASE_URL: an admin URL on a
// LOCAL server (it creates and drops databases); without it the tests skip.
//
//	MEMEX_TEST_DATABASE_URL='postgres://localhost:5432/postgres?sslmode=disable' go test ./...
package testdb

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ryanpatk/memex/backend/internal/fixtures"
)

// AppRole is the login role the app connects as in tests: not a superuser,
// no BYPASSRLS, owns no table, and a member of authenticated, so RLS is what
// a request actually meets. It is also a member of service_role, which
// auth.ServiceTx switches to for the few memex-api operations no policy
// grants a user (token lookups, audit rows, write keys, proposals). Its
// password only opens local test databases.
const (
	AppRole     = "memex_app_test"
	appPassword = "local-test-only"
)

// DB is one throwaway database.
type DB struct {
	Name  string
	Admin *pgxpool.Pool // superuser: owns the tables, bypasses RLS
	App   *pgxpool.Pool // AppRole: what memexd would log in as
}

// EnvVar names the admin URL.
const EnvVar = "MEMEX_TEST_DATABASE_URL"

// New makes a database, applies the baseline, seeds the fixtures and
// creates AppRole. The database is dropped when the test ends.
func New(t testing.TB) *DB {
	t.Helper()
	adminURL := os.Getenv(EnvVar)
	if adminURL == "" {
		t.Skipf("%s not set: skipping integration test", EnvVar)
	}
	u, err := url.Parse(adminURL)
	if err != nil {
		t.Fatalf("%s is not a URL", EnvVar)
	}
	if host := u.Hostname(); host != "localhost" && host != "127.0.0.1" && host != "::1" && !strings.HasPrefix(host, "/") {
		if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
			t.Fatalf("%s must point at a local server (it creates and drops databases)", EnvVar)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		t.Fatalf("connect admin: %v", err)
	}
	defer admin.Close(ctx)

	name := "memex_it_" + randomHex(6)
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize()); err != nil {
		t.Fatalf("create database: %v", err)
	}
	t.Cleanup(func() {
		c, err := pgx.Connect(context.Background(), adminURL)
		if err != nil {
			return
		}
		defer c.Close(context.Background())
		_, _ = c.Exec(context.Background(), "DROP DATABASE IF EXISTS "+pgx.Identifier{name}.Sanitize()+" WITH (FORCE)")
	})

	dbURL := withDatabase(u, name)
	conn, err := pgx.Connect(ctx, dbURL.String())
	if err != nil {
		t.Fatalf("connect new database: %v", err)
	}
	defer conn.Close(ctx)
	up, err := BaselineUp()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(ctx, up); err != nil {
		t.Fatalf("apply baseline: %v", err)
	}
	if err := ensureAppRole(ctx, conn, name); err != nil {
		t.Fatalf("app role: %v", err)
	}
	if err := fixtures.Seed(ctx, conn); err != nil {
		t.Fatalf("seed: %v", err)
	}

	d := &DB{Name: name}
	if d.Admin, err = newPool(ctx, dbURL.String()); err != nil {
		t.Fatal(err)
	}
	appURL := *dbURL
	appURL.User = url.UserPassword(AppRole, appPassword)
	if d.App, err = newPool(ctx, appURL.String()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		d.Admin.Close()
		d.App.Close()
	})
	return d
}

func newPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	cfg.ConnConfig.RuntimeParams["timezone"] = "UTC"
	cfg.MaxConns = 4
	return pgxpool.NewWithConfig(ctx, cfg)
}

func ensureAppRole(ctx context.Context, conn *pgx.Conn, dbName string) error {
	_, err := conn.Exec(ctx, fmt.Sprintf(`
DO $$
BEGIN
  CREATE ROLE %[1]s LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '%[2]s';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  GRANT authenticated TO %[1]s;
  GRANT service_role TO %[1]s;
EXCEPTION WHEN unique_violation OR duplicate_object THEN NULL;
END $$;
GRANT CONNECT ON DATABASE %[3]s TO %[1]s;`, AppRole, appPassword, pgx.Identifier{dbName}.Sanitize()))
	return err
}

func withDatabase(u *url.URL, name string) *url.URL {
	c := *u
	c.Path = "/" + name
	return &c
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// BaselineUp is the Up half of 0001_baseline.sql, runnable in one simple-
// protocol Exec (the goose markers are plain comments to Postgres).
func BaselineUp() (string, error) {
	_, file, _, _ := runtime.Caller(0)
	path := filepath.Join(filepath.Dir(file), "..", "..", "db", "migrations", "0001_baseline.sql")
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	text := string(b)
	start := strings.Index(text, "-- +goose Up")
	end := strings.Index(text, "-- +goose Down")
	if start < 0 || end < start {
		return "", fmt.Errorf("baseline has no goose Up/Down sections")
	}
	return text[start:end], nil
}
