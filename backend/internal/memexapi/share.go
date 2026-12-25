package memexapi

import (
	"context"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/ryanpatk/memex/backend/internal/capture"
	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// ShareClient is SHARE_CLIENT: captured_client when the request names none.
const ShareClient = "iOS Shortcut"

var shareClientRE = regexp.MustCompile(`^[A-Za-z0-9_ .:@/+()-]{1,80}$`)

type shareAnswer struct {
	status int
	body   jscompat.Object
}

func shareFail(msg string) shareAnswer {
	return shareAnswer{http.StatusBadRequest, jscompat.Object{
		{K: "success", V: false}, {K: "error", V: msg}, {K: "message", V: "Not saved: " + msg},
	}}
}

// labelOf names a link in a message: its title (cut to 80), else the host.
func labelOf(l capture.Link) string {
	if l.Title != nil {
		if t := jscompat.Trim(*l.Title); t != "" {
			if jscompat.Len(t) > 80 {
				return jscompat.Slice(t, 79) + "…"
			}
			return t
		}
	}
	u, err := url.Parse(l.URL)
	if err != nil || u.Hostname() == "" {
		return l.URL
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
}

// share is handleShare (api/src/share.ts): a link through the capture
// service, anything else a Home jot; every answer has a one-line message.
func (h *Handler) share(ctx context.Context, raw any, svc *capture.Service, userID string) (shareAnswer, error) {
	b, _ := raw.(map[string]any)
	str := func(k string) any {
		if s, isStr := b[k].(string); isStr {
			return s
		}
		return nil
	}
	text := str("text")
	if text == nil {
		text = str("input")
	}
	shared := capture.ParseSharedContent(capture.SharePayload{Text: text, URL: str("url"), Title: str("title")})
	if shared.Kind == "empty" {
		return shareFail("there was nothing to save. Share a link or some text."), nil
	}

	named := ""
	if s, isStr := b["client"].(string); isStr {
		named = jscompat.Trim(s)
	}
	client := ShareClient
	if shareClientRE.MatchString(named) {
		client = named
	}

	if shared.Kind == "link" {
		body := map[string]any{"url": shared.URL, "capturedBy": "share", "client": client}
		if shared.Title != nil {
			body["title"] = *shared.Title
		}
		if shared.Note != nil {
			body["note"] = *shared.Note
		}
		in, msg := capture.ParseCaptureInput(body, capture.ParseOptions{
			DefaultCapturedBy: "share", AllowedCapturedBy: []string{"share"}, Now: h.cfg.Now().UnixMilli(),
		})
		if msg != "" {
			return shareFail(msg), nil
		}
		res, err := svc.Capture(ctx, in)
		if err != nil {
			return shareAnswer{}, err
		}
		brief := jscompat.Object{{K: "id", V: res.Link.ID}, {K: "url", V: res.Link.URL}, {K: "title", V: res.Link.Title}}
		data := jscompat.Object{{K: "kind", V: "link"}, {K: "duplicate", V: res.Duplicate}, {K: "link", V: brief}}
		if res.Duplicate {
			return shareAnswer{http.StatusOK, jscompat.Object{
				{K: "success", V: true}, {K: "message", V: "Already in memex: " + labelOf(res.Link)}, {K: "data", V: data},
			}}, nil
		}
		return shareAnswer{http.StatusCreated, jscompat.Object{
			{K: "success", V: true}, {K: "message", V: "Saved to memex: " + labelOf(res.Link)}, {K: "data", V: data},
		}}, nil
	}

	id, err := h.cfg.DB.InsertSharedJot(ctx, userID, shared.Text, client)
	if err != nil {
		return shareAnswer{}, err
	}
	return shareAnswer{http.StatusCreated, jscompat.Object{
		{K: "success", V: true}, {K: "message", V: "Saved to your Journal"},
		{K: "data", V: jscompat.Object{{K: "kind", V: "jot"}, {K: "id", V: id}}},
	}}, nil
}
