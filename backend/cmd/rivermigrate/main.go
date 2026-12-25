// Command rivermigrate creates River's tables (memexd's job queue) in their
// own schema. memexd never migrates on start; run this by hand, once per
// River upgrade, after a backup (AGENTS.md §1).
//
//	go run ./cmd/rivermigrate status          # versions applied and pending (read-only)
//	go run ./cmd/rivermigrate plan            # what `up` would apply (read-only)
//	go run ./cmd/rivermigrate up --yes        # apply (or RIVER_MIGRATE_CONFIRM=1)
//	go run ./cmd/rivermigrate sql             # print db/river/0001_river.sql (no database)
//
// DATABASE_URL names the database; RIVER_SCHEMA the schema (default river).
// Only River's objects are created, all inside that schema.
package main

import (
	"context"
	"flag"
	"fmt"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ryanpatk/memex/backend/internal/jobs"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "rivermigrate:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	fs := flag.NewFlagSet("rivermigrate", flag.ContinueOnError)
	yes := fs.Bool("yes", false, "really apply (up)")
	if len(args) == 0 {
		return fmt.Errorf("usage: rivermigrate status|plan|up|sql [--yes]")
	}
	cmd := args[0]
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}
	schema := os.Getenv("RIVER_SCHEMA")
	if cmd == "sql" {
		sql, err := jobs.MigrationSQL(schema)
		if err != nil {
			return err
		}
		fmt.Print(sql)
		return nil
	}

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return fmt.Errorf("DATABASE_URL is not set")
	}
	fmt.Printf("target: %s (schema %s)\n", describe(dsn), orDefault(schema))

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return err
	}
	defer pool.Close()

	switch cmd {
	case "status", "plan":
		res, err := jobs.Migrate(ctx, pool, schema, true)
		if err != nil {
			return err
		}
		fmt.Printf("applied: %v\npending: %v\n", res.Existing, res.Applied)
		return nil
	case "up":
		if !*yes && os.Getenv("RIVER_MIGRATE_CONFIRM") != "1" {
			return fmt.Errorf("refusing to migrate without --yes (or RIVER_MIGRATE_CONFIRM=1); run `plan` first")
		}
		res, err := jobs.Migrate(ctx, pool, schema, false)
		if err != nil {
			return err
		}
		fmt.Printf("already applied: %v\napplied now: %v\n", res.Existing, res.Applied)
		return nil
	}
	return fmt.Errorf("unknown command %q", cmd)
}

// describe is the host, port and database, never the user or password.
func describe(dsn string) string {
	u, err := url.Parse(dsn)
	if err != nil || u.Host == "" {
		return "(unparseable DATABASE_URL)"
	}
	return u.Host + u.Path
}

func orDefault(s string) string {
	if s == "" {
		return jobs.DefaultSchema
	}
	return s
}
