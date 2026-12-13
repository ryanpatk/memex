/**
 * The scraper's answer. The first six fields are the original contract and
 * never change; the rest are additive (Milestone B1, docs/link-content.md) and
 * mirror `ScrapedContent` in `packages/core/src/linkContent.ts`: keep the
 * names identical. The scraper stays dependency-free, so the shape is
 * repeated here instead of imported.
 */
export interface Env {
  ALLOWED_ORIGINS: string;
  /**
   * The X sources to try, in order, comma-separated. Default
   * `fxtwitter,syndication,oembed,meta`. Leave a name out to switch that
   * source off; `off` (or an empty value) makes no request to X or to any
   * mirror at all.
   */
  X_CHAIN?: string;
  /** Where the fxtwitter source asks. Default `https://api.fxtwitter.com`. */
  FXTWITTER_BASE?: string;
}

export type ContentKind = 'x-post' | 'page';
export type ContentSource = 'extension' | 'fxtwitter' | 'syndication' | 'oembed' | 'meta' | 'page';

export interface ContentAuthor {
  name?: string;
  /** Without the `@`. */
  handle?: string;
  avatar?: string;
}
export interface ContentMedia {
  type: 'photo' | 'video';
  /** A picture: the photo itself, or a video's still frame. */
  url: string;
  thumb?: string;
}
export interface ContentQuoted {
  text: string;
  author_name?: string;
  author_handle?: string;
  url?: string;
}

export interface ScrapedData {
  title?: string;
  description?: string;
  image?: string;
  logo?: string;
  url: string;
  scrapedAt: string;
  /** The post's text, or the start of a page's readable text. '' when there is none. */
  excerpt?: string;
  kind?: ContentKind;
  source?: ContentSource;
  author?: ContentAuthor;
  media?: ContentMedia[];
  quoted?: ContentQuoted;
  thread?: boolean;
  lang?: string;
  truncated?: boolean;
  created_at?: string;
}

/** What the caller already has (the extension reads a post's text off the page). */
export interface Known {
  text?: string;
  author_name?: string;
  author_handle?: string;
}

export const POST_EXCERPT_MAX = 4000;
export const PAGE_EXCERPT_MAX = 1500;
export const QUOTED_TEXT_MAX = 300;
export const MEDIA_MAX = 4;
