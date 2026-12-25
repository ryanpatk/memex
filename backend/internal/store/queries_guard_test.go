package store

// The $user_id rule (backend/README.md): every query on a user-owned table
// filters by the caller's user id, so a missing WHERE can't leak another
// user's rows even before RLS (the backstop) is reached. This test reads the
// tables from the baseline migration and every query in db/queries/*.sql and
// fails on any table reference without its own `<alias>.user_id = $user_id`.
//
// Join tables with no user_id column (link_tags, note_tags, task_tags,
// profile_links, profile_notes, profile_tasks) can't carry the predicate
// themselves; a query reading one must also read, with the predicate, the
// parent table that owns it.
//
// Writes (Phase 2) follow the same rule, from the other side:
//   - an INSERT into a table with user_id must name user_id and bind it to
//     $user_id (in VALUES or in the INSERT … SELECT list), never another value;
//   - an UPDATE or DELETE must filter `<alias>.user_id = $user_id`, and an
//     UPDATE never assigns user_id (rows don't change owner);
//   - ON CONFLICT … DO UPDATE must re-check the conflicting row's user_id;
//   - a write to a join table must reach its rows through the owning parent,
//     filtered by $user_id (INSERT … SELECT … FROM <owner> … WHERE
//     owner.user_id = $user_id, DELETE … WHERE … IN (SELECT … FROM <owner> …)).
// CTEs are covered: every INSERT, UPDATE and DELETE anywhere in the text is checked.

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

type tableInfo struct {
	hasUserID bool
}

var createTableRE = regexp.MustCompile(`(?s)CREATE TABLE IF NOT EXISTS "public"\."([a-z_]+)" \((.*?)\n\);`)

// userOwnedTables reads every public table from the baseline. All of them
// hold one user's data, directly (user_id) or through a parent row.
func userOwnedTables(t *testing.T) map[string]tableInfo {
	t.Helper()
	files, err := filepath.Glob("../../db/migrations/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	tables := map[string]tableInfo{}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range createTableRE.FindAllStringSubmatch(string(b), -1) {
			tables[m[1]] = tableInfo{hasUserID: strings.Contains(m[2], `"user_id" "uuid"`)}
		}
	}
	if len(tables) < 20 {
		t.Fatalf("read only %d tables from the migrations", len(tables))
	}
	return tables
}

// Join tables and the parent that owns each row.
var joinParents = map[string][]string{
	"link_tags":     {"links"},
	"note_tags":     {"notes"},
	"task_tags":     {"tasks"},
	"profile_links": {"profiles"},
	"profile_notes": {"profiles"},
	"profile_tasks": {"profiles"},
}

type query struct {
	name string
	file string
	sql  string
}

var nameRE = regexp.MustCompile(`(?m)^--\s*name:\s*(\w+)\s*:\w+`)

func readQueries(t *testing.T) []query {
	t.Helper()
	files, err := filepath.Glob("../../db/queries/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no queries found: %v", err)
	}
	var out []query
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		text := string(b)
		locs := nameRE.FindAllStringSubmatchIndex(text, -1)
		for i, loc := range locs {
			end := len(text)
			if i+1 < len(locs) {
				end = locs[i+1][0]
			}
			out = append(out, query{name: text[loc[2]:loc[3]], file: filepath.Base(f), sql: text[loc[1]:end]})
		}
	}
	return out
}

var (
	lineCommentRE = regexp.MustCompile(`--[^\n]*`)
	tableRefRE    = regexp.MustCompile(`(?i)\b(?:from|join)\s+(?:"?public"?\.)?"?([a-z_]+)"?(?:\s+(?:as\s+)?([a-z_]+))?`)
	userParamRE   = regexp.MustCompile(`sqlc\.n?arg\(\s*user_id\s*\)|@user_id\b`)
	sqlKeywords   = map[string]bool{
		"where": true, "on": true, "join": true, "left": true, "right": true, "inner": true, "outer": true,
		"full": true, "cross": true, "natural": true, "order": true, "group": true, "limit": true,
		"using": true, "and": true, "or": true, "lateral": true, "union": true, "having": true, "offset": true,
		"for": true, "returning": true, "set": true, "values": true, "window": true,
	}
)

var (
	insertRE   = regexp.MustCompile(`(?i)\binsert\s+into\s+(?:"?public"?\.)?"?([a-z_]+)"?\s*\(([^)]*)\)`)
	updateRE   = regexp.MustCompile(`(?i)\bupdate\s+(?:"?public"?\.)?"?([a-z_]+)"?(?:\s+(?:as\s+)?([a-z_]+))?\s+set\b`)
	setClause  = regexp.MustCompile(`(?is)\bset\b(.*?)(?:\bwhere\b|\bfrom\b|\breturning\b|$)`)
	assignsUID = regexp.MustCompile(`(?i)(^|[\s,(])user_id\s*=`)
	doUpdateRE = regexp.MustCompile(`(?is)\bon\s+conflict\b.*?\bdo\s+update\b(.*)$`)
	userArgRE  = regexp.MustCompile(`(?i)^\s*(?:sqlc\.arg\(\s*user_id\s*\)|@user_id)(?:::uuid)?\s*$`)
)

// splitTop splits s on commas outside parentheses and quotes.
func splitTop(s string) []string {
	var out []string
	depth, start := 0, 0
	inQuote := false
	for i, c := range s {
		switch {
		case c == '\'':
			inQuote = !inQuote
		case inQuote:
		case c == '(':
			depth++
		case c == ')':
			depth--
		case c == ',' && depth == 0:
			out = append(out, s[start:i])
			start = i + 1
		}
	}
	return append(out, s[start:])
}

// insertValues is the list of expressions an INSERT gives its columns: the
// first VALUES tuple, or the INSERT … SELECT list. nil when neither is found.
func insertValues(rest string) []string {
	trimmed := strings.TrimSpace(rest)
	lower := strings.ToLower(trimmed)
	switch {
	case strings.HasPrefix(lower, "values"):
		open := strings.Index(trimmed, "(")
		if open < 0 {
			return nil
		}
		depth := 0
		for i := open; i < len(trimmed); i++ {
			switch trimmed[i] {
			case '(':
				depth++
			case ')':
				depth--
				if depth == 0 {
					return splitTop(trimmed[open+1 : i])
				}
			}
		}
	case strings.HasPrefix(lower, "select"):
		body := trimmed[len("select"):]
		depth := 0
		for i := 0; i < len(body); i++ {
			switch body[i] {
			case '(':
				depth++
			case ')':
				depth--
			}
			if depth == 0 && i+6 <= len(body) && strings.EqualFold(body[i:i+6], " from ") {
				return splitTop(body[:i])
			}
		}
		return splitTop(body)
	}
	return nil
}

// checkQuery returns what is wrong with one query, or nil.
func checkQuery(sql string, tables map[string]tableInfo) []string {
	sql = lineCommentRE.ReplaceAllString(sql, "")
	var problems []string
	type ref struct{ table, alias string }
	var refs []ref
	for _, m := range tableRefRE.FindAllStringSubmatch(sql, -1) {
		table := strings.ToLower(m[1])
		if _, ok := tables[table]; !ok {
			continue // a CTE, a function or another schema
		}
		alias := strings.ToLower(m[2])
		if alias == "" || sqlKeywords[alias] {
			alias = table
		}
		refs = append(refs, ref{table, alias})
	}
	// UPDATE targets are filtered like reads (and must not change owner).
	for _, m := range updateRE.FindAllStringSubmatch(sql, -1) {
		table := strings.ToLower(m[1])
		if _, ok := tables[table]; !ok {
			continue
		}
		alias := strings.ToLower(m[2])
		if alias == "" || sqlKeywords[alias] {
			alias = table
		}
		refs = append(refs, ref{table, alias})
	}
	for _, m := range setClause.FindAllStringSubmatch(sql, -1) {
		if assignsUID.MatchString(m[1]) && updateRE.MatchString(sql) {
			problems = append(problems, "an UPDATE assigns user_id (rows never change owner)")
			break
		}
	}
	// INSERT targets: user_id bound to $user_id, or (join tables) an owner filtered by it.
	var inserts []string
	for _, loc := range insertRE.FindAllStringSubmatchIndex(sql, -1) {
		table := strings.ToLower(sql[loc[2]:loc[3]])
		info, ok := tables[table]
		if !ok {
			continue
		}
		inserts = append(inserts, table)
		if !info.hasUserID {
			refs = append(refs, ref{table, table}) // the join-table rule below applies
			continue
		}
		cols := splitTop(sql[loc[4]:loc[5]])
		at := -1
		for i, c := range cols {
			if strings.EqualFold(strings.Trim(strings.TrimSpace(c), `"`), "user_id") {
				at = i
			}
		}
		if at < 0 {
			problems = append(problems, fmt.Sprintf("inserts into %s without setting user_id", table))
			continue
		}
		vals := insertValues(sql[loc[1]:])
		if at >= len(vals) || !userArgRE.MatchString(vals[at]) {
			problems = append(problems, fmt.Sprintf("inserts into %s with user_id not bound to $user_id", table))
		}
	}
	if m := doUpdateRE.FindStringSubmatch(sql); m != nil {
		ok := false
		for _, table := range inserts {
			pred := regexp.MustCompile(`(?i)\b` + regexp.QuoteMeta(table) + `\.user_id\s*=\s*(?:` + userParamRE.String() + `)`)
			ok = ok || pred.MatchString(m[1])
		}
		if !ok {
			problems = append(problems, "ON CONFLICT DO UPDATE without re-checking the row's user_id")
		}
	}
	if len(refs) == 0 && len(inserts) == 0 {
		return nil
	}
	if !userParamRE.MatchString(sql) {
		problems = append(problems, "takes no user_id parameter")
	}
	predicated := map[string]bool{}
	for _, r := range refs {
		if !tables[r.table].hasUserID {
			continue
		}
		a := regexp.QuoteMeta(r.alias)
		p := userParamRE.String()
		pred := regexp.MustCompile(`(?i)\b` + a + `\.user_id\s*=\s*(?:` + p + `)|(?:` + p + `)\s*=\s*` + a + `\.user_id\b`)
		if pred.MatchString(sql) {
			predicated[r.table] = true
		} else {
			problems = append(problems, fmt.Sprintf("reads %s (as %s) without %s.user_id = $user_id", r.table, r.alias, r.alias))
		}
	}
	for _, r := range refs {
		if tables[r.table].hasUserID {
			continue
		}
		parents, known := joinParents[r.table]
		if !known {
			problems = append(problems, fmt.Sprintf("reads %s, which has no user_id and no known owner", r.table))
			continue
		}
		ok := false
		for _, p := range parents {
			ok = ok || predicated[p]
		}
		if !ok {
			problems = append(problems, fmt.Sprintf("reads %s without its owner (%s) filtered by $user_id", r.table, strings.Join(parents, " or ")))
		}
	}
	return problems
}

// hashLookups are the only queries allowed to read without the user's id:
// finding a bearer token by its SHA-256 is how the user is learned in the
// first place (api_tokens for mx_ tokens, agent_tokens for mxa_ tokens,
// deck_shares for a public share link). Each reads one row by a unique
// token_hash and runs through auth.ServiceTx with no user set; whatever
// follows runs as the user the row names. Keyed by query name: a new query
// doesn't get in by resembling one of these.
var hashLookups = map[string]string{
	"LookupAPITokenByHash":   "api_tokens",
	"LookupAgentTokenByHash": "agent_tokens",
	"LookupDeckShareByHash":  "deck_shares",
}

var tokenHashLookupRE = regexp.MustCompile(`(?is)^\s*SELECT\b[^;]*\bFROM\s+public\.([a-z_]+)\s+\w+\s+WHERE\s+\w+\.token_hash\s*=\s*sqlc\.arg\(token_hash\)\s*(?:LIMIT\s+1\s*)?;?\s*$`)

func TestHashLookupShape(t *testing.T) {
	for sql, want := range map[string]bool{
		"SELECT t.id, t.user_id\nFROM public.api_tokens t\nWHERE t.token_hash = sqlc.arg(token_hash)\nLIMIT 1;":       true,
		"SELECT t.id FROM public.api_tokens t WHERE t.token_hash = sqlc.arg(token_hash) OR true;":                     false,
		"SELECT t.id FROM public.api_tokens t JOIN public.links l ON true WHERE t.token_hash = sqlc.arg(token_hash);": false,
		"DELETE FROM public.api_tokens t WHERE t.token_hash = sqlc.arg(token_hash);":                                  false,
	} {
		if got := tokenHashLookupRE.MatchString(sql); got != want {
			t.Errorf("%q: %v", sql, got)
		}
	}
}

func TestEveryQueryTakesUserID(t *testing.T) {
	tables := userOwnedTables(t)
	queries := readQueries(t)
	if len(queries) < 20 {
		t.Fatalf("read only %d queries", len(queries))
	}
	var failures []string
	for _, q := range queries {
		if table, ok := hashLookups[q.name]; ok {
			// Allowed only as a plain SELECT of that table by token_hash.
			body := lineCommentRE.ReplaceAllString(q.sql, "")
			if m := tokenHashLookupRE.FindStringSubmatch(body); m == nil || m[1] != table {
				failures = append(failures, fmt.Sprintf("%s %s: a hash lookup must be one SELECT from %s by token_hash", q.file, q.name, table))
			}
			continue
		}
		for _, p := range checkQuery(q.sql, tables) {
			failures = append(failures, fmt.Sprintf("%s %s: %s", q.file, q.name, p))
		}
	}
	sort.Strings(failures)
	for _, f := range failures {
		t.Error(f)
	}
	writes := 0
	for _, q := range queries {
		if insertRE.MatchString(q.sql) || updateRE.MatchString(q.sql) || regexp.MustCompile(`(?i)\bdelete\s+from\b`).MatchString(q.sql) {
			writes++
		}
	}
	t.Logf("checked %d queries (%d writes) against %d user-owned tables", len(queries), writes, len(tables))
}

// The guard itself must catch the mistakes it exists for.
func TestGuardCatchesMistakes(t *testing.T) {
	tables := userOwnedTables(t)
	bad := map[string]string{
		"no predicate":       `SELECT * FROM public.links l ORDER BY l.id;`,
		"param but no pred":  `SELECT * FROM public.links l WHERE l.id = sqlc.arg(user_id);`,
		"wrong alias":        `SELECT n.* FROM public.notes n JOIN public.tags t ON t.id = n.id WHERE n.user_id = @user_id;`,
		"join table alone":   `SELECT lt.* FROM public.link_tags lt WHERE lt.link_id = @id AND @user_id IS NOT NULL;`,
		"join without owner": `SELECT pl.* FROM public.profile_links pl JOIN public.links l ON l.id = pl.link_id AND l.user_id = @user_id;`,
		"unqualified table":  `SELECT count(*) FROM tasks WHERE is_done;`,

		// writes
		"insert without user_id":      `INSERT INTO public.notes (title) VALUES (@title) RETURNING @user_id;`,
		"insert user_id from another": `INSERT INTO public.notes (user_id, title) VALUES (sqlc.arg(owner_id), @user_id);`,
		"insert-select wrong user_id": `INSERT INTO public.deck_links (user_id, deck_id, link_id, position) SELECT d.user_id, d.id, @link_id, 1 FROM public.decks d WHERE d.user_id = @user_id;`,
		"update without predicate":    `UPDATE public.notes n SET title = @title WHERE n.id = @id AND @user_id IS NOT NULL;`,
		"update changes owner":        `UPDATE public.notes n SET user_id = @new_owner WHERE n.user_id = @user_id;`,
		"delete without predicate":    `DELETE FROM public.notes n WHERE n.id = @id AND @user_id IS NOT NULL;`,
		"join insert without owner":   `INSERT INTO public.link_tags (link_id, tag_id) SELECT @link_id, @tag_id WHERE @user_id IS NOT NULL;`,
		"join delete without owner":   `DELETE FROM public.profile_links pl WHERE pl.link_id = @link_id AND @user_id IS NOT NULL;`,
		"join update without owner":   `UPDATE public.profile_links pl SET pin_position = 1 WHERE pl.link_id = @link_id AND @user_id IS NOT NULL;`,
		"upsert do update unchecked":  `INSERT INTO public.notes (id, user_id, title) VALUES (@id, @user_id, @title) ON CONFLICT (id) DO UPDATE SET title = excluded.title;`,
		"delete in a CTE":             `WITH gone AS (DELETE FROM public.links l WHERE l.id = @id RETURNING l.id) SELECT count(*) FROM gone WHERE @user_id IS NOT NULL;`,
		"update in a CTE":             `WITH x AS (UPDATE public.tags t SET name = @name WHERE t.id = @id RETURNING t.id) SELECT count(*) FROM x, public.notes n WHERE n.user_id = @user_id;`,
	}
	for name, sql := range bad {
		if len(checkQuery(sql, tables)) == 0 {
			t.Errorf("%s: guard let it through: %s", name, sql)
		}
	}
	good := []string{
		`SELECT * FROM public.links l WHERE l.user_id = sqlc.arg(user_id);`,
		`SELECT count(*) FROM public.tasks WHERE tasks.user_id = @user_id;`,
		`SELECT pl.* FROM public.profile_links pl JOIN public.profiles p ON p.id = pl.profile_id AND p.user_id = @user_id;`,
		`SELECT 1;`,
		`INSERT INTO public.notes (id, user_id, title) VALUES (@id, sqlc.arg(user_id), @title) ON CONFLICT (id) DO NOTHING RETURNING *;`,
		`INSERT INTO public.deck_links (user_id, deck_id, link_id) SELECT @user_id, d.id, @link_id FROM public.decks d WHERE d.user_id = @user_id;`,
		`INSERT INTO public.link_tags (link_id, tag_id) SELECT l.id, t.id FROM public.links l JOIN public.tags t ON t.user_id = @user_id WHERE l.user_id = @user_id;`,
		`UPDATE public.notes n SET title = @title WHERE n.user_id = @user_id AND n.id = @id;`,
		`DELETE FROM public.link_tags lt WHERE lt.link_id IN (SELECT l.id FROM public.links l WHERE l.user_id = @user_id);`,
		`INSERT INTO public.notes (id, user_id, title) VALUES (@id, @user_id, @title) ON CONFLICT (id) DO UPDATE SET title = excluded.title WHERE notes.user_id = @user_id;`,
	}
	for _, sql := range good {
		if p := checkQuery(sql, tables); len(p) > 0 {
			t.Errorf("guard refused a correct query %q: %v", sql, p)
		}
	}
}
