import type { KnownContent } from '../../packages/core/src/capture';
import type { ScrapedContent } from '../../packages/core/src/linkContent';

/** How to reach memex-scraper. */
export interface ScraperTarget {
  /**
   * Service binding (wrangler.jsonc → services → SCRAPER). Required in
   * production: Cloudflare refuses a Worker's fetch to another Worker's
   * workers.dev URL on the same account (error 1042), so the URL alone only
   * works outside Cloudflare (e.g. `wrangler dev` without the binding).
   */
  binding?: { fetch(input: string, init?: RequestInit): Promise<Response> };
  url?: string;
}

const SCRAPE_TIMEOUT_MS = 9000;

/**
 * What a saved link says, from memex-scraper: `POST /api/scrape` with the URL
 * and whatever the client already knew (`known`: a post's text and author the
 * extension read on the page). null when the scraper is unset, slow (9 s) or
 * didn't answer. Runs after the capture has answered (capture/enrich.ts), so
 * it never throws; its logs carry a status code only, never the URL (a URL
 * can hold a token) and never fetched text.
 */
export async function scrapeContent(
  target: ScraperTarget,
  url: string,
  known: KnownContent = {},
  fetcher: typeof fetch = fetch,
  timeoutMs = SCRAPE_TIMEOUT_MS,
): Promise<ScrapedContent | null> {
  const hasKnown = Object.keys(known).length > 0;
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(hasKnown ? { url, known } : { url }),
  };
  let res: Response;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    if (target.binding) {
      // The host is ignored by a service binding; only the path matters.
      res = await Promise.race([target.binding.fetch('https://memex-scraper/api/scrape', init), timeout]);
    } else if (target.url) {
      res = await Promise.race([fetcher(`${target.url.replace(/\/$/, '')}/api/scrape`, init), timeout]);
    } else {
      return null;
    }
  } catch (err) {
    console.warn('memex-api: scraper unreachable', err instanceof Error ? err.name : 'error');
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const body = (await res.json().catch(() => null)) as { success?: boolean; data?: ScrapedContent } | null;
  if (!res.ok || !body?.success || !body.data || typeof body.data !== 'object') {
    console.warn(`memex-api: scrape failed (${res.status})`);
    return null;
  }
  return body.data;
}
