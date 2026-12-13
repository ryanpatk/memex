/**
 * memex-scraper — stateless URL-metadata worker.
 *
 * GET  /api/scrape?url=<target>
 * POST /api/scrape  { "url": "<target>", "known"?: { "text"?, "author_name"?, "author_handle"? } }
 *   → { success, data: { title, description, image, logo, url, scrapedAt,
 *       excerpt, kind, source, author?, media?, quoted?, thread?, lang?,
 *       truncated?, created_at? } }
 *
 * The first six fields are the original contract. The rest say what the link
 * SAYS (Milestone B1, docs/link-content.md): an X post's text from the X
 * chain (x/chain.ts), or the start of an ordinary page's readable text
 * (page.ts).
 *
 * Deliberately knows nothing about the memex database or auth provider; access
 * is controlled by origin allowlisting (ALLOWED_ORIGINS var).
 */
import { handle } from './handler';
import type { Env } from './types';

export type { Env, ScrapedData } from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  },
};
