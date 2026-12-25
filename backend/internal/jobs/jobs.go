// Package jobs runs memexd's background work on River, a Postgres-backed job
// queue, in place of the Worker's ctx.waitUntil.
//
// One kind of job so far: FetchLinkContent, the read behind a capture. A
// capture answers at once; this job asks memex-scraper what the link says and
// writes it on the link through capture.NewEnricher (the same rules as
// memex-api's enrich.ts). Every read and write the job makes goes through an
// EnrichStore built for the job's own user (Config.Stores), so the owning
// user is part of the job and never re-derived.
//
// River keeps its tables in their own schema (Config.Schema, "river" by
// default), created by cmd/rivermigrate, never by memexd: nothing here
// migrates on start. The River client uses the pool's login role (not SET
// ROLE authenticated); that role needs the grants in backend/README.md.
//
// With no ScraperURL the Runner is inert: no River client is made, nothing
// is enqueued, Start and Stop do nothing.
package jobs

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivertype"

	"github.com/ryanpatk/memex/backend/internal/auth"
	"github.com/ryanpatk/memex/backend/internal/capture"
)

// DefaultSchema is where River's tables live.
const DefaultSchema = "river"

// KindFetchLinkContent is the job kind stored in river.river_job.kind.
const KindFetchLinkContent = "fetch_link_content"

const (
	// MaxAttempts per job. Only a scraper that didn't answer is retried; the
	// last attempt writes the outcome exactly as the Worker's single read does.
	MaxAttempts = 3
	// JobTimeout bounds one attempt (the scraper's own limit is 9 s).
	JobTimeout = 30 * time.Second
)

// FetchLinkContentArgs is one read behind a capture. UserID and LinkID make
// it unique while it is waiting or running, so saving the same link twice in
// a row enqueues one read.
type FetchLinkContentArgs struct {
	UserID string `json:"user_id" river:"unique"`
	LinkID string `json:"link_id" river:"unique"`
	URL    string `json:"url"`
	// FetchedBy is who asked for the read ("api", "mcp"), for
	// content_meta.fetched_by; empty means Config.FetchedBy.
	FetchedBy string               `json:"fetched_by,omitempty"`
	Known     capture.KnownContent `json:"known"`
}

// Kind implements river.JobArgs.
func (FetchLinkContentArgs) Kind() string { return KindFetchLinkContent }

// InsertOpts implements river.JobArgsWithInsertOpts.
func (FetchLinkContentArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		MaxAttempts: MaxAttempts,
		UniqueOpts: river.UniqueOpts{
			ByArgs: true,
			// Not `completed`: a link saved again later gets another read
			// (capture decides when that is needed).
			ByState: []rivertype.JobState{
				rivertype.JobStateAvailable,
				rivertype.JobStatePending,
				rivertype.JobStateRunning,
				rivertype.JobStateRetryable,
				rivertype.JobStateScheduled,
			},
		},
	}
}

// Enqueuer is what a capture's EnrichLater calls. It never fails the
// capture: errors are logged.
type Enqueuer interface {
	EnqueueEnrich(ctx context.Context, userID string, job capture.EnrichJob)
}

// NoopEnqueuer enqueues nothing (no scraper configured, tests).
type NoopEnqueuer struct{}

// EnqueueEnrich implements Enqueuer.
func (NoopEnqueuer) EnqueueEnrich(context.Context, string, capture.EnrichJob) {}

// Config builds a Runner.
type Config struct {
	// Pool connects as the login role River runs with.
	Pool *pgxpool.Pool
	// Schema holds River's tables; default DefaultSchema.
	Schema string
	// ScraperURL is memex-scraper's base URL. Empty: the Runner is inert.
	ScraperURL string
	// FetchedBy goes into content_meta.fetched_by ("api" for captures).
	FetchedBy string
	// Stores gives the EnrichStore for one user: every query it makes is
	// limited to that user's rows. Required when ScraperURL is set.
	Stores func(userID string) capture.EnrichStore
	Logger *slog.Logger
	// Workers is how many jobs run at once; default 4.
	Workers int
	// HTTPClient for the scraper; default a client with no extra timeout
	// (the scraper call has its own).
	HTTPClient *http.Client
	// Scraper overrides the HTTP scraper (tests).
	Scraper capture.Scraper
	// Now is the clock written as content_fetched_at; default time.Now.
	Now func() time.Time
	// FetchCooldown is River's poll interval when idle (tests shorten it).
	FetchCooldown time.Duration
	// RetryPolicy overrides River's backoff between attempts (tests).
	RetryPolicy river.ClientRetryPolicy
}

// FixedRetry waits the same time before every retry, in place of River's
// backoff (tests, and JOBS_TEST_RETRY_DELAY in development and test).
type FixedRetry time.Duration

// NextRetry implements river.ClientRetryPolicy.
func (d FixedRetry) NextRetry(*rivertype.JobRow) time.Time { return time.Now().Add(time.Duration(d)) }

// Runner owns the River client (nil when inert).
type Runner struct {
	client *river.Client[pgx.Tx]
	logger *slog.Logger
}

// New builds a Runner. It neither migrates nor starts anything.
func New(cfg Config) (*Runner, error) {
	logger := cfg.Logger
	if logger == nil {
		logger = slog.Default()
	}
	r := &Runner{logger: logger}
	if cfg.ScraperURL == "" && cfg.Scraper == nil {
		return r, nil
	}
	if cfg.Pool == nil {
		return nil, errors.New("jobs: Pool is required")
	}
	if cfg.Stores == nil {
		return nil, errors.New("jobs: Stores is required")
	}
	schema := cfg.Schema
	if schema == "" {
		schema = DefaultSchema
	}
	workersN := cfg.Workers
	if workersN <= 0 {
		workersN = 4
	}
	scraper := cfg.Scraper
	if scraper == nil {
		client := cfg.HTTPClient
		if client == nil {
			client = &http.Client{}
		}
		hs := capture.NewHTTPScraper(cfg.ScraperURL, client)
		hs.Log = func(msg string) { logger.Warn(msg) }
		scraper = hs
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}

	workers := river.NewWorkers()
	if err := river.AddWorkerSafely(workers, &fetchWorker{
		stores:    cfg.Stores,
		scraper:   scraper,
		fetchedBy: cfg.FetchedBy,
		now:       now,
		logger:    logger,
	}); err != nil {
		return nil, err
	}
	rc := &river.Config{
		Schema:  schema,
		Workers: workers,
		Queues:  map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: workersN}},
		Logger:  logger,
	}
	if cfg.RetryPolicy != nil {
		rc.RetryPolicy = cfg.RetryPolicy
	}
	if cfg.FetchCooldown > 0 {
		rc.FetchCooldown = cfg.FetchCooldown
		rc.FetchPollInterval = cfg.FetchCooldown
	}
	client, err := river.NewClient(riverpgxv5.New(cfg.Pool), rc)
	if err != nil {
		return nil, fmt.Errorf("jobs: river client: %w", err)
	}
	r.client = client
	return r, nil
}

// Enabled reports whether jobs are enqueued and worked.
func (r *Runner) Enabled() bool { return r != nil && r.client != nil }

// Client is the River client (nil when inert), for tests and operations.
func (r *Runner) Client() *river.Client[pgx.Tx] { return r.client }

// Start begins working jobs.
func (r *Runner) Start(ctx context.Context) error {
	if !r.Enabled() {
		return nil
	}
	return r.client.Start(ctx)
}

// Stop waits for running jobs to finish (until ctx ends).
func (r *Runner) Stop(ctx context.Context) error {
	if !r.Enabled() {
		return nil
	}
	return r.client.Stop(ctx)
}

func argsFor(userID string, job capture.EnrichJob) (FetchLinkContentArgs, error) {
	user, okUser := auth.NormalizeUUID(userID)
	link, okLink := auth.NormalizeUUID(job.LinkID)
	if !okUser || !okLink {
		return FetchLinkContentArgs{}, errors.New("jobs: user and link ids must be UUIDs")
	}
	return FetchLinkContentArgs{
		UserID: user,
		LinkID: link,
		URL:    job.URL,
		Known:  job.Known,
	}, nil
}

// Enqueue adds a read for userID's link. A no-op when inert. A duplicate
// (the same link already waiting) is not an error.
func (r *Runner) Enqueue(ctx context.Context, job capture.EnrichJob, userID string) error {
	return r.enqueueAs(ctx, job, userID, "")
}

func (r *Runner) enqueueAs(ctx context.Context, job capture.EnrichJob, userID, fetchedBy string) error {
	if !r.Enabled() {
		return nil
	}
	args, err := argsFor(userID, job)
	if err != nil {
		return err
	}
	args.FetchedBy = fetchedBy
	_, err = r.client.Insert(ctx, args, nil)
	return err
}

// As is an Enqueuer whose reads are recorded as fetched by fetchedBy
// ("api" for /api/capture, "mcp" for save_link), as the Worker labels them.
func (r *Runner) As(fetchedBy string) Enqueuer { return labelled{r: r, by: fetchedBy} }

type labelled struct {
	r  *Runner
	by string
}

func (l labelled) EnqueueEnrich(ctx context.Context, userID string, job capture.EnrichJob) {
	if err := l.r.enqueueAs(context.WithoutCancel(ctx), job, userID, l.by); err != nil {
		l.r.logger.Warn("link content: not enqueued", slog.String("err", err.Error()))
	}
}

// EnqueueTx is Enqueue inside tx, so the job exists only if tx commits. tx
// must be able to write River's tables: a transaction under the login role,
// not one that has SET ROLE authenticated (see backend/README.md → Jobs).
func (r *Runner) EnqueueTx(ctx context.Context, tx pgx.Tx, job capture.EnrichJob, userID string) error {
	if !r.Enabled() {
		return nil
	}
	args, err := argsFor(userID, job)
	if err != nil {
		return err
	}
	_, err = r.client.InsertTx(ctx, tx, args, nil)
	return err
}

// EnqueueEnrich implements Enqueuer: errors are logged, never returned. The
// log never carries the URL (it can hold a token) or any text.
func (r *Runner) EnqueueEnrich(ctx context.Context, userID string, job capture.EnrichJob) {
	if err := r.Enqueue(context.WithoutCancel(ctx), job, userID); err != nil {
		r.logger.Warn("link content: not enqueued", slog.String("err", err.Error()))
	}
}

// errScraperUnanswered makes River retry an attempt that wrote nothing.
var errScraperUnanswered = errors.New("link content: the scraper did not answer; will retry")

type fetchWorker struct {
	river.WorkerDefaults[FetchLinkContentArgs]
	stores    func(userID string) capture.EnrichStore
	scraper   capture.Scraper
	fetchedBy string
	now       func() time.Time
	logger    *slog.Logger
}

func (w *fetchWorker) Timeout(*river.Job[FetchLinkContentArgs]) time.Duration { return JobTimeout }

// Work reads the page once per attempt. When the scraper doesn't answer and
// attempts remain, nothing is written and River retries; otherwise the
// enricher writes the outcome (done, skipped, or failed with attempts + 1),
// as memex-api's single read would.
func (w *fetchWorker) Work(ctx context.Context, job *river.Job[FetchLinkContentArgs]) error {
	a := job.Args
	if !auth.IsUUID(a.UserID) || !auth.IsUUID(a.LinkID) {
		// A malformed job can never succeed: cancel it rather than retry.
		return river.JobCancel(errors.New("jobs: malformed fetch_link_content args"))
	}
	scraped, err := w.scraper.Scrape(ctx, a.URL, a.Known)
	if err != nil {
		scraped = nil
	}
	if scraped == nil && job.Attempt < job.MaxAttempts {
		return errScraperUnanswered
	}
	once := capture.ScraperFunc(func(context.Context, string, capture.KnownContent) (capture.ScrapedContent, error) {
		return scraped, nil
	})
	log := func(msg string) { w.logger.Warn(msg, slog.String("kind", KindFetchLinkContent)) }
	by := w.fetchedBy
	if a.FetchedBy != "" {
		by = a.FetchedBy
	}
	enrich := capture.NewEnricher(w.stores(a.UserID), once, by, w.now, log)
	outcome := enrich(ctx, capture.EnrichJob{LinkID: a.LinkID, URL: a.URL, Known: a.Known})
	if outcome == capture.EnrichError {
		return fmt.Errorf("link content: not written")
	}
	return nil
}
