# memex-scraper

Stateless Cloudflare Worker that turns a URL into what a card needs: the link's
metadata and, since Milestone B1, what the link **says** (an X post's text, or
the start of an ordinary page's readable text).

```
GET  /api/scrape?url=https://example.com/page
POST /api/scrape   { "url": "https://example.com/page", "known"?: { "text"?, "author_name"?, "author_handle"? } }

→ { "success": true, "data": {
      "title", "description", "image", "logo", "url", "scrapedAt",      // the original six, unchanged
      "excerpt", "kind", "source",                                       // what it says, what it is, who answered
      "author"?: { "name"?, "handle"?, "avatar"? },
      "media"?: [{ "type": "photo" | "video", "url", "thumb"? }],        // at most 4; for a video, url is its still frame
      "quoted"?: { "text", "author_name"?, "author_handle"?, "url"? },   // text capped at 300
      "thread"?, "lang"?, "truncated"?, "created_at"? } }
```

- `kind` is `"x-post"` or `"page"`. `source` is which reader answered:
  `extension` · `fxtwitter` · `syndication` · `oembed` · `meta` for a post,
  `page` (readable text) or `meta` (the page's own description) for a page.
  It is left out when there is no text.
- `excerpt` is plain text, entities decoded, whitespace tidied: a post whole up
  to 4,000 characters (its line breaks kept), a page's first 1,500 characters
  cut at a whole word. `""` means there was nothing to read; the caller marks
  the link `skipped`, not `failed`.
- A failed scrape is still `502 { "success": false, "error" }`.
- Old clients keep working: `GET` is unchanged, `POST { url }` is unchanged, and
  for an X post `title` stays `Name (@handle) on X` and `description` stays the
  post's text.
- No engagement numbers (likes, reposts, replies, views, followers) are read or
  returned, from any source.
- A `GET` answer may sit in the caller's cache for a day (`Cache-Control`, as
  before); a `POST` is `no-store`. The Worker itself stores nothing.

For ordinary pages it fetches with browser-like headers and streams the page
through `HTMLRewriter` (no dependencies, no headless browser) for Open Graph /
Twitter-card metadata, the `<title>` and the best favicon. Verified working
against GitHub, Wikipedia, and Pinterest pins (which serve `og:image`
server-side).

By design it knows nothing about the memex database or auth provider — it is a
pure `url in → JSON out` service, so it survives any backend migration. Access
control is origin allowlisting plus SSRF guards (http/https only, private
hosts rejected).

## The X chain

An address is an X post when its host is `x.com`, `twitter.com`,
`mobile.twitter.com` or `mobile.x.com` (with or without `www.`) and its path is
`/<handle>/status/<id>`, `/i/web/status/<id>` or `/i/status/<id>`. The handle
(`^[A-Za-z0-9_]{1,15}$`) and id (`^\d{1,20}$`) are checked before any request
is built from them; anything else is read as an ordinary page.

X's own `og:image` for a post with no picture is the author's avatar, and its
`og:description` is the post's text. That is why cards used to show a face
where a picture should be. The chain reads the post properly instead:

| Order | Source | Asks | Gives |
| --- | --- | --- | --- |
| 0 | `extension` | nothing: `known.text` in the POST body, read off the page by the capture extension | the text |
| 1 | `fxtwitter` | `GET <FXTWITTER_BASE>/<handle or i>/status/<id>` ([FxEmbed's status API](https://docs.fxembed.com/api/)) | whole text (long posts too), author, avatar, up to 4 pictures, quoted post, thread flag, language, time |
| 2 | `syndication` | `GET https://cdn.syndication.twimg.com/tweet-result?id=<id>&token=<token>` (X's own embed data; the token is react-tweet's formula, `x/ref.ts`) | the same, but a long post comes back cut (`truncated`) |
| 3 | `oembed` | `GET https://publish.twitter.com/oembed?url=<post>&omit_script=1&dnt=true` (the official embed) | text of the embed's first paragraph (read with `HTMLRewriter`), author; no pictures; always `truncated` |
| 4 | `meta` | the post's page, for its meta tags (what the scraper always did) | text from `og:description`, author from `og:title`, a picture only if it is the post's own |

It stops at the first source that answers and says which in `source`. With
`known.text` the text is the extension's and the chain still runs once, best
effort, for the author, pictures and quoted post; the chain's text is used
instead only when it is longer and starts with the known text (the page was
showing a shortened post).

Rules every step keeps (`x/chain.ts`, `x/sources.ts`): one request, no retry;
3 s a step and 8 s for the whole chain; only that source's fixed host, with
redirects refused unless they stay on it (`publish.twitter.com` →
`publish.x.com` is the one that happens); no cookies or credentials; a
`memex-scraper` User-Agent on the JSON sources; any non-2xx, non-JSON, empty
or odd answer just means the next source is asked. Nothing throws.

**An avatar is never a picture.** Anything under
`pbs.twimg.com/profile_images/` (any size) goes to `author.avatar` (a
`_normal` one is upgraded to `_400x400`) and never to `image` or `media`, in
every source and for ordinary pages too.

### Vars (`wrangler.jsonc`)

| Var | Default | What |
| --- | --- | --- |
| `X_CHAIN` | `fxtwitter,syndication,oembed,meta` | The sources to ask, in order. Leave a name out to switch it off. `meta` alone is the old behaviour. `off` (or empty) asks nobody: a post then has only what the extension sent. |
| `FXTWITTER_BASE` | `https://api.fxtwitter.com` | The fxtwitter source's origin (https only), for a self-hosted FxEmbed or a different mirror. |

Changing either is a `wrangler deploy` (or a dashboard edit); no code changes.

### Where the official X API would go

It is not built and there is no secret. The chain is a list of `XSource`
objects behind one interface (`resolve(ctx) → XPost | null`, `x/sources.ts`).
To add it: write one more source there that reads a bearer token from a Worker
secret and asks `GET https://api.x.com/2/tweets/:id`, register it in `SOURCES`
as `xapi`, and put `xapi` first in `X_CHAIN`. Nothing else changes.

### Terms and privacy, plainly

- X's terms do not allow scraping or automated access without its consent.
  Only two of these sources are inside X's published terms: text the extension
  read from a page the owner had open, and the official oEmbed. `fxtwitter`
  (a third-party mirror), `syndication` (X's embed endpoint, used outside an
  embed) and `meta` (fetching the post's page) are not.
- What keeps the risk small: one request per saved post, made once; nothing is
  cached or stored by the Worker; no crawling, no timelines, no accounts, no
  login, no engagement data; and `X_CHAIN` switches any source, or all of
  them, off without a code change.
- Privacy: fxtwitter's operators can see which post ids this Worker asks
  about (not who saved them: the request carries no user, token or cookie, and
  comes from Cloudflare's addresses). The same is true of X for the other
  sources. To tell nobody but X's official embed, set `X_CHAIN` to `oembed`.

## Readable text for ordinary pages

The page's bytes are read once and teed (`page.ts`). One branch goes through
`HTMLRewriter` to the end (or 1.5 MB) for the metadata, exactly as before. The
other keeps the first 500 KB, which a small tag scanner (`readable.ts`) walks
for the text: paragraphs, headings (h1–h4), list items and quotes inside
`<article>`, else `<main>` / `[role=main]`, else the whole body; `nav`,
`header`, `footer`, `aside`, forms, tables, buttons, selects, svg, templates,
noscript, scripts, styles and anything `hidden` or `aria-hidden="true"` are
left out; whitespace is collapsed, entities decoded once, and paragraphs under
25 characters dropped (headings stay). It stops collecting at 20,000
characters; the excerpt is the first 1,500 at a whole word. With no readable
text the excerpt is the page's JSON-LD `description`, else its
`og:description` / `twitter:description` / `description` (`source: "meta"`),
else empty. No Readability, no headless browser, no scoring.

### What the text pass costs

The Worker has to fit the Free plan's 10 ms of CPU per request, so this was
measured (`scripts/measure-extract.mjs`, below) on 28 public pages of
different shapes, in workerd on a laptop (Apple silicon, 2026-12-13).

**The first two designs did not fit, and why.** The plan was a second set of
`HTMLRewriter` handlers. lol-html parses a megabyte in a few milliseconds, but
every element or piece of text handed to a JavaScript handler cost 10–20 µs
here, a paragraph with links in it is dozens of pieces, and a handler cannot be
told to stay out of a page's menus (a removed element's children still reach
their handlers).

| Design | CPU ms: median · p95 · worst | Pages that lost their text |
| --- | --- | --- |
| Before B1: metadata only | 1.8 · 7.0 · 7.3 | – |
| 1. `HTMLRewriter` handlers, 20,000-character cap | 0.8 to 158 on the first ten pages (120 for a 340 KB blog post; 2,378 uncapped for a long wiki article); stopped there | not counted |
| 2. `HTMLRewriter` handlers, 3,000 characters, at most 400 handler calls, 500 KB | 7.3 · 15 · 15 | 8 of 28 (wiki, GitHub READMEs, a docs page, a news site, a company blog, two product pages): the call budget ran out in the menus |
| **3. Shipped: tag scanner over the first 500 KB, 20,000 characters** | **2.3 · 7.8 · 8.5** | **1 of 28** |

So the scanner adds about 0.5 to 1.5 ms to what the scraper already cost; the
8.5 ms worst case is a page over 1.5 MB whose metadata read alone was 7 ms
before B1. What changed to fit: the text pass is no longer `HTMLRewriter`
handlers (the metadata still is, and so is the oEmbed reader), and it looks at
500 KB instead of 1.5 MB.

| Page | Shape | HTML | Scanned | Chars | From | Excerpt | CPU ms | Wall ms | CPU ms uncapped | Excerpt uncapped | CPU ms metadata only | Lost to the caps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| long-novel | long article (one 800 KB page) | 787 KB | 488 KB | 21386 | body | 1497 | 2.3 | 2.5 | 7.5 | 1497 | 1.8 | no |
| essay-table-layout | blog (old table layout, `<br>` not `<p>`) | 78 KB | 78 KB | 0 | – | 0 | 0.8 | 0.5 | 0.0 | 0 | 0.3 | no text at all |
| blog-plain | blog (plain HTML) | 56 KB | 56 KB | 20268 | main | 1495 | 0.5 | 0.6 | 0.0 | 1495 | 0.5 | no |
| blog-long | blog (long, modern) | 735 KB | 488 KB | 20340 | article | 1494 | 3.5 | 3.4 | 7.5 | 1494 | 2.8 | no |
| blog-company | blog (company) | 331 KB | 331 KB | 13306 | article | 1498 | 3.5 | 2.8 | 2.5 | 1498 | 1.5 | no |
| wiki-huge | wiki (very long) | 2045 KB | 488 KB | 20632 | main | 1495 | 7.8 | 8.0 | 13 | 1495 | 7.3 | no |
| docs-mdn | docs page | 184 KB | 184 KB | 7888 | main | 1496 | 2.3 | 1.9 | 0.0 | 1496 | 1.0 | no |
| docs-python | docs page (long) | 174 KB | 174 KB | 20383 | main | 1492 | 3.0 | 2.0 | 0.0 | 1492 | 1.0 | no |
| docs-react | docs page | 240 KB | 240 KB | 8003 | article | 1498 | 2.3 | 2.1 | 2.5 | 1498 | 1.3 | no |
| docs-rust-book | docs page | 55 KB | 55 KB | 20167 | main | 1499 | 1.0 | 0.8 | 0.0 | 1499 | 0.5 | no |
| spec-html-1.5mb | a page over 1.5 MB (cut at the byte limit) | 2930 KB | 488 KB | 21045 | body | 1499 | 7.5 | 7.2 | 15 | 1499 | 6.5 | no |
| spec-ecma-1.5mb | a page over 1.5 MB (cut at the byte limit) | 2930 KB | 488 KB | 21051 | body | 1494 | 8.5 | 8.4 | 18 | 1494 | 7.0 | no |
| news-front-bbc | news front page | 385 KB | 385 KB | 6671 | article | 1494 | 2.3 | 2.2 | 2.5 | 1494 | 2.0 | no |
| news-tech | news front page | 356 KB | 356 KB | 5964 | article | 1495 | 2.3 | 2.4 | 0.0 | 1495 | 1.5 | no |
| github-readme | GitHub README | 382 KB | 382 KB | 6207 | article | 1497 | 5.0 | 4.2 | 2.5 | 1497 | 3.8 | no |
| github-readme-2 | GitHub README | 317 KB | 317 KB | 2797 | article | 1497 | 3.8 | 3.7 | 2.5 | 1497 | 3.0 | no |
| forum-hn | forum thread (table layout) | 97 KB | 97 KB | 0 | – | 0 | 0.8 | 0.8 | 0.0 | 0 | 0.3 | no text at all |
| forum-discourse | forum thread | 167 KB | 167 KB | 0 | – | 0 | 2.0 | 2.1 | 2.5 | 0 | 2.3 | no text (description used) |
| product-ikea | product page | 1126 KB | 488 KB | 0 | – | 0 | 5.8 | 5.3 | 5.0 | 1498 | 4.8 | yes (empty) |
| product-apple | product / marketing page | 411 KB | 411 KB | 4220 | main | 1496 | 4.0 | 3.9 | 5.0 | 1496 | 3.5 | no |
| marketing-stripe | marketing page | 658 KB | 488 KB | 4196 | main | 1488 | 4.5 | 4.3 | 5.0 | 1488 | 3.3 | no |
| marketing-linear | marketing page | 758 KB | 488 KB | 2087 | main | 1494 | 6.8 | 7.1 | 7.5 | 1494 | 6.8 | no |
| marketing-cloudflare | marketing page | 1329 KB | 488 KB | 1053 | main | 1053 | 4.5 | 4.4 | 2.5 | 1498 | 3.8 | no (differs) |
| marketing-rust | marketing page | 18 KB | 18 KB | 2455 | main | 1490 | 0.8 | 0.6 | 0.0 | 1490 | 0.5 | no |
| shell-excalidraw | JS-only app shell | 7 KB | 7 KB | 0 | – | 0 | 0.5 | 0.5 | 5.0 | 0 | 0.8 | no text (description used) |
| shell-diagrams | JS-only app shell | 4 KB | 4 KB | 0 | – | 0 | 0.3 | 0.3 | 0.0 | 0 | 0.3 | no text (description used) |
| shell-x | JS-only app shell | 48 KB | 48 KB | 96 | body | 96 | 1.0 | 1.0 | 2.5 | 96 | 1.0 | no |
| video-youtube | JS-heavy page (video) | 1412 KB | 488 KB | 0 | – | 0 | 4.5 | 4.7 | 10 | 0 | 4.3 | no text (description used) |

“Scanned” is how much of the page the text pass looked at, “Chars” what it
collected, “From” where. “CPU ms uncapped” comes from only four reads a page
and is rough; “Excerpt” columns are characters.

Wall time for the parse alone (no network): median 2.4 · p95 8.0 · worst
8.4 ms. Downloading those pages from the same laptop took median 270 · p95 994
· worst 1,179 ms, which is where a real request's time goes.

**Does the cap lose pages?** Each page was also read “uncapped” (200,000
characters from the whole 1.5 MB). A page counts as lost when its capped
excerpt is empty, or under half the uncapped one.

- **Lost to the caps: 1 of 28.** A big product page whose text starts after
  the first 500 KB of markup. It still gets its description as the excerpt.
- **Changed but not lost: 1.** A marketing page: 1,053 characters instead of
  1,497, because the rest sat past 500 KB.
- **The 20,000-character cap lost nothing**: it was hit on 8 pages and every
  one of them had its full 1,500-character excerpt long before.
- **No readable text either way: 6 of 28**, so not the cap's doing. Three
  JS-only app shells and a video page (nothing in the HTML; they fall back to
  their description, or to nothing), a forum thread rendered by JavaScript
  (description used), and two pages laid out with tables and `<br>` instead of
  paragraphs (an old essay site and a table-based forum thread): tables are
  skipped by design, so they get nothing. Reading those is B2's job (a real
  text store and, if the numbers call for it, a browser).

**How CPU was measured, honestly.** The real page read runs inside a small
Worker under `wrangler dev` (workerd, the Workers runtime). Each page is
posted once and parsed 40 times from memory in 16 KB chunks; CPU is the
workerd processes' CPU time from `ps` (user + system, 10 ms resolution) across
those reads, minus a request that does no reads, divided by 40. That is the
whole process on a laptop core, not Cloudflare's per-request accounting on
their hardware, so treat it as a guide. The number that counts is `cpuTime`
from `wrangler tail` on the deployed Worker; check it after a deploy:

```bash
cd scraper && npx wrangler tail --format json | grep -o '"cpuTime":[0-9]*'
```

No plan change, no `limits.cpu_ms`, no Browser Rendering, no Queues, no cron.

### Running the measurement

```bash
cd scraper && npm ci
DIR=$(mktemp -d)                                    # outside the repo: third-party pages are never committed
node scripts/measure-extract.mjs fetch "$DIR"       # saves the corpus (public pages; some refuse and are skipped)
node scripts/measure-extract.mjs run "$DIR"         # the table above; --cap, --scan, --compare, --n to vary it
```

Local only; not part of CI.

## Develop

```bash
cd scraper
npm install
npm run dev            # http://localhost:8787
curl "http://localhost:8787/api/scrape?url=https://github.com/anthropics/claude-code"
```

## Deploy

```bash
cd scraper
npx wrangler login     # once
npm run deploy         # → https://memex-scraper.<account>.workers.dev
```

Before deploying, add your production origin(s) to `ALLOWED_ORIGINS` in
`wrangler.jsonc` (comma-separated). Then point the app at the worker in `.env`:

```
VITE_SCRAPER_URL=https://memex-scraper.<account>.workers.dev
```

A link is read once, just after it is saved, never when it is shown: the web
app asks from the browser behind the save, memex-api asks through its service
binding after it has answered a capture, and the answer is kept on the link
row (`excerpt`, `content_meta`, `content_status`; [`docs/link-content.md`](../docs/link-content.md)). Backfill existing links
with:

```bash
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SCRAPER_URL=... \
  node scripts/backfill-metadata.mjs --dry-run   # then without --dry-run
```

## Test

Unit tests live beside the code (`src/**/*.test.ts`) and run with the root
`npm test` (and so in CI). The network is mocked; no test calls X or any
mirror. `HTMLRewriter` only exists in Workers, so tests use the same parser
(lol-html, as the root dev dependency `html-rewriter-wasm`) behind a small
stand-in (`src/testing/htmlRewriter.ts`). `npx tsc --noEmit` here typechecks
the Worker and its tests.

## Known limits

- A link whose read fails stays as it is: nothing here retries (that is
  Milestone B2).
- Pages laid out with tables, or with no `<p>` at all, give no readable text
  (see the measurements above).

- Sites that require JavaScript to render meta tags, or that block datacenter
  IPs, will fail or return thin data. If a domain matters and fails (test
  Pinterest from the deployed worker, not just local dev), the escalation path
  is Cloudflare Browser Rendering or a metadata API (e.g. Microlink) behind
  this same endpoint — the app contract doesn't change.
- Hotlinked `image` URLs can break if the host forbids embedding. If that
  becomes common, add an image-proxy route to this worker backed by the
  Cloudflare cache.
