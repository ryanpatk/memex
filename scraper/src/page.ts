/**
 * One streaming read of a page: the metadata with HTMLRewriter (as the
 * scraper always did) and, beside it, the start of the page's readable text.
 *
 * The page's bytes are teed. One branch goes through HTMLRewriter to the end
 * (or 1.5 MB) for the meta tags, title and icons. The other keeps the first
 * `TEXT_SCAN_BYTES` as bytes and is then cancelled; those are decoded once
 * and walked by the tag scanner in readable.ts. Why a scanner and not a
 * second set of HTMLRewriter handlers: handler calls are what cost CPU in a
 * Worker, and a page's text is thousands of them (README: “What the text
 * pass costs”).
 */
import { decodeEntities } from './entities';
import { extractReadable } from './readable';
import { capAtWord, oneLine } from './text';
import { PAGE_EXCERPT_MAX } from './types';

export const MAX_HTML_BYTES = 1_500_000;
/** Stop collecting readable text at this many characters (the excerpt keeps the first 1,500). */
export const TEXT_CAP = 20_000;
/** The text pass looks at this much of the page and no further. */
export const TEXT_SCAN_BYTES = 500_000;
const MAX_JSON_LD = 60_000;

export interface PageIcon {
  href: string;
  rel: string;
  sizes: string;
}

export interface PageRead {
  meta: Map<string, string>;
  titleText: string;
  icons: PageIcon[];
  /** The readable text that was collected (up to the cap), paragraphs separated by a blank line. */
  text: string;
  /** Which part of the page it came from. */
  textFrom: 'article' | 'main' | 'body' | null;
  /** True when collection stopped at the character cap. */
  capTripped: boolean;
  /** How much of the page the text pass looked at. */
  textBytes: number;
  /** `description` from the page's JSON-LD, if it has one. */
  jsonLdDescription?: string;
  /** How much of the page the metadata read went through. */
  bytesRead: number;
}

const jsonLdDescription = (raw: string): string | undefined => {
  if (!raw.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const queue: unknown[] = [parsed];
  for (let seen = 0; queue.length && seen < 50; seen += 1) {
    const node = queue.shift();
    if (Array.isArray(node)) queue.push(...node.slice(0, 20));
    else if (node && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      if (typeof record.description === 'string' && record.description.trim()) return record.description;
      if (record['@graph']) queue.push(record['@graph']);
    }
  }
  return undefined;
};

export interface ReadOptions {
  /** Characters of readable text to collect. 0 reads metadata only. */
  textCap?: number;
  /** How far into the page the text pass looks. */
  textScanBytes?: number;
  maxBytes?: number;
}

interface MetaRead {
  meta: Map<string, string>;
  titleText: string;
  icons: PageIcon[];
  jsonLdDescription?: string;
  bytesRead: number;
}

/** Reads a transformed stream to its end or to `maxBytes`. */
async function drive(transformed: Response, maxBytes: number): Promise<number> {
  const reader = transformed.body?.getReader();
  let bytes = 0;
  if (!reader) return bytes;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return bytes;
    bytes += value?.byteLength ?? 0;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return bytes;
    }
  }
}

/** The metadata, exactly as the scraper has always read it (plus JSON-LD's description). */
async function readMeta(response: Response, maxBytes: number): Promise<MetaRead> {
  const meta = new Map<string, string>();
  const icons: PageIcon[] = [];
  let titleText = '';
  let inTitle = false;
  const jsonLd: string[] = [];
  let jsonLdChars = 0;

  const rewriter = new HTMLRewriter()
    .on('meta', {
      element(el) {
        const key = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
        const content = el.getAttribute('content');
        if (key && content && !meta.has(key)) meta.set(key, content);
      },
    })
    .on('title', {
      element(el) {
        if (titleText.trim()) return; // first <title> only (SVG can add more)
        inTitle = true;
        el.onEndTag(() => {
          inTitle = false;
        });
      },
      text(chunk) {
        if (inTitle) titleText += chunk.text;
      },
    })
    .on('link', {
      element(el) {
        const rel = (el.getAttribute('rel') || '').toLowerCase();
        const href = el.getAttribute('href');
        if (href && /(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) {
          icons.push({ href, rel, sizes: el.getAttribute('sizes') || '' });
        }
      },
    })
    .on('script[type="application/ld+json"]', {
      text(chunk) {
        if (jsonLdChars < MAX_JSON_LD && chunk.text) {
          jsonLd.push(chunk.text);
          jsonLdChars += chunk.text.length;
        }
        if (chunk.lastInTextNode) jsonLd.push('\u0000');
      },
    });

  // Drive the streaming parse, but stop reading past a sane byte cap.
  const bytes = await drive(rewriter.transform(response), maxBytes);

  let description: string | undefined;
  for (const piece of jsonLd.join('').split('\u0000')) {
    description = jsonLdDescription(piece);
    if (description) break;
  }
  return { meta, titleText, icons, bytesRead: bytes, jsonLdDescription: description ? oneLine(decodeEntities(description)) : undefined };
}

/** The first `maxBytes` of the page as text. The rest of this branch is not read. */
async function readStart(stream: ReadableStream<Uint8Array>, maxBytes: number, contentType: string): Promise<{ html: string; bytes: number }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const room = maxBytes - bytes;
    chunks.push(value.byteLength > room ? value.subarray(0, room) : value);
    bytes += Math.min(value.byteLength, room);
    if (bytes >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  const all = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset || 'utf-8');
  } catch {
    decoder = new TextDecoder();
  }
  return { html: decoder.decode(all), bytes };
}

export async function readPage(response: Response, options: ReadOptions = {}): Promise<PageRead> {
  const textCap = options.textCap ?? TEXT_CAP;
  const maxBytes = options.maxBytes ?? MAX_HTML_BYTES;
  const contentType = response.headers.get('Content-Type') ?? 'text/html; charset=utf-8';

  if (textCap <= 0 || !response.body) {
    return { ...(await readMeta(response, maxBytes)), text: '', textFrom: null, capTripped: false, textBytes: 0 };
  }

  // Two readers of the same bytes: the text one stops early, the metadata one goes on.
  const [forMeta, forText] = response.body.tee();
  const [metaRead, start] = await Promise.all([
    readMeta(new Response(forMeta, { headers: { 'Content-Type': contentType } }), maxBytes),
    readStart(forText, Math.min(maxBytes, options.textScanBytes ?? TEXT_SCAN_BYTES), contentType).catch(() => ({ html: '', bytes: 0 })),
  ]);
  const readable = extractReadable(start.html, textCap, metaRead.titleText);
  return { ...metaRead, text: readable.text, textFrom: readable.from, capTripped: readable.capTripped, textBytes: start.bytes };
}

/** The start of a page's readable text, cut at a whole word. */
export const pageExcerpt = (text: string): string => capAtWord(text, PAGE_EXCERPT_MAX);

export function pickIcon(icons: PageIcon[], baseUrl: string): string | undefined {
  // Prefer apple-touch-icon (usually largest/cleanest), then explicitly sized
  // icons, then anything.
  const scored = icons
    .map((icon) => {
      let score = 0;
      if (icon.rel.includes('apple-touch-icon')) score += 100;
      const size = parseInt(icon.sizes, 10);
      if (!Number.isNaN(size)) score += Math.min(size, 96);
      return { icon, score };
    })
    .sort((a, b) => b.score - a.score);

  return resolveUrl(scored[0]?.icon.href, baseUrl);
}

export function resolveUrl(candidate: string | undefined, base: string): string | undefined {
  if (!candidate) return undefined;
  try {
    const resolved = new URL(candidate.trim(), base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined;
    return resolved.href;
  } catch {
    return undefined;
  }
}

export const metaGetter = (meta: Map<string, string>) => (...keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = meta.get(key)?.trim();
    if (value) return value;
  }
  return undefined;
};
