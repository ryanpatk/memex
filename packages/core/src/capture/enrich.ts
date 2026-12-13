/*
 * The read behind a capture: after memex-api has answered, ask memex-scraper
 * what the saved thing says and write it on the link (docs/link-content.md).
 * Runtime-neutral: the scraper and the store come in as ports, so memex-api
 * (`ctx.waitUntil`) and tests run the same job.
 *
 * Rules: one scraper request per job; the content columns are written once;
 * title, description, icon and picture are filled only where the link has
 * none (read again just before writing, so an edit made meanwhile wins); an
 * avatar is never a picture; a failed read is `failed` with `attempts` + 1;
 * nothing here throws.
 */
import { contentFromScrape, fillFromScrape, type ScrapedContent } from '../linkContent';
import { httpUrl } from './input';
import { knownContentMeta, type CaptureStore, type EnrichJob, type KnownContent, type LinkContentUpdate } from './service';

/** memex-scraper's answer for a URL, or null when it didn't answer (slow, down, blocked). */
export type ContentScraper = (url: string, known: KnownContent) => Promise<ScrapedContent | null>;

export interface LinkEnricherOptions {
  store: Pick<CaptureStore, 'getLink' | 'updateContent'>;
  scrape: ContentScraper;
  /** Recorded in `content_meta.fetched_by` ("api", "agent"…). */
  fetchedBy?: string;
  now?: () => string;
  /** One short line per problem. Never given a URL, a token or fetched text. */
  log?: (message: string) => void;
}

export type EnrichOutcome = 'done' | 'failed' | 'skipped' | 'gone' | 'error';

export function createLinkEnricher(options: LinkEnricherOptions) {
  const now = options.now ?? (() => new Date().toISOString());

  return async function enrich(job: EnrichJob): Promise<EnrichOutcome> {
    try {
      let scraped: ScrapedContent | null = null;
      try {
        scraped = await options.scrape(job.url, job.known);
      } catch {
        scraped = null;
      }
      const current = await options.store.getLink(job.linkId);
      if (!current) return 'gone'; // deleted (Undo) while the page was being read

      // Text the client read itself survives a failed fetch.
      const previous = {
        excerpt: current.excerpt?.trim() ? current.excerpt : (job.known.text ?? null),
        content_meta: current.content_meta ?? knownContentMeta(job.url, job.known),
      };
      const patch = contentFromScrape(scraped, { now: now(), fetchedBy: options.fetchedBy, previous });
      const safe = scraped ? { ...scraped, image: httpUrl(scraped.image) ?? undefined, logo: httpUrl(scraped.logo) ?? undefined } : null;
      const update: LinkContentUpdate = {
        ...patch,
        ...fillFromScrape(
          {
            title: current.title ?? undefined,
            description: current.description ?? undefined,
            favicon_url: current.favicon_url ?? undefined,
            preview_image_url: current.preview_image_url ?? undefined,
          },
          safe,
        ),
      };
      await options.store.updateContent(job.linkId, update);
      if (patch.content_status === 'failed') options.log?.('link content: the page could not be read');
      return patch.content_status === 'pending' ? 'done' : patch.content_status;
    } catch (err) {
      options.log?.(`link content: not written (${err instanceof Error ? err.name : 'error'})`);
      return 'error';
    }
  };
}

export type LinkEnricher = ReturnType<typeof createLinkEnricher>;
