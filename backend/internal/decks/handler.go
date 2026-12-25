package decks

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// GET /share/decks/<token>: a shared deck as anyone with its link sees it, a
// port of api/src/publicDeck.ts (docs/decks.md → Share links). The token is
// the only credential; every failure, a store error included, is the same
// 404; only `{ name, links: [{ title, url, favicon_url }] }` leaves.

// SharePathRE is SHARE_PATH_RE: the paths this handler answers.
var SharePathRE = regexp.MustCompile(`^/share/decks(/|$)`)

const sharePrefix = "/share/decks/"

const (
	// MaxSharedLinks is the most links one share returns.
	MaxSharedLinks = 500
	// viewTouchEvery: last_viewed_at is written at most this often per share.
	viewTouchEvery = 60 * time.Second
	// maxListRows: publicDeck.ts reads a list 1,000 rows a page and gives up
	// (the usual 404) when 100 pages all held rows, i.e. past 99,000 rows.
	maxListRows = 99 * 1000
)

// ShareHeaders is SHARE_HEADERS, on every answer.
var ShareHeaders = [][2]string{
	{"Content-Type", "application/json"},
	{"Cache-Control", "no-store"},
	{"X-Robots-Tag", "noindex, nofollow"},
	{"Referrer-Policy", "no-referrer"},
	{"X-Content-Type-Options", "nosniff"},
	{"Access-Control-Allow-Origin", "*"},
	{"Access-Control-Allow-Methods", "GET, OPTIONS"},
}

const (
	notFoundBody   = `{"success":false,"error":"Not found"}`
	tooManyBody    = `{"success":false,"error":"Too many requests, slow down"}`
	notAllowedBody = `{"success":false,"error":"Method not allowed"}`
)

// ── Storage ──

// ShareRow is the deck_shares row a live token names.
type ShareRow struct {
	ID           string
	UserID       string
	DeckID       string
	LastViewedAt *time.Time
}

// DeckRow is a decks row: id, name, query (the rule, JSON) and layout (JSON).
type DeckRow struct {
	ID     string
	Name   string
	Query  json.RawMessage // nil or JSON null: no rule
	Layout json.RawMessage
}

// PublicLink is the three columns toPublicDeck reads.
type PublicLink struct {
	URL        string
	Title      *string
	FaviconURL *string
}

// DeckLinkRow is a deck_links row as a rule deck reads it.
type DeckLinkRow struct {
	DeckID    string
	LinkID    string
	Position  int
	CreatedAt string // PostgREST's text form (see FormatTimestamp); compared as text, as the TS does
	Hidden    bool
}

// ProfileLink is a profile_links row embedded under its link.
type ProfileLink struct {
	ProfileID       string
	IsSuperFavorite bool
	PinPosition     *int
}

// LibraryColumns says which optional columns LibraryLinks must fill, as
// ruleDeckLinks' select names them.
type LibraryColumns struct {
	Content bool // excerpt and content_meta
	Meta    bool // content_meta only
	Spaces  bool // profile_links(profile_id,is_super_favorite,pin_position)
	Tags    bool // tag_id and link_tags(tag_id)
}

// LibraryLink is one of the owner's links as a rule deck reads it. The
// optional fields are read only when LibraryColumns asks for them.
type LibraryLink struct {
	ID          string
	URL         string
	Title       *string
	Description *string
	FaviconURL  *string
	Source      *string
	CreatedAt   string // PostgREST's text form (see FormatTimestamp)
	Excerpt     *string
	ContentMeta json.RawMessage
	Spaces      []ProfileLink
	TagID       *string
	LinkTags    []string
}

// Store is every read and the one write the route makes. Methods other than
// LookupShare are always scoped to the share's owner.
type Store interface {
	// LookupShare: the share with this token hash, not revoked, and not
	// expired at now (expires_at null or > now); nil, nil when there's none.
	LookupShare(ctx context.Context, tokenHashHex string, now time.Time) (*ShareRow, error)
	// GetDeck: the owner's deck, nil, nil when there's none.
	GetDeck(ctx context.Context, ownerID, deckID string) (*DeckRow, error)
	// HandPickedLinks: the deck's rows with hidden = false whose link the
	// owner owns, ordered position, created_at, link_id, at most limit.
	HandPickedLinks(ctx context.Context, ownerID, deckID string, limit int) ([]PublicLink, error)
	// AllDecks: every deck of the owner's, ordered by id.
	AllDecks(ctx context.Context, ownerID string) ([]DeckRow, error)
	// DeckLinkRows: the owner's deck_links rows (one deck's, or every row
	// when deckID is nil), ordered deck_id, link_id.
	DeckLinkRows(ctx context.Context, ownerID string, deckID *string) ([]DeckLinkRow, error)
	// LibraryLinks: every link of the owner's, ordered by id.
	LibraryLinks(ctx context.Context, ownerID string, want LibraryColumns) ([]LibraryLink, error)
	// TouchShare sets last_viewed_at on the owner's share.
	TouchShare(ctx context.Context, ownerID, shareID string, at time.Time) error
}

// FormatTimestamp writes a time as PostgREST does (UTC, microseconds with
// trailing zeros dropped, `+00:00`): the form DeckLinkRow and LibraryLink
// compare as text.
func FormatTimestamp(t time.Time) string {
	return t.UTC().Format("2006-01-02T15:04:05.999999") + "+00:00"
}

// Limiter is a per-key rate limit; Allow false means over the limit.
type Limiter interface {
	Allow(key string) bool
}

// Handler serves /share/decks/<token>.
type Handler struct {
	Store   Store
	Limiter Limiter          // optional: SHARE_RATE_LIMITER, key share:<ip>
	Now     func() time.Time // optional
	Logger  *slog.Logger     // optional
}

func writeAnswer(w http.ResponseWriter, status int, body string, extra ...[2]string) {
	h := w.Header()
	for _, kv := range ShareHeaders {
		h.Set(kv[0], kv[1])
	}
	for _, kv := range extra {
		h.Set(kv[0], kv[1])
	}
	w.WriteHeader(status)
	if body != "" {
		_, _ = w.Write([]byte(body))
	}
}

// NotFound is the one answer for every failure.
func NotFound(w http.ResponseWriter) { writeAnswer(w, http.StatusNotFound, notFoundBody) }

// ShareTooMany is shareTooMany: 429 with the share headers (for an outer per-IP limiter too).
func ShareTooMany(w http.ResponseWriter) {
	writeAnswer(w, http.StatusTooManyRequests, tooManyBody, [2]string{"Retry-After", "60"})
}

// ClientIP is limits.ts' clientIp: CF-Connecting-IP, then X-Real-IP, else "unknown".
func ClientIP(r *http.Request) string {
	if v := r.Header.Values("CF-Connecting-IP"); len(v) > 0 {
		return strings.Join(v, ", ")
	}
	if v := r.Header.Values("X-Real-IP"); len(v) > 0 {
		return strings.Join(v, ", ")
	}
	return "unknown"
}

var uuidRE = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func (h *Handler) now() time.Time {
	if h.Now != nil {
		return h.Now()
	}
	return time.Now()
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeAnswer(w, http.StatusNoContent, "")
		return
	}
	// HEAD is refused rather than half-served, as in the Worker.
	if r.Method != http.MethodGet {
		writeAnswer(w, http.StatusMethodNotAllowed, notAllowedBody, [2]string{"Allow", "GET, OPTIONS"})
		return
	}
	if h.Limiter != nil && !h.Limiter.Allow("share:"+ClientIP(r)) {
		ShareTooMany(w)
		return
	}
	path := r.URL.EscapedPath()
	token := ""
	if strings.HasPrefix(path, sharePrefix) {
		token = path[len(sharePrefix):]
	}
	if !IsDeckShareToken(token) {
		NotFound(w)
		return
	}
	now := h.now()
	body, err := h.answer(r.Context(), token, now)
	if err != nil {
		if h.Logger != nil && !errors.Is(err, errMiss) {
			// Never the token or its hash.
			h.Logger.Error("public deck lookup failed", "error", err.Error())
		}
		NotFound(w)
		return
	}
	writeAnswer(w, http.StatusOK, body)
}

// errMiss is a plain miss (no share, no deck): a 404 that isn't logged.
var errMiss = errors.New("not found")

func (h *Handler) answer(ctx context.Context, token string, now time.Time) (string, error) {
	sum := sha256.Sum256([]byte(token))
	share, err := h.Store.LookupShare(ctx, hex.EncodeToString(sum[:]), now)
	if err != nil {
		return "", err
	}
	if share == nil || !uuidRE.MatchString(share.ID) || !uuidRE.MatchString(share.UserID) || !uuidRE.MatchString(share.DeckID) {
		return "", errMiss
	}
	deck, err := h.Store.GetDeck(ctx, share.UserID, share.DeckID)
	if err != nil {
		return "", err
	}
	if deck == nil || deck.ID != share.DeckID {
		return "", errMiss
	}
	var shown []PublicLink
	if rule := parseStoredQuery(deck.Query); rule != nil {
		shown, err = h.ruleDeckLinks(ctx, share.UserID, *deck, rule, now)
	} else {
		shown, err = h.Store.HandPickedLinks(ctx, share.UserID, deck.ID, MaxSharedLinks*2)
	}
	if err != nil {
		return "", err
	}
	all := ToPublicDeck(deck.Name, shown)
	if len(all.Links) > MaxSharedLinks {
		all.Links = all.Links[:MaxSharedLinks]
	}
	body, err := jscompat.Stringify(all)
	if err != nil {
		return "", err
	}
	if share.LastViewedAt == nil || now.Sub(*share.LastViewedAt) >= viewTouchEvery {
		// Best effort, as the Worker's waitUntil: errors are ignored.
		_ = h.Store.TouchShare(ctx, share.UserID, share.ID, now)
	}
	return body, nil
}

var errTooLong = errors.New("list too long to share")

// ruleDeckLinks works a deck with a rule out as the app does.
func (h *Handler) ruleDeckLinks(ctx context.Context, owner string, deck DeckRow, rule *searchQuery, now time.Time) ([]PublicLink, error) {
	decks := []DeckRow{deck}
	if rule.usesDecks() {
		all, err := h.Store.AllDecks(ctx, owner)
		if err != nil {
			return nil, err
		}
		if len(all) > maxListRows {
			return nil, errTooLong
		}
		for _, other := range all {
			if other.ID != deck.ID {
				decks = append(decks, other)
			}
		}
	}
	var rules []*searchQuery
	for _, d := range decks {
		if r := parseStoredQuery(d.Query); r != nil {
			rules = append(rules, r)
		}
	}
	var only *string
	if len(decks) == 1 {
		only = &deck.ID
	}
	rows, err := h.Store.DeckLinkRows(ctx, owner, only)
	if err != nil {
		return nil, err
	}
	if len(rows) > maxListRows {
		return nil, errTooLong
	}
	some := func(test func(*searchQuery) bool) bool {
		for _, r := range rules {
			if test(r) {
				return true
			}
		}
		return false
	}
	want := LibraryColumns{Spaces: some((*searchQuery).usesSpaces), Tags: some((*searchQuery).usesTags)}
	if some((*searchQuery).usesText) {
		want.Content = true
	} else if some((*searchQuery).usesAuthor) {
		want.Meta = true
	}
	links, err := h.Store.LibraryLinks(ctx, owner, want)
	if err != nil {
		return nil, err
	}
	if len(links) > maxListRows {
		return nil, errTooLong
	}

	type pin struct {
		id string
		at float64
	}
	spaces := map[string][]string{}
	pins := map[string][]pin{}
	items := make([]*linkItem, 0, len(links))
	for _, l := range links {
		// Only the columns the select named reach the matcher.
		if !want.Content {
			l.Excerpt = nil
			if !want.Meta {
				l.ContentMeta = nil
			}
		}
		if !want.Spaces {
			l.Spaces = nil
		}
		if !want.Tags {
			l.TagID, l.LinkTags = nil, nil
		}
		item := newLinkItem(l)
		for _, filed := range l.Spaces {
			spaces[item.key] = append(spaces[item.key], filed.ProfileID)
			if filed.IsSuperFavorite {
				at := float64(math.MaxInt64)
				if filed.PinPosition != nil {
					at = float64(*filed.PinPosition)
				}
				pins[filed.ProfileID] = append(pins[filed.ProfileID], pin{l.ID, at})
			}
		}
		items = append(items, item)
	}
	index := createDeckIndex(deckWorld{
		decks: decks,
		rows:  rows,
		items: items,
		spacesOf: func(key string) []string {
			return spaces[key]
		},
		pinsOf: func(spaceID string) []string {
			list := pins[spaceID]
			sort.SliceStable(list, func(i, j int) bool { return list[i].at < list[j].at })
			ids := make([]string, len(list))
			for i, p := range list {
				ids[i] = p.id
			}
			return ids
		},
		now: now.UnixMilli(),
	})
	var out []PublicLink
	for _, e := range index.contents(deck.ID).entries {
		out = append(out, PublicLink{URL: e.item.url, Title: e.item.title, FaviconURL: e.item.favicon})
	}
	return out, nil
}
