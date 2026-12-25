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
	if len(refs) == 0 {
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

func TestEveryQueryTakesUserID(t *testing.T) {
	tables := userOwnedTables(t)
	queries := readQueries(t)
	if len(queries) < 20 {
		t.Fatalf("read only %d queries", len(queries))
	}
	var failures []string
	for _, q := range queries {
		for _, p := range checkQuery(q.sql, tables) {
			failures = append(failures, fmt.Sprintf("%s %s: %s", q.file, q.name, p))
		}
	}
	sort.Strings(failures)
	for _, f := range failures {
		t.Error(f)
	}
	t.Logf("checked %d queries against %d user-owned tables", len(queries), len(tables))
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
	}
	for _, sql := range good {
		if p := checkQuery(sql, tables); len(p) > 0 {
			t.Errorf("guard refused a correct query %q: %v", sql, p)
		}
	}
}
