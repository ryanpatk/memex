/**
 * Is this address an X post? Only these hosts and these three path shapes
 * count, and the handle and id are checked here, before any request is made
 * with them.
 */
const X_HOSTS = new Set(['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com']);
export const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
export const POST_ID = /^\d{1,20}$/;

export interface XRef {
  /** null for `/i/web/status/<id>` and `/i/status/<id>`. */
  handle: string | null;
  id: string;
}

export function xPostRef(target: URL): XRef | null {
  const host = target.hostname.toLowerCase().replace(/^www\./, '');
  if (!X_HOSTS.has(host)) return null;
  if (target.username || target.password || (target.port && target.port !== '443' && target.port !== '80')) return null;
  const parts = target.pathname.split('/').filter(Boolean);
  let handle: string | null = null;
  let id: string | undefined;
  if (parts[0] === 'i' && parts[1] === 'web' && parts[2] === 'status') id = parts[3];
  else if (parts[0] === 'i' && parts[1] === 'status') id = parts[2];
  else if (parts.length >= 3 && (parts[1] === 'status' || parts[1] === 'statuses')) {
    handle = parts[0];
    id = parts[2];
  }
  if (!id || !POST_ID.test(id)) return null;
  if (handle !== null && (!HANDLE.test(handle) || handle.toLowerCase() === 'i')) return null;
  return { handle, id };
}

export const normalizeHandle = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const handle = raw.trim().replace(/^@/, '');
  return HANDLE.test(handle) ? handle : undefined;
};

/** The one address every source is asked about. */
export const canonicalPostUrl = (ref: XRef, handle?: string): string => `https://x.com/${handle ?? ref.handle ?? 'i'}/status/${ref.id}`;

/**
 * The token X's embed endpoint expects for a post id (as react-tweet works
 * it out: vercel/react-tweet, packages/react-tweet/src/api/fetch-tweet.ts).
 */
export const syndicationToken = (id: string): string => ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');
