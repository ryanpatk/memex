package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// UserTx runs database work as one user, with Row Level Security as a
// backstop behind the queries' own `user_id = $user_id` predicate.
//
// Each call is one transaction that first sets, transaction-locally:
//   - app.user_id: read by app.current_user_id() (and by the baseline's
//     auth.uid() shim on plain Postgres);
//   - request.jwt.claim.sub and request.jwt.claims: what Supabase's own
//     auth.uid() reads, so the same policies hold on Supabase Postgres;
//   - SET LOCAL ROLE <Role> (default "authenticated"): a role that owns no
//     table and can't bypass RLS, so the policies actually apply even when
//     the pool logs in as a table owner.
//
// All of it ends with the transaction, so nothing leaks to the next request
// that borrows the pooled connection.
type UserTx struct {
	Pool *pgxpool.Pool
	// Role to SET LOCAL ROLE to; "" leaves the login role (RLS then applies
	// only if that role is subject to it).
	Role string
}

var roleRE = regexp.MustCompile(`^[a-z_][a-z0-9_]{0,62}$`)

// ValidRole reports whether name is a plain role name UserTx will accept.
func ValidRole(name string) bool { return name == "" || roleRE.MatchString(name) }

// Read runs fn in a READ ONLY transaction as userID.
func (u UserTx) Read(ctx context.Context, userID string, fn func(pgx.Tx) error) error {
	return u.run(ctx, userID, pgx.TxOptions{AccessMode: pgx.ReadOnly}, fn)
}

// Write runs fn in a read-write transaction as userID (Phase 2).
func (u UserTx) Write(ctx context.Context, userID string, fn func(pgx.Tx) error) error {
	return u.run(ctx, userID, pgx.TxOptions{}, fn)
}

func (u UserTx) run(ctx context.Context, userID string, opts pgx.TxOptions, fn func(pgx.Tx) error) (err error) {
	if !IsUUID(userID) {
		return errors.New("rls: user id is not a UUID")
	}
	if !ValidRole(u.Role) {
		return fmt.Errorf("rls: bad role name %q", u.Role)
	}
	tx, err := u.Pool.BeginTx(ctx, opts)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(context.WithoutCancel(ctx))
		}
	}()
	if err = SetUser(ctx, tx, userID, u.Role); err != nil {
		return err
	}
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// SetUser makes the rest of tx act as userID (see UserTx). Exported for
// tests and for code that manages its own transaction.
func SetUser(ctx context.Context, tx pgx.Tx, userID, role string) error {
	if !IsUUID(userID) {
		return errors.New("rls: user id is not a UUID")
	}
	if !ValidRole(role) {
		return fmt.Errorf("rls: bad role name %q", role)
	}
	claims, _ := json.Marshal(map[string]string{"sub": userID, "role": "authenticated"})
	if _, err := tx.Exec(ctx,
		`SELECT set_config('app.user_id', $1, true),
		        set_config('request.jwt.claim.sub', $1, true),
		        set_config('request.jwt.claims', $2, true)`,
		userID, string(claims)); err != nil {
		return fmt.Errorf("rls: set user: %w", err)
	}
	if role != "" {
		if _, err := tx.Exec(ctx, "SET LOCAL ROLE "+pgx.Identifier{role}.Sanitize()); err != nil {
			return fmt.Errorf("rls: set role: %w", err)
		}
	}
	return nil
}
