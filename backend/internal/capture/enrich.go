package capture

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/ryanpatk/memex/backend/internal/jscompat"
)

// Port of capture/enrich.ts (the read behind a capture) and
// api/src/scraper.ts (the request to memex-scraper).

// Scraper asks memex-scraper what a saved link says. A nil answer means it
// didn't answer (slow, down, blocked).
type Scraper interface {
	Scrape(ctx context.Context, url string, known KnownContent) (ScrapedContent, error)
}

// ScraperFunc adapts a function to Scraper.
type ScraperFunc func(ctx context.Context, url string, known KnownContent) (ScrapedContent, error)

// Scrape implements Scraper.
func (f ScraperFunc) Scrape(ctx context.Context, url string, known KnownContent) (ScrapedContent, error) {
	return f(ctx, url, known)
}

// ScrapeTimeout is SCRAPE_TIMEOUT_MS.
const ScrapeTimeout = 9 * time.Second

// HTTPScraper calls memex-scraper's POST /api/scrape.
type HTTPScraper struct {
	base   string
	client *http.Client
	// Log gets one short line per failure: a status code or an error kind, never a URL or fetched text.
	Log func(msg string)
}

// NewHTTPScraper is scrapeContent's URL target. An empty baseURL makes a
// scraper that never answers.
func NewHTTPScraper(baseURL string, client *http.Client) *HTTPScraper {
	if client == nil {
		client = &http.Client{}
	}
	return &HTTPScraper{base: strings.TrimRight(baseURL, "/"), client: client}
}

func (s *HTTPScraper) log(msg string) {
	if s.Log != nil {
		s.Log(msg)
	}
}

// Scrape implements Scraper; it never returns an error, only nil content.
func (s *HTTPScraper) Scrape(ctx context.Context, url string, known KnownContent) (ScrapedContent, error) {
	if s.base == "" {
		return nil, nil
	}
	body := map[string]any{"url": url}
	if !known.Empty() {
		body["known"] = known
	}
	payload, _ := json.Marshal(body)
	ctx, cancel := context.WithTimeout(ctx, ScrapeTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.base+"/api/scrape", bytes.NewReader(payload))
	if err != nil {
		s.log("memex: scraper request could not be built")
		return nil, nil
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := s.client.Do(req)
	if err != nil {
		s.log("memex: scraper unreachable")
		return nil, nil
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	var answer struct {
		Success bool            `json:"success"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(raw, &answer); err != nil || res.StatusCode < 200 || res.StatusCode > 299 || !answer.Success {
		s.log("memex: scrape failed (" + strconv.Itoa(res.StatusCode) + ")")
		return nil, nil
	}
	var data any
	if err := jsonUnmarshal(answer.Data, &data); err != nil {
		s.log("memex: scrape failed (bad data)")
		return nil, nil
	}
	m, ok := data.(map[string]any)
	if !ok {
		s.log("memex: scrape failed (bad data)")
		return nil, nil
	}
	return ScrapedContent(m), nil
}

// EnrichOutcome is how one read went.
type EnrichOutcome string

const (
	EnrichDone    EnrichOutcome = "done"
	EnrichFailed  EnrichOutcome = "failed"
	EnrichSkipped EnrichOutcome = "skipped"
	EnrichGone    EnrichOutcome = "gone"
	EnrichError   EnrichOutcome = "error"
)

// Enricher runs one read.
type Enricher func(ctx context.Context, job EnrichJob) EnrichOutcome

// EnrichStore is what the read needs of a Store.
type EnrichStore interface {
	GetLink(ctx context.Context, linkID string) (*Link, error)
	UpdateContent(ctx context.Context, linkID string, update ContentUpdate) error
}

// NewEnricher is createLinkEnricher. now and log may be nil.
func NewEnricher(store EnrichStore, scraper Scraper, fetchedBy string, now func() time.Time, log func(string)) Enricher {
	if now == nil {
		now = time.Now
	}
	logf := func(msg string) {
		if log != nil {
			log(msg)
		}
	}
	return func(ctx context.Context, job EnrichJob) (outcome EnrichOutcome) {
		defer func() {
			if r := recover(); r != nil {
				logf("link content: not written (panic)")
				outcome = EnrichError
			}
		}()
		var scraped ScrapedContent
		if scraper != nil {
			got, err := scraper.Scrape(ctx, job.URL, job.Known)
			if err == nil {
				scraped = got
			}
		}
		current, err := store.GetLink(ctx, job.LinkID)
		if err != nil {
			logf("link content: not written (error)")
			return EnrichError
		}
		if current == nil {
			return EnrichGone
		}
		prev := PreviousContent{}
		if current.Excerpt != nil && jscompat.Trim(*current.Excerpt) != "" {
			prev.Excerpt = current.Excerpt
		} else if job.Known.Text != "" {
			t := job.Known.Text
			prev.Excerpt = &t
		}
		if len(current.ContentMeta) > 0 && string(current.ContentMeta) != "null" {
			prev.ContentMeta = current.ContentMeta
		} else if m := KnownContentMeta(job.URL, job.Known); m != nil {
			prev.ContentMeta = m
		}
		patch := ContentFromScrape(scraped, jscompat.ISO(now()), fetchedBy, &prev)
		var safe ScrapedContent
		if scraped != nil {
			safe = ScrapedContent{}
			for k, v := range scraped {
				safe[k] = v
			}
			delete(safe, "image")
			delete(safe, "logo")
			if img := HTTPURL(scraped["image"]); img != "" {
				safe["image"] = img
			}
			if logo := HTTPURL(scraped["logo"]); logo != "" {
				safe["logo"] = logo
			}
		}
		update := ContentUpdate{
			Patch: &patch,
			LinkFields: FillFromScrape(LinkFields{
				Title:           current.Title,
				Description:     current.Description,
				FaviconURL:      current.FaviconURL,
				PreviewImageURL: current.PreviewImageURL,
			}, safe),
		}
		if err := store.UpdateContent(ctx, job.LinkID, update); err != nil {
			logf("link content: not written (error)")
			return EnrichError
		}
		if patch.ContentStatus == ContentFailed {
			logf("link content: the page could not be read")
		}
		if patch.ContentStatus == ContentPending {
			return EnrichDone
		}
		return EnrichOutcome(patch.ContentStatus)
	}
}
