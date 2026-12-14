import { hostOf, sourceOf, type LinkWithTag } from '@memex/core';

export type SiteBrand =
  | 'x'
  | 'pinterest'
  | 'youtube'
  | 'instagram'
  | 'reddit'
  | 'github'
  | 'tiktok'
  | 'bluesky';

export const SITE_BRAND_LABELS: Record<SiteBrand, string> = {
  x: 'X',
  pinterest: 'Pinterest',
  youtube: 'YouTube',
  instagram: 'Instagram',
  reddit: 'Reddit',
  github: 'GitHub',
  tiktok: 'TikTok',
  bluesky: 'Bluesky',
};

/**
 * Resolves a link's URL / capture source to one of the locally bundled site
 * brand marks. Returns null for unknown sites so they keep the plain host
 * footer with zero network requests.
 */
export function siteBrandOf(link: Pick<LinkWithTag, 'url'> & { source?: string | null }): SiteBrand | null {
  const source = sourceOf({ url: link.url, source: link.source ?? null });
  if (source.key === 'x') return 'x';
  if (source.key === 'pinterest') return 'pinterest';
  if (source.key === 'youtube') return 'youtube';

  const host = hostOf(link.url).toLowerCase();
  if (!host) return null;
  if (/(^|\.)(x|twitter|fxtwitter|vxtwitter)\.com$/.test(host)) return 'x';
  if (/(^|\.)instagram\.com$|^instagr\.am$/.test(host)) return 'instagram';
  if (/(^|\.)reddit\.com$|^redd\.it$/.test(host)) return 'reddit';
  if (/(^|\.)github\.com$/.test(host)) return 'github';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)bsky\.(app|social)$/.test(host)) return 'bluesky';
  return null;
}
