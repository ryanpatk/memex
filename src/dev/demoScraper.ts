/*
 * The page scraper in fixture mode (`VITE_MEMEX_FIXTURES=1`): made-up answers
 * after a made-up wait, so a saved link shows at once and its words arrive a
 * moment later, as they do against memex-scraper. Dev only, like the rest of
 * src/dev: production builds don't carry it.
 */
import { xPostRef, type ScrapedContent } from '@memex/core';

const WAIT_MS = 900;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const demoScrape = async (url: string): Promise<ScrapedContent> => {
  await wait(WAIT_MS);
  const post = xPostRef(url);
  const scrapedAt = new Date().toISOString();
  if (post) {
    const handle = post.handle ?? 'someone_made_up';
    const text = `A made-up post, number ${post.id.slice(-4)}. The scraper is a stand-in here, so these words are invented: three thin coats, never one thick one.`;
    return {
      title: `Made Up (@${handle}) on X`,
      description: text,
      image: '',
      logo: null,
      url,
      scrapedAt,
      excerpt: text,
      kind: 'x-post',
      source: 'fxtwitter',
      author: { name: 'Made Up', handle, avatar: `https://pbs.twimg.com/profile_images/1000000000000000009/${handle}_400x400.jpg` },
    };
  }
  let host = 'page';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // keeps the stand-in name
  }
  // A made-up picture, so a saved page shows its preview arrive without a network.
  const image = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#eceef1"/><rect x="70" y="60" width="660" height="380" fill="#0135e1"/></svg>')}`;
  return {
    title: `A page on ${host}`,
    description: '',
    image,
    logo: null,
    url,
    scrapedAt,
    excerpt: `The first readable lines of a made-up page on ${host}. The scraper is a stand-in here, so the words are invented; a real page says what it says, up to 1,500 characters.`,
    kind: 'page',
    source: 'page',
  };
};
