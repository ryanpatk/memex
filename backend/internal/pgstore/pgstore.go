// Package pgstore is memex-api's storage on Postgres: the ports in
// internal/capture, internal/agent and internal/mcp, implemented with the
// sqlc queries in db/queries/memexapi.sql and agent.sql.
//
// Two ways into the database, as memex-api had (api/src/db.ts):
//   - auth.UserTx for everything a signed-in user may do themselves: the
//     transaction runs as `authenticated` with the user's id set, so Row Level
//     Security backs up every query's own `user_id = $user_id`;
//   - auth.ServiceTx only where memex-api used Supabase's service key because
//     no policy grants the user the operation: finding a token by its hash,
//     writing last_used_at, mcp_audit_log rows, agent_write_keys and the
//     inbox_proposals an agent files. Those queries carry the user id too
//     (the guard test in internal/store), except the hash lookups.
package pgstore

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
	"github.com/ryanpatk/memex/backend/internal/store"
)

// DB holds both ways in.
type DB struct {
	User    auth.UserTx
	Service auth.ServiceTx
}

// New makes a DB over one pool: userRole for UserTx ("authenticated"),
// serviceRole for ServiceTx ("service_role"; "" keeps the login role).
func New(pool *pgxpool.Pool, userRole, serviceRole string) *DB {
	return &DB{
		User:    auth.UserTx{Pool: pool, Role: userRole},
		Service: auth.ServiceTx{Pool: pool, Role: serviceRole},
	}
}

func (d *DB) read(ctx context.Context, userID string, fn func(*store.Queries) error) error {
	return d.User.Read(ctx, userID, func(tx pgx.Tx) error { return fn(store.New(tx)) })
}

func (d *DB) write(ctx context.Context, userID string, fn func(*store.Queries) error) error {
	return d.User.Write(ctx, userID, func(tx pgx.Tx) error { return fn(store.New(tx)) })
}

func (d *DB) service(ctx context.Context, userID string, fn func(*store.Queries) error) error {
	return d.Service.Run(ctx, userID, func(tx pgx.Tx) error { return fn(store.New(tx)) })
}

// isUniqueViolation is Postgres 23505.
func isUniqueViolation(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

func noRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func timePtr(t *time.Time) pgjson.Time {
	if t == nil {
		return pgjson.Time{}
	}
	return pgjson.At(*t)
}

// parseStamp reads a timestamp as Postgres or PostgREST writes it; "" or
// an unreadable value is NULL (ok false).
func parseStamp(s string) (pgjson.Time, bool) {
	if s == "" {
		return pgjson.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999Z07", "2006-01-02 15:04:05.999999999Z07:00", "2006-01-02 15:04:05.999999999Z07", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return pgjson.At(t), true
		}
	}
	return pgjson.Time{}, false
}

func strp(s string) *string { return &s }

func emptyNil(s *string) *string {
	if s == nil || *s == "" {
		return nil
	}
	return s
}
