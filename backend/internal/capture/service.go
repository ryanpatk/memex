package capture

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
	"github.com/ryanpatk/memex/backend/internal/pgjson"
)

// Port of capture/service.ts: save a link once, find it again, file it, undo it.

// Link is the API's link shape (memex-api's LINK_COLUMNS), every key always
// present, nulls as null.
type Link struct {
	ID               string          `json:"id"`
	URL              string          `json:"url"`
	Title            *string         `json:"title"`
	Description      *string         `json:"description"`
	FaviconURL       *string         `json:"favicon_url"`
	PreviewImageURL  *string         `json:"preview_image_url"`
	Source           *string         `json:"source"`
	SourceID         *string         `json:"source_id"`
	Lists            []string        `json:"lists"`
	CapturedBy       *string         `json:"captured_by"`
	CapturedClient   *string         `json:"captured_client"`
	URLKey           *string         `json:"url_key"`
	CreatedAt        pgjson.Time     `json:"created_at"`
	Excerpt          *string         `json:"excerpt"`
	ContentMeta      json.RawMessage `json:"content_meta"`
	ContentStatus    *string         `json:"content_status"`
	ContentFetchedAt pgjson.Time     `json:"content_fetched_at"`
}

// MarshalJSON writes content_meta as null when it is empty.
func (l Link) MarshalJSON() ([]byte, error) {
	type plain Link
	p := plain(l)
	if len(p.ContentMeta) == 0 {
		p.ContentMeta = json.RawMessage("null")
	}
	return json.Marshal(p)
}

// NewLink is a row to insert. Pointer fields left nil are not written (the
// database default applies); Set* flags say a column is written even when
// its value is null, as the TypeScript object spreads do.
type NewLink struct {
	URL             string
	Title           *string
	Description     *string
	FaviconURL      *string
	PreviewImageURL *string
	Source          string
	SourceID        *string
	Lists           []string
	CapturedBy      string
	CapturedClient  *string
	URLKey          *string

	// Content columns: written only when HasContent.
	HasContent    bool
	Excerpt       *string
	ContentMeta   *LinkContentMeta
	ContentStatus *string

	CreatedAt       *time.Time // also updated_at
	PostedAt        *time.Time
	PlatformSavedAt *time.Time
	OrderIndex      *int64
}

// LinkMatch is how to find "the same thing" as a URL.
type LinkMatch struct {
	Source      string
	SourceID    *string
	URLKey      *string
	URLs        []string
	IDFragments []string
}

// ErrConflict is CaptureConflictError: the unique (user, source, source_id) index refused a row.
var ErrConflict = errors.New("A link with this source id already exists")

// CaptureError is a refusal for bad input or ids the user doesn't own.
type CaptureError struct {
	Message string
	Status  int // 400 or 404
}

func (e *CaptureError) Error() string { return e.Message }

func badInput(msg string) error { return &CaptureError{Message: msg, Status: 400} }
func notFound(msg string) error { return &CaptureError{Message: msg, Status: 404} }

// ContentUpdate is what a read writes back: the content columns, and the
// four fields a link still lacked (nil = leave as it is).
type ContentUpdate struct {
	Patch *LinkContentPatch
	LinkFields
}

// Store is CaptureStore: storage for one user.
type Store interface {
	FindCandidates(ctx context.Context, match LinkMatch) ([]Link, error)
	FindCandidatesMany(ctx context.Context, matches []LinkMatch) ([]Link, error)
	InsertLink(ctx context.Context, link NewLink) (Link, error)
	InsertLinks(ctx context.Context, links []NewLink) ([]Link, error)
	TopOrderIndex(ctx context.Context) (int64, error)
	SetLists(ctx context.Context, linkID string, lists []string) error
	OwnedLinkIDs(ctx context.Context, ids []string) ([]string, error)
	OwnedSpaceIDs(ctx context.Context, ids []string) ([]string, error)
	OwnedTagIDs(ctx context.Context, ids []string) ([]string, error)
	AddToSpace(ctx context.Context, linkID, spaceID string) error
	AddTags(ctx context.Context, linkID string, tagIDs []string) error
	DeleteLink(ctx context.Context, linkID string) (bool, error)
	GetLink(ctx context.Context, linkID string) (*Link, error)
	UpdateContent(ctx context.Context, linkID string, update ContentUpdate) error
}

// KnownContent is what the client already knew; sent to the scraper as `known`.
type KnownContent struct {
	Text         string `json:"text,omitempty"`
	AuthorName   string `json:"author_name,omitempty"`
	AuthorHandle string `json:"author_handle,omitempty"`
}

// Empty reports whether nothing is known.
func (k KnownContent) Empty() bool { return k == KnownContent{} }

// EnrichJob is a read to do after the capture has answered.
type EnrichJob struct {
	LinkID string       `json:"linkId"`
	URL    string       `json:"url"`
	Known  KnownContent `json:"known"`
}

// PageMetadata is what a pre-insert scrape found.
type PageMetadata struct {
	Title, Description, Image, Favicon string
}

// Options is CaptureServiceOptions.
type Options struct {
	// Enrich fills gaps before insert; errors count as nothing. Unused when EnrichLater is set.
	Enrich func(ctx context.Context, url string) (PageMetadata, error)
	// EnrichLater hands a read over without waiting; it must not block.
	EnrichLater func(job EnrichJob)
}

// KnownContentOf is knownContent.
func KnownContentOf(in Input) KnownContent {
	var k KnownContent
	if in.Excerpt != nil {
		k.Text = *in.Excerpt
	}
	if in.AuthorName != nil {
		k.AuthorName = *in.AuthorName
	}
	if in.AuthorHandle != nil {
		k.AuthorHandle = *in.AuthorHandle
	}
	return k
}

// KnownContentMeta is knownContentMeta: nil without text.
func KnownContentMeta(url string, known KnownContent) *LinkContentMeta {
	if known.Text == "" {
		return nil
	}
	meta := &LinkContentMeta{Kind: "page", Source: "extension"}
	if XPostRef(url) != nil {
		meta.Kind = "x-post"
	}
	if known.AuthorName != "" || known.AuthorHandle != "" {
		meta.Author = &ContentAuthor{Name: known.AuthorName, Handle: known.AuthorHandle}
	}
	return meta
}

// Attached is what a capture filed the link under.
type Attached struct {
	Space *string  `json:"space"`
	Tags  []string `json:"tags"`
}

// Result is CaptureResult.
type Result struct {
	Link       Link     `json:"link"`
	Duplicate  bool     `json:"duplicate"`
	ListsAdded []string `json:"listsAdded"`
	Attached   Attached `json:"attached"`
}

// LookupResult is { found: false } or { found: true, link }.
type LookupResult struct {
	Found bool  `json:"found"`
	Link  *Link `json:"link,omitempty"`
}

// LinkMatchFor is linkMatchFor.
func LinkMatchFor(url string) LinkMatch {
	identified := IdentifySource(url)
	urls := []string{}
	seen := map[string]bool{}
	for _, u := range append(URLVariants(url), URLVariants(identified.URL)...) {
		if !seen[u] {
			seen[u] = true
			urls = append(urls, u)
		}
	}
	m := LinkMatch{Source: identified.Source, SourceID: identified.SourceID, URLs: urls, IDFragments: LegacyIDFragments(identified.Source, identified.SourceID)}
	if k, ok := NormalizeURLKey(identified.URL); ok {
		m.URLKey = &k
	}
	return m
}

func eqPtr(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// MatchStrength is matchStrength: 3 source id, 2 same item by URL, 1 same page, 0 none.
func MatchStrength(link Link, match LinkMatch) int {
	if match.SourceID != nil && *match.SourceID != "" {
		rowSource := ParseSourceTag(link.Source).Source
		if link.SourceID != nil && *link.SourceID == *match.SourceID && rowSource == match.Source {
			return 3
		}
		fromURL := IdentifySource(link.URL)
		if fromURL.Source == match.Source && eqPtr(fromURL.SourceID, match.SourceID) {
			return 2
		}
		return 0
	}
	var key string
	if link.URLKey != nil {
		key = *link.URLKey
	} else if k, ok := NormalizeURLKey(link.URL); ok {
		key = k
	}
	if key != "" && match.URLKey != nil && key == *match.URLKey {
		return 1
	}
	return 0
}

// PickMatch is pickMatch: strongest, then oldest.
func PickMatch(candidates []Link, match LinkMatch) *Link {
	var best *Link
	bestScore := 0
	for i := range candidates {
		link := &candidates[i]
		score := MatchStrength(*link, match)
		if score > bestScore || (score == bestScore && score > 0 && best != nil && link.CreatedAt.Time.Before(best.CreatedAt.Time)) {
			best = link
			bestScore = score
		}
	}
	if best == nil {
		return nil
	}
	out := *best
	return &out
}

func ensureUUID(value, what string) (string, error) {
	if !IsUUID(value) {
		return "", badInput(what + " must be a UUID")
	}
	return strings.ToLower(value), nil
}

// Service is the capture service for one user's store.
type Service struct {
	store Store
	opts  Options
}

// NewService is createCaptureService.
func NewService(store Store, opts Options) *Service { return &Service{store: store, opts: opts} }

func (s *Service) find(ctx context.Context, match LinkMatch) (*Link, error) {
	candidates, err := s.store.FindCandidates(ctx, match)
	if err != nil {
		return nil, err
	}
	return PickMatch(candidates, match), nil
}

func (s *Service) later(job EnrichJob) {
	if s.opts.EnrichLater == nil {
		return
	}
	defer func() { _ = recover() }()
	s.opts.EnrichLater(job)
}

func (s *Service) verify(ctx context.Context, in Input) (Attached, error) {
	out := Attached{Tags: []string{}}
	var spaces []string
	if in.SpaceID != nil {
		var err error
		if spaces, err = s.store.OwnedSpaceIDs(ctx, []string{*in.SpaceID}); err != nil {
			return out, err
		}
	}
	tags := []string{}
	if len(in.TagIDs) > 0 {
		var err error
		if tags, err = s.store.OwnedTagIDs(ctx, in.TagIDs); err != nil {
			return out, err
		}
	}
	if in.SpaceID != nil && len(spaces) == 0 {
		return out, notFound("Space not found")
	}
	if len(tags) != len(in.TagIDs) {
		return out, notFound("Tag not found")
	}
	if len(spaces) > 0 {
		out.Space = &spaces[0]
	}
	if tags != nil {
		out.Tags = tags
	}
	return out, nil
}

func (s *Service) attach(ctx context.Context, linkID string, owned Attached) (Attached, error) {
	if owned.Space != nil {
		if err := s.store.AddToSpace(ctx, linkID, *owned.Space); err != nil {
			return owned, err
		}
	}
	if len(owned.Tags) > 0 {
		if err := s.store.AddTags(ctx, linkID, owned.Tags); err != nil {
			return owned, err
		}
	}
	return owned, nil
}

func (s *Service) existing(ctx context.Context, link Link, in Input, owned Attached) (Result, error) {
	current := link.Lists
	added := []string{}
	for _, l := range in.Lists {
		if !contains(current, l) {
			added = append(added, l)
		}
	}
	if len(added) > 0 {
		merged := append(append([]string{}, current...), added...)
		if err := s.store.SetLists(ctx, link.ID, merged); err != nil {
			return Result{}, err
		}
		link.Lists = merged
	}
	known := KnownContentOf(in)
	hasText := link.Excerpt != nil && jscompat.Trim(*link.Excerpt) != ""
	status := ""
	if link.ContentStatus != nil {
		status = *link.ContentStatus
	}
	again := true
	switch status {
	case ContentDone:
		again = !hasText
	case ContentSkipped:
		again = known.Text != ""
	}
	if again {
		s.later(EnrichJob{LinkID: link.ID, URL: link.URL, Known: known})
	}
	att, err := s.attach(ctx, link.ID, owned)
	if err != nil {
		return Result{}, err
	}
	return Result{Link: link, Duplicate: true, ListsAdded: added, Attached: att}, nil
}

func parseISOTime(s string) *time.Time {
	ms, ok := parseISOms(s)
	if !ok {
		return nil
	}
	t := time.UnixMilli(ms).UTC()
	return &t
}

func firstNonEmpty(values ...*string) *string {
	for _, v := range values {
		if v != nil && *v != "" {
			return v
		}
	}
	return nil
}

// Capture saves in once (service.capture).
func (s *Service) Capture(ctx context.Context, in Input) (Result, error) {
	match := LinkMatchFor(in.URL)
	owned, err := s.verify(ctx, in)
	if err != nil {
		return Result{}, err
	}
	found, err := s.find(ctx, match)
	if err != nil {
		return Result{}, err
	}
	if found != nil {
		return s.existing(ctx, *found, in, owned)
	}

	needsEnrich := in.Title == nil || in.Description == nil || in.Image == nil
	var scraped PageMetadata
	if s.opts.EnrichLater == nil && needsEnrich && s.opts.Enrich != nil {
		if got, err := s.opts.Enrich(ctx, in.URL); err == nil {
			scraped = got
		}
	}
	identified := IdentifySource(in.URL)
	known := KnownContentOf(in)

	decodedTrim := func(v string) *string {
		if v == "" {
			return nil
		}
		return optStr(jscompat.Trim(DecodeHTMLEntities(v)))
	}
	row := NewLink{
		URL:             in.URL,
		Title:           firstNonEmpty(in.Title, decodedTrim(scraped.Title)),
		Description:     firstNonEmpty(in.Description, decodedTrim(scraped.Description)),
		FaviconURL:      firstNonEmpty(optStr(HTTPURL(scraped.Favicon)), in.Favicon),
		PreviewImageURL: firstNonEmpty(in.Image, optStr(HTTPURL(scraped.Image)), identified.FallbackImage),
		Source:          in.Source,
		SourceID:        in.SourceID,
		Lists:           in.Lists,
		CapturedBy:      in.CapturedBy,
		CapturedClient:  in.Client,
		URLKey:          match.URLKey,
	}
	if known.Text != "" {
		row.HasContent = true
		text := known.Text
		row.Excerpt = &text
		row.ContentMeta = KnownContentMeta(in.URL, known)
	}
	if s.opts.EnrichLater != nil {
		row.HasContent = true
		row.ContentStatus = strPtr(ContentPending)
	} else if known.Text != "" {
		row.ContentStatus = strPtr(ContentDone)
	}
	if in.PlatformSavedAt != nil {
		row.CreatedAt = parseISOTime(*in.PlatformSavedAt)
		row.PlatformSavedAt = row.CreatedAt
	}
	if in.PostedAt != nil {
		row.PostedAt = parseISOTime(*in.PostedAt)
	}

	link, err := s.store.InsertLink(ctx, row)
	if err != nil {
		if !errors.Is(err, ErrConflict) {
			return Result{}, err
		}
		winner, ferr := s.find(ctx, match)
		if ferr != nil {
			return Result{}, ferr
		}
		if winner == nil {
			return Result{}, err
		}
		return s.existing(ctx, *winner, in, owned)
	}
	s.later(EnrichJob{LinkID: link.ID, URL: link.URL, Known: known})
	att, err := s.attach(ctx, link.ID, owned)
	if err != nil {
		return Result{}, err
	}
	return Result{Link: link, ListsAdded: []string{}, Attached: att}, nil
}

// Lookup is service.lookup: the saved link that is the same thing as url.
func (s *Service) Lookup(ctx context.Context, url string) (LookupResult, error) {
	valid := HTTPURL(url)
	if valid == "" {
		return LookupResult{}, badInput("A valid http(s) url is required")
	}
	link, err := s.find(ctx, LinkMatchFor(valid))
	if err != nil {
		return LookupResult{}, err
	}
	if link == nil {
		return LookupResult{}, nil
	}
	return LookupResult{Found: true, Link: link}, nil
}

// SpaceFiling is addToSpace's answer.
type SpaceFiling struct {
	LinkID  string `json:"linkId"`
	SpaceID string `json:"spaceId"`
}

// AddToSpace files a saved link into a space (idempotent).
func (s *Service) AddToSpace(ctx context.Context, linkID, spaceID string) (SpaceFiling, error) {
	link, err := ensureUUID(linkID, "linkId")
	if err != nil {
		return SpaceFiling{}, err
	}
	space, err := ensureUUID(spaceID, "spaceId")
	if err != nil {
		return SpaceFiling{}, err
	}
	links, err := s.store.OwnedLinkIDs(ctx, []string{link})
	if err != nil {
		return SpaceFiling{}, err
	}
	spaces, err := s.store.OwnedSpaceIDs(ctx, []string{space})
	if err != nil {
		return SpaceFiling{}, err
	}
	if len(links) == 0 {
		return SpaceFiling{}, notFound("Link not found")
	}
	if len(spaces) == 0 {
		return SpaceFiling{}, notFound("Space not found")
	}
	if err := s.store.AddToSpace(ctx, link, space); err != nil {
		return SpaceFiling{}, err
	}
	return SpaceFiling{LinkID: link, SpaceID: space}, nil
}

// Remove undoes a capture; false when there was nothing to delete.
func (s *Service) Remove(ctx context.Context, linkID string) (bool, error) {
	link, err := ensureUUID(linkID, "linkId")
	if err != nil {
		return false, err
	}
	owned, err := s.store.OwnedLinkIDs(ctx, []string{link})
	if err != nil || len(owned) == 0 {
		return false, err
	}
	return s.store.DeleteLink(ctx, owned[0])
}
