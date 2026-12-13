import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrapeContent } from './scraper';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));

afterEach(() => vi.restoreAllMocks());

type BindingFetch = (input: string, init?: RequestInit) => Promise<Response>;

describe('scrapeContent', () => {
  const known = { text: 'Read on the page', author_handle: 'lee_sample' };

  it('posts the address and what the client knew through the service binding', async () => {
    const binding = { fetch: vi.fn<BindingFetch>(async () => ok({ title: 'T', excerpt: 'What it says', kind: 'x-post', source: 'fxtwitter' })) };
    const fetcher = vi.fn();
    const data = await scrapeContent({ binding, url: 'https://memex-scraper.example.workers.dev' }, 'https://x.com/lee_sample/status/1', known, fetcher as unknown as typeof fetch);
    expect(data).toEqual({ title: 'T', excerpt: 'What it says', kind: 'x-post', source: 'fxtwitter' });
    expect(fetcher).not.toHaveBeenCalled();
    const [input, init] = binding.fetch.mock.calls[0];
    expect(input).toBe('https://memex-scraper/api/scrape');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://x.com/lee_sample/status/1', known });
  });

  it('sends no `known` when the client knew nothing, and falls back to the URL without a binding', async () => {
    const fetcher = vi.fn(async () => ok({ title: 'T' }));
    expect(await scrapeContent({ url: 'https://scraper.example/' }, 'https://example.com/a?b=1', {}, fetcher as unknown as typeof fetch)).toEqual({ title: 'T' });
    const [input, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(input).toBe('https://scraper.example/api/scrape');
    expect(JSON.parse(String(init.body))).toEqual({ url: 'https://example.com/a?b=1' });
  });

  it('answers null (never throws) for a failed scrape, a non-JSON body, a throwing binding and an unset scraper', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'blocked https://example.com/a?token=sekrit' }), { status: 502 }));
    expect(await scrapeContent({ url: 'https://scraper.example' }, 'https://example.com/a?token=sekrit', {}, failing as unknown as typeof fetch)).toBeNull();
    const html = vi.fn(async () => new Response('<html>error code: 1042</html>', { status: 404 }));
    expect(await scrapeContent({ url: 'https://scraper.example' }, 'https://example.com', {}, html as unknown as typeof fetch)).toBeNull();
    const binding = { fetch: vi.fn<BindingFetch>(async () => Promise.reject(new Error('binding down for https://example.com/a?token=sekrit'))) };
    expect(await scrapeContent({ binding }, 'https://example.com/a?token=sekrit')).toBeNull();
    expect(await scrapeContent({}, 'https://example.com')).toBeNull();
    // What it logged holds a status or an error name, never the address or the scraper's words
    const said = JSON.stringify(warn.mock.calls);
    expect(warn).toHaveBeenCalled();
    expect(said).not.toContain('sekrit');
    expect(said).not.toContain('example.com');
  });

  it('gives up on a scraper that takes too long', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const binding = { fetch: vi.fn<BindingFetch>(() => new Promise<Response>(() => {})) };
    expect(await scrapeContent({ binding }, 'https://example.com', {}, fetch, 20)).toBeNull();
  });
});

describe('wrangler.jsonc', () => {
  // The regression this guards: memex-api reached the scraper by its workers.dev
  // URL, which Cloudflare refuses Worker-to-Worker (1042), so every capture went
  // unscraped. Production must bind the scraper as a service.
  it('binds memex-scraper as the SCRAPER service', () => {
    const raw = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as {
      services?: { binding: string; service: string }[];
    };
    expect(config.services).toContainEqual({ binding: 'SCRAPER', service: 'memex-scraper' });
  });
});
