import { decodeHtmlEntities } from './entities';
import type { LinkWithTag, Tag } from './types';

const withProtocol = (url: string) => (url.includes('://') ? url : `https://${url}`);

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const hostnameOf = (url: string, removeWww: boolean): string => {
  try {
    let hostname = new URL(withProtocol(url)).hostname;
    if (removeWww) {
      hostname = hostname.replace(/^www\./, '');
    }
    return hostname;
  } catch {
    let cleaned = url.replace(/^https?:\/\//, '').split('/')[0];
    if (removeWww) {
      cleaned = cleaned.replace(/^www\./, '');
    }
    return cleaned || 'Unknown';
  }
};

/* Remembered per URL (bounded): sites, search and cards ask for every link's host on every pass. */
const HOST_MEMO_LIMIT = 50_000;
const hostMemos = [new Map<string, string>(), new Map<string, string>()] as const;

export const getHostname = (url: string, removeWww = true): string => {
  if (!url || typeof url !== 'string') {
    return 'Unknown';
  }
  const memo = hostMemos[removeWww ? 1 : 0];
  let host = memo.get(url);
  if (host === undefined) {
    host = hostnameOf(url, removeWww);
    if (memo.size >= HOST_MEMO_LIMIT) memo.delete(memo.keys().next().value as string);
    memo.set(url, host);
  }
  return host;
};

/**
 * Full readable location: host + decoded path + query, no protocol or
 * trailing slash — e.g. "github.com/anthropics/claude-code".
 */
export const getUrlLabel = (url: string): string => {
  try {
    const parsed = new URL(withProtocol(url));
    const host = parsed.hostname.replace(/^www\./, '');
    const path = safeDecode(parsed.pathname).replace(/\/+$/, '');
    return `${host}${path}${parsed.search}`;
  } catch {
    return url.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '') || 'Unknown';
  }
};

/**
 * Title derived from the URL itself. Prefers the decoded path (the part that
 * distinguishes two links on the same site — "anthropics/claude-code"), and
 * falls back to the hostname for root URLs.
 */
export const getUrlTitle = (url: string): string => {
  try {
    const parsed = new URL(withProtocol(url));
    const path = safeDecode(parsed.pathname).replace(/^\/+|\/+$/g, '');
    if (path) {
      return `${path}${parsed.search}`;
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return getUrlLabel(url);
  }
};

/**
 * A stored title is uninformative when it's just the bare hostname or the URL
 * itself (older captures saved the domain as the title).
 */
const isBareUrlTitle = (title: string, url: string): boolean => {
  const normalized = title.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!normalized) return true;
  const host = getHostname(url, false).toLowerCase();
  const hostNoWww = host.replace(/^www\./, '');
  const urlNormalized = url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return normalized === host || normalized === hostNoWww || normalized === urlNormalized;
};

/**
 * Best display title for a link: freshly scraped title, then the stored title
 * (unless it's just the bare domain), then a path-aware title from the URL.
 */
const storedLinkTitle = (link: { url: string; title?: string | null }): string => {
  const stored = link.title?.trim();
  if (stored && !isBareUrlTitle(stored, link.url)) {
    return decodeHtmlEntities(stored);
  }
  return getUrlTitle(link.url);
};

/* Grids, sorts and searches ask for every card's title; a row's answer is
   kept against the row object, checked against its title and URL. */
const titleMemo = new WeakMap<object, { url: string; title: string | null | undefined; value: string }>();

export const getLinkTitle = (
  link: { url: string; title?: string | null },
  scrapedTitle?: string
): string => {
  if (scrapedTitle?.trim()) {
    return decodeHtmlEntities(scrapedTitle);
  }
  const memo = titleMemo.get(link);
  if (memo && memo.url === link.url && memo.title === link.title) return memo.value;
  const value = storedLinkTitle(link);
  titleMemo.set(link, { url: link.url, title: link.title, value });
  return value;
};

/** A link's tags: the resolved list when present, else its join rows plus the legacy single tag. */
export function getTagsForLink(link: LinkWithTag): Tag[] {
  if (link.tags && link.tags.length > 0) {
    return link.tags;
  }

  const tagMap = new Map<string, Tag>();
  if (link.tag) {
    tagMap.set(link.tag.id, link.tag);
  }
  if (link.link_tags) {
    link.link_tags.forEach((linkTag) => {
      if (linkTag.tag) {
        tagMap.set(linkTag.tag.id, linkTag.tag);
      }
    });
  }
  return Array.from(tagMap.values());
}

export function getTagIdsForLink(link: LinkWithTag): string[] {
  return getTagsForLink(link).map((t) => t.id);
}
