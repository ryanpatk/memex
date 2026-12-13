import { describe, expect, it, vi } from 'vitest';
import type { ScrapedContent } from '../linkContent';
import { createLinkEnricher } from './enrich';
import { createMemoryCaptureStore } from './memoryStore';
import type { CapturedLink } from './service';

const NOW = '2026-12-13T10:00:00.000Z';
const POST = 'https://x.com/lee_sample/status/1860000000000000001';
const AVATAR = 'https://pbs.twimg.com/profile_images/1000000000000000001/lee_normal.jpg';

const row = (over: Partial<CapturedLink> = {}): CapturedLink => ({
  id: '00000000-0000-4000-8000-000000000001',
  url: POST,
  title: null,
  description: null,
  favicon_url: null,
  preview_image_url: null,
  source: 'x',
  source_id: '1860000000000000001',
  lists: [],
  captured_by: 'extension',
  captured_client: null,
  url_key: null,
  created_at: '2026-12-13T09:59:59.000Z',
  content_status: 'pending',
  ...over,
});

const post: ScrapedContent = {
  title: 'Lee Sample (@lee_sample) on X',
  description: 'Limewash wants three thin coats.',
  image: '',
  logo: 'https://abs.twimg.com/favicons/twitter.3.ico',
  url: POST,
  excerpt: 'Limewash wants three thin coats.',
  kind: 'x-post',
  source: 'fxtwitter',
  author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR },
};

const setup = (link: CapturedLink, scraped: ScrapedContent | null | Error) => {
  const store = createMemoryCaptureStore({ links: [link] });
  const scrape = vi.fn(async () => {
    if (scraped instanceof Error) throw scraped;
    return scraped;
  });
  const log = vi.fn();
  const enrich = createLinkEnricher({ store, scrape, fetchedBy: 'api', now: () => NOW, log });
  return { store, scrape, log, enrich, job: { linkId: link.id, url: link.url, known: {} } };
};

describe('createLinkEnricher', () => {
  it('writes the text, where it came from and when, and fills what the link lacked', async () => {
    const { store, scrape, enrich, job } = setup(row(), post);
    expect(await enrich(job)).toBe('done');
    expect(scrape).toHaveBeenCalledTimes(1);
    expect(store.links[0]).toMatchObject({
      excerpt: 'Limewash wants three thin coats.',
      content_status: 'done',
      content_fetched_at: NOW,
      content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR }, fetched_by: 'api', attempts: 1 },
      title: 'Lee Sample (@lee_sample) on X',
      description: 'Limewash wants three thin coats.',
      favicon_url: 'https://abs.twimg.com/favicons/twitter.3.ico',
      preview_image_url: null,
    });
  });

  it('never replaces a title, description, icon or picture the link already has', async () => {
    const mine = row({ title: '[test] my title', description: 'my own note', favicon_url: 'https://example.com/mine.ico', preview_image_url: 'https://example.com/mine.jpg' });
    const { store, enrich, job } = setup(mine, { ...post, image: 'https://pbs.twimg.com/media/Invented.jpg' });
    await enrich(job);
    expect(store.links[0]).toMatchObject({
      title: '[test] my title',
      description: 'my own note',
      favicon_url: 'https://example.com/mine.ico',
      preview_image_url: 'https://example.com/mine.jpg',
      excerpt: 'Limewash wants three thin coats.',
      content_status: 'done',
    });
  });

  it('reads the link again before writing, so an edit made while the page was being read wins', async () => {
    const { store, scrape, enrich, job } = setup(row(), post);
    scrape.mockImplementationOnce(async () => {
      store.links[0].title = 'typed meanwhile';
      return post;
    });
    await enrich(job);
    expect(store.links[0].title).toBe('typed meanwhile');
  });

  it('never stores an avatar, or anything that is not an http(s) address, as the picture or icon', async () => {
    for (const image of [AVATAR, 'javascript:alert(1)', 'data:image/png;base64,AAAA']) {
      const { store, enrich, job } = setup(row(), { ...post, image, logo: 'javascript:alert(2)' });
      await enrich(job);
      expect(store.links[0].preview_image_url).toBeNull();
      expect(store.links[0].favicon_url).toBeNull();
    }
    const { store, enrich, job } = setup(row(), { ...post, image: 'https://pbs.twimg.com/media/Invented.jpg' });
    await enrich(job);
    expect(store.links[0].preview_image_url).toBe('https://pbs.twimg.com/media/Invented.jpg');
  });

  it('marks a read that got no answer as failed, counts the try, and throws nothing', async () => {
    for (const nothing of [null, new Error('scraper down')]) {
      const { store, log, enrich, job } = setup(row({ title: 'kept' }), nothing);
      expect(await enrich(job)).toBe('failed');
      expect(store.links[0]).toMatchObject({ content_status: 'failed', content_fetched_at: NOW, excerpt: null, title: 'kept', content_meta: { attempts: 1, fetched_by: 'api' } });
      expect(log).toHaveBeenCalledTimes(1);
    }
    // A second failure counts up
    const again = setup(row({ content_status: 'failed', content_meta: { attempts: 1 } }), null);
    await again.enrich(again.job);
    expect(again.store.links[0].content_meta).toMatchObject({ attempts: 2 });
  });

  it('a page with nothing to read is skipped, not failed', async () => {
    const { store, enrich, job } = setup(row({ url: 'https://app.example/shell' }), { title: 'App', url: 'https://app.example/shell', kind: 'page', source: 'page' });
    expect(await enrich({ ...job, url: 'https://app.example/shell' })).toBe('skipped');
    expect(store.links[0]).toMatchObject({ content_status: 'skipped', excerpt: null, title: 'App' });
  });

  it('keeps the text the client read when the fetch fails, and takes the scraper’s answer when it has one', async () => {
    const known = { text: 'Read on the page by the extension', author_handle: 'lee_sample' };
    const failed = setup(row({ excerpt: known.text, content_meta: { kind: 'x-post', source: 'extension', author: { handle: 'lee_sample' } } }), null);
    expect(await failed.enrich({ ...failed.job, known })).toBe('done');
    expect(failed.store.links[0]).toMatchObject({ excerpt: known.text, content_status: 'done', content_meta: { source: 'extension', attempts: 1 } });

    // An older row saved again with the extension's text, scraper down: the text still lands
    const old = setup(row({ content_status: null }), null);
    await old.enrich({ ...old.job, known });
    expect(old.store.links[0]).toMatchObject({ excerpt: known.text, content_status: 'done', content_meta: { kind: 'x-post', source: 'extension', author: { handle: 'lee_sample' } } });

    // The scraper was sent the known text and decided (it answers with source "extension" or a longer chain text)
    const answered = setup(row({ excerpt: known.text }), { ...post, excerpt: `${known.text} and the rest of a long post`, source: 'fxtwitter' });
    await answered.enrich({ ...answered.job, known });
    expect(answered.scrape).toHaveBeenCalledWith(POST, known);
    expect(answered.store.links[0]).toMatchObject({ excerpt: `${known.text} and the rest of a long post`, content_meta: { source: 'fxtwitter' } });
  });

  it('does nothing for a link deleted meanwhile, and swallows a store that fails', async () => {
    const gone = setup(row(), post);
    gone.store.links = [];
    expect(await gone.enrich(gone.job)).toBe('gone');

    const broken = setup(row(), post);
    broken.store.updateContent = async () => {
      throw new Error('db down: secret detail');
    };
    expect(await broken.enrich(broken.job)).toBe('error');
    expect(JSON.stringify(broken.log.mock.calls)).not.toContain('secret');
  });

  it('logs nothing that was fetched and no address', async () => {
    const { log, enrich, job } = setup(row({ url: 'https://example.com/a?token=sekrit' }), null);
    await enrich({ ...job, url: 'https://example.com/a?token=sekrit' });
    const said = JSON.stringify(log.mock.calls);
    expect(said).not.toContain('sekrit');
    expect(said).not.toContain('example.com');
  });

  it('drops engagement numbers a scraper might send', async () => {
    const { store, enrich, job } = setup(row(), { ...post, likes: 12, retweets: 3, author: { ...post.author, followers: 9 } } as unknown as ScrapedContent);
    await enrich(job);
    expect(JSON.stringify(store.links[0].content_meta)).not.toMatch(/likes|retweets|followers/);
  });
});
