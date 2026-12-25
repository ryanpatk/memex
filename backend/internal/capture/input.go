package capture

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of capture/input.ts: the vocabulary and validation of anything a
// client sends.

// Captured-by values.
const (
	CapturedByApp       = "app"
	CapturedByExtension = "extension"
	CapturedByResync    = "resync"
	CapturedByShare     = "share"
	CapturedByAPI       = "api"
	CapturedByAgent     = "agent"
)

// CapturedByValues is CAPTURED_BY.
var CapturedByValues = []string{"app", "extension", "resync", "share", "api", "agent"}

// CaptureLists is CAPTURE_LISTS.
var CaptureLists = []string{"bookmarked", "saved", "liked"}

// MaxLists is the most lists one capture may name.
const MaxLists = 8

// Limits is LIMITS.
var Limits = struct {
	URL, Title, Description, Client, TagIDs, Excerpt, AuthorName int
}{2048, 500, 5000, 80, 20, PostExcerptMax, 100}

var uuidRE = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// IsUUID is isUuid: a canonical 8-4-4-4-12 hex UUID string.
func IsUUID(v any) bool {
	s, ok := v.(string)
	return ok && uuidRE.MatchString(s)
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func isControl(r rune) bool { return unicode.Is(unicode.Cc, r) }

// IsCaptureList is isCaptureList.
func IsCaptureList(v any) bool {
	s, ok := v.(string)
	if !ok {
		return false
	}
	if contains(CaptureLists, s) {
		return true
	}
	if !strings.HasPrefix(s, "board:") || jscompat.Trim(s) != s {
		return false
	}
	name := s[len("board:"):]
	n := utf8.RuneCountInString(name)
	if n < 1 || n > 100 {
		return false
	}
	for _, r := range name {
		if isControl(r) {
			return false
		}
	}
	return true
}

// BoardList is boardList: `board:<name>` for a Pinterest board, or "".
func BoardList(name any) string {
	s, ok := name.(string)
	if !ok {
		return ""
	}
	clean := strings.Map(func(r rune) rune {
		if isControl(r) {
			return -1
		}
		return r
	}, DecodeHTMLEntities(s))
	clean = jscompat.Trim(jscompat.Slice(jscompat.Trim(jscompat.CollapseSpace(clean)), 100))
	if clean == "" {
		return ""
	}
	return "board:" + clean
}

func httpURLPattern(s string) bool {
	if len(s) < 8 {
		return false
	}
	lower := strings.ToLower(s)
	var rest string
	switch {
	case strings.HasPrefix(lower, "https://"):
		rest = s[8:]
	case strings.HasPrefix(lower, "http://"):
		rest = s[7:]
	default:
		return false
	}
	if rest == "" {
		return false
	}
	for _, r := range rest {
		if jscompat.IsSpace(r) {
			return false
		}
	}
	return true
}

// HTTPURL is httpUrl: the trimmed string when it is an http(s) URL with no
// whitespace within the length limit, else "".
func HTTPURL(v any) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	t := jscompat.Trim(s)
	if t == "" || jscompat.Len(t) > Limits.URL || !httpURLPattern(t) {
		return ""
	}
	u, ok := parseWebURL(t)
	if !ok || u.Hostname == "" {
		return ""
	}
	return t
}

// SourceTag is parseSourceTag's answer.
type SourceTag struct {
	Source     string // "" for none
	Lists      []string
	CapturedBy string // "" for none
}

// ParseSourceTag is parseSourceTag.
func ParseSourceTag(tag *string) SourceTag {
	if tag == nil || *tag == "" {
		return SourceTag{Lists: []string{}}
	}
	t := *tag
	if isSourceKey(t) {
		return SourceTag{Source: t, Lists: []string{}}
	}
	if t == "extension" {
		return SourceTag{Lists: []string{}, CapturedBy: CapturedByExtension}
	}
	parts := strings.Split(t, ":")
	platform := parts[0]
	if !isSourceKey(platform) {
		return SourceTag{Lists: []string{}}
	}
	list := ""
	if len(parts) > 1 {
		switch verb := parts[1]; verb {
		case "bookmark":
			list = "bookmarked"
		case "save":
			list = "saved"
		case "like":
			list = "liked"
		default:
			if IsCaptureList(verb) {
				list = verb
			}
		}
	}
	out := SourceTag{Source: platform, Lists: []string{}, CapturedBy: CapturedByExtension}
	if list != "" {
		out.Lists = []string{list}
	}
	return out
}

// Input is a validated capture request (CaptureInput).
type Input struct {
	URL             string
	Source          string
	SourceID        *string
	Lists           []string
	CapturedBy      string
	Client          *string
	Title           *string
	Description     *string
	Image           *string
	Favicon         *string
	SpaceID         *string
	TagIDs          []string
	Excerpt         *string
	AuthorName      *string
	AuthorHandle    *string
	PostedAt        *string
	PlatformSavedAt *string
}

// ParseOptions is ParseCaptureOptions. Now is epoch ms.
type ParseOptions struct {
	DefaultCapturedBy string
	AllowedCapturedBy []string
	DefaultClient     *string
	Now               int64
}

func textField(v any, max int) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	t := jscompat.Trim(DecodeHTMLEntities(s))
	if t == "" {
		return nil
	}
	t = jscompat.Slice(t, max)
	return &t
}

func optStr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

var (
	sourceParamRE = regexp.MustCompile(`^[a-z0-9:_-]{1,40}$`)
	clientNameRE  = regexp.MustCompile(`^[A-Za-z0-9_ .:@/+()-]{1,80}$`)
)

// ParseCaptureInput is parseCaptureInput; err non-empty on refusal.
func ParseCaptureInput(body any, opts ParseOptions) (Input, string) {
	b, ok := body.(map[string]any)
	if !ok {
		return Input{}, "Body must be a JSON object"
	}
	rawURL := HTTPURL(b["url"])
	if rawURL == "" {
		return Input{}, "A valid http(s) url is required"
	}
	identified := IdentifySource(rawURL)

	claimed := ""
	var lists []string
	addList := func(l string) {
		if !contains(lists, l) {
			lists = append(lists, l)
		}
	}
	legacyCapturedBy := ""
	if b["source"] != nil {
		s, ok := b["source"].(string)
		if !ok || !sourceParamRE.MatchString(s) {
			return Input{}, "Invalid source"
		}
		tag := ParseSourceTag(&s)
		if tag.Source == "" && tag.CapturedBy == "" {
			return Input{}, `Unknown source "` + s + `"`
		}
		claimed = tag.Source
		for _, l := range tag.Lists {
			addList(l)
		}
		legacyCapturedBy = tag.CapturedBy
	}
	if claimed != "" && claimed != SourceWeb && claimed != identified.Source {
		return Input{}, "url is not a " + claimed + " item"
	}

	if sid := b["sourceId"]; sid != nil {
		_, isStr := sid.(string)
		_, isNum := jsNumber(sid)
		if !isStr && !isNum {
			return Input{}, "Invalid sourceId"
		}
		id := jsString(sid)
		if identified.Source == SourceWeb {
			return Input{}, "sourceId is only accepted for x, pinterest and youtube urls"
		}
		if !IsValidSourceID(identified.Source, id) {
			return Input{}, "Invalid " + identified.Source + " sourceId"
		}
		if identified.SourceID == nil || id != *identified.SourceID {
			return Input{}, "sourceId does not match url"
		}
	}

	var listValues any = []any{}
	if b["lists"] != nil {
		listValues = b["lists"]
	} else if b["list"] != nil {
		listValues = []any{b["list"]}
	}
	arr, ok := listValues.([]any)
	if !ok {
		return Input{}, "lists must be an array"
	}
	for _, l := range arr {
		if !IsCaptureList(l) {
			return Input{}, `Unknown list "` + jscompat.Slice(jsString(l), 40) + `" (bookmarked · saved · liked · board:<name>)`
		}
		addList(l.(string))
	}
	if len(lists) > MaxLists {
		return Input{}, "At most " + strconv.Itoa(MaxLists) + " lists"
	}

	dates, derr := ParseCaptureDates(b, identified.Source, identified.SourceID, opts.Now)
	if derr != "" {
		return Input{}, derr
	}

	capturedBy := opts.DefaultCapturedBy
	if legacyCapturedBy != "" && contains(opts.AllowedCapturedBy, legacyCapturedBy) {
		capturedBy = legacyCapturedBy
	}
	if cb := b["capturedBy"]; cb != nil {
		s, isStr := cb.(string)
		if !isStr || !contains(CapturedByValues, s) {
			return Input{}, "Unknown capturedBy"
		}
		if !contains(opts.AllowedCapturedBy, s) {
			return Input{}, `capturedBy "` + s + `" is not allowed here`
		}
		capturedBy = s
	}

	client := opts.DefaultClient
	if c := b["client"]; c != nil {
		s, isStr := c.(string)
		if !isStr || !clientNameRE.MatchString(jscompat.Trim(s)) {
			return Input{}, "Invalid client name"
		}
		t := jscompat.Trim(s)
		client = &t
	}

	var spaceID *string
	if sp := b["spaceId"]; sp != nil && sp != "" {
		if !IsUUID(sp) {
			return Input{}, "spaceId must be a UUID"
		}
		lower := strings.ToLower(sp.(string))
		spaceID = &lower
	}

	var tagValues any = []any{}
	if b["tagIds"] != nil {
		tagValues = b["tagIds"]
	}
	tags, ok := tagValues.([]any)
	if !ok {
		return Input{}, "tagIds must be an array"
	}
	if len(tags) > Limits.TagIDs {
		return Input{}, "At most " + strconv.Itoa(Limits.TagIDs) + " tagIds"
	}
	tagIDs := []string{}
	for _, t := range tags {
		if !IsUUID(t) {
			return Input{}, "tagIds must be UUIDs"
		}
	}
	for _, t := range tags {
		lower := strings.ToLower(t.(string))
		if !contains(tagIDs, lower) {
			tagIDs = append(tagIDs, lower)
		}
	}

	if e := b["excerpt"]; e != nil {
		if _, ok := e.(string); !ok {
			return Input{}, "excerpt must be text"
		}
	}
	if e := b["authorName"]; e != nil {
		if _, ok := e.(string); !ok {
			return Input{}, "authorName must be text"
		}
	}
	if e := b["authorHandle"]; e != nil {
		if _, ok := e.(string); !ok {
			return Input{}, "authorHandle must be text"
		}
	}
	authorHandle := optStr(NormalizeHandle(b["authorHandle"]))
	var authorName *string
	if s, ok := b["authorName"].(string); ok {
		authorName = optStr(jscompat.Slice(jscompat.Trim(jscompat.CollapseSpace(DecodeHTMLEntities(s))), Limits.AuthorName))
	}

	note := textField(b["note"], Limits.Description)
	description := note
	if description == nil {
		description = textField(b["description"], Limits.Description)
	}
	if lists == nil {
		lists = []string{}
	}
	return Input{
		URL:             identified.URL,
		Source:          identified.Source,
		SourceID:        identified.SourceID,
		Lists:           lists,
		CapturedBy:      capturedBy,
		Client:          client,
		Title:           textField(b["title"], Limits.Title),
		Description:     description,
		Image:           optStr(HTTPURL(b["image"])),
		Favicon:         optStr(HTTPURL(b["favicon"])),
		SpaceID:         spaceID,
		TagIDs:          tagIDs,
		Excerpt:         optStr(CapExcerpt(b["excerpt"], Limits.Excerpt, false)),
		AuthorName:      authorName,
		AuthorHandle:    authorHandle,
		PostedAt:        dates.PostedAt,
		PlatformSavedAt: dates.PlatformSavedAt,
	}, ""
}
