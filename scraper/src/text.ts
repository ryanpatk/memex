/** One line: every run of whitespace becomes a space. */
export const oneLine = (raw: string): string => raw.replace(/\s+/g, ' ').trim();

/** A post's text: its line breaks kept (two at most in a row), everything else tidied. */
export const tidyPost = (raw: string): string =>
  raw
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** At most `max` characters, cut hard. */
export const cap = (text: string, max: number): string => (text.length <= max ? text : text.slice(0, max).trimEnd());

/** At most `max` characters, ending at a whole word with an ellipsis when cut. */
export const capAtWord = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.search(/\s\S*$/);
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** `pbs.twimg.com/profile_images/…` (any size) is somebody's avatar, never a post's picture. */
export const isAvatarUrl = (raw: string | undefined | null): boolean => {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.hostname.toLowerCase() === 'pbs.twimg.com' && /^\/(profile_images|default_profile_images)\//.test(url.pathname);
  } catch {
    return false;
  }
};

/** The 400 px form of an avatar that came as `_normal`, `_bigger` or `_mini`. */
export const upgradeAvatarUrl = (url: string): string => (isAvatarUrl(url) ? url.replace(/_(normal|bigger|mini)(\.[a-z0-9]+)?$/i, '_400x400$2') : url);

export const httpsUrl = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
};

export const str = (raw: unknown, max = 200): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const tidy = oneLine(raw);
  return tidy ? tidy.slice(0, max) : undefined;
};

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
