// devseed writes the SYNTHETIC fixtures (internal/fixtures) into a LOCAL
// database already migrated with the baseline, for the parity test and
// local runs. It refuses any host that isn't this machine.
//
//	go run ./cmd/devseed -database-url 'postgres://postgres:pw@127.0.0.1:55440/memex?sslmode=disable'
package main

import (
	"context"
	"flag"
	"fmt"
	"net"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/ryanpatk/memex/backend/internal/fixtures"
)

func main() {
	dsn := flag.String("database-url", "", "local Postgres URL (superuser or table owner)")
	flag.Parse()
	if err := run(*dsn); err != nil {
		fmt.Fprintln(os.Stderr, "devseed:", err)
		os.Exit(1)
	}
	fmt.Println("devseed: synthetic fixtures written for users", fixtures.UserA, "and", fixtures.UserB)
}

func run(dsn string) error {
	if dsn == "" {
		return fmt.Errorf("-database-url is required")
	}
	u, err := url.Parse(dsn)
	if err != nil {
		return fmt.Errorf("not a URL")
	}
	host := u.Hostname()
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return fmt.Errorf("refusing host %q: devseed only writes to a database on this machine", host)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	return fixtures.Seed(ctx, conn)
}
