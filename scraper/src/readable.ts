/**
 * A page's readable text, from its HTML as a string.
 *
 * This is a small tag scanner, not HTMLRewriter. The first version used
 * HTMLRewriter handlers, and the measurements (README: “What the text pass
 * costs”) showed why that cannot fit a 10 ms CPU budget: lol-html parses a
 * megabyte in a few milliseconds, but each element or text piece handed to a
 * JavaScript handler costs 10–20 µs in workerd, a paragraph with links in it
 * is dozens of pieces, and nothing can stop handlers firing inside a page's
 * menus. Walking the string with `indexOf` has no such toll: the whole scan
 * of 500 KB is a millisecond or two.
 *
 * It is not an HTML parser and does not try to be: it knows tags, comments,
 * raw-text elements (script, style …) and quoted attributes, which is what
 * it takes to tell text from markup. What it returns is only ever shown as
 * plain text.
 *
 * Text is the paragraphs, headings (h1–h4), list items and quotes inside
 * <article>, else <main> / [role=main], else the whole body; nav, header,
 * footer, aside, forms, tables, buttons, selects, svg, templates, noscript
 * and anything hidden are skipped. Paragraphs under 25 characters are
 * dropped (headings are kept).
 */
import { decodeEntities } from './entities';
import { oneLine } from './text';

const MIN_PARAGRAPH = 25;
const MAX_BLOCK = 4_000;

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'li', 'blockquote']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4']);
/** Everything inside these is left out. */
const SKIPPED = new Set(['nav', 'header', 'footer', 'aside', 'form', 'table', 'button', 'select', 'svg', 'template', 'noscript', 'dialog', 'iframe', 'object', 'canvas', 'video', 'audio', 'map', 'head']);
const ENDS_PARAGRAPH = new Set(['nav', 'header', 'footer', 'aside', 'form', 'table', 'dialog', 'head']);
/** Their content is not markup: jump straight to the end tag. */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp']);
const RAW_TEXT_END: Record<string, RegExp> = Object.fromEntries([...RAW_TEXT].map((name) => [name, new RegExp(`</${name}`, 'gi')]));
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** A new one of these ends the paragraph before it, even with no end tag. */
const BREAKS = new Set(['div', 'section', 'article', 'main', 'ul', 'ol', 'dl', 'dt', 'dd', 'pre', 'hr', 'h5', 'h6', 'address', 'fieldset', 'details', 'summary', 'body', 'tr', 'td', 'th']);

const MAYBE_FLAGGED = /hidden|role/i;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** `hidden`, `aria-hidden="true"` and `role="main"`, read as attributes (a class named "hidden" is not one). */
const flags = (attributes: string): { hidden: boolean; main: boolean } => {
  const found = { hidden: false, main: false };
  if (!MAYBE_FLAGGED.test(attributes)) return found;
  ATTRIBUTE.lastIndex = 0;
  for (let match = ATTRIBUTE.exec(attributes); match; match = ATTRIBUTE.exec(attributes)) {
    const name = match[1].toLowerCase();
    const value = (match[2] ?? match[3] ?? match[4] ?? '').trim().toLowerCase();
    if (name === 'hidden') found.hidden = found.hidden || (value !== 'false' && value !== 'until-found');
    else if (name === 'aria-hidden') found.hidden = found.hidden || value === 'true';
    else if (name === 'role') found.main = found.main || value === 'main';
  }
  return found;
};

const NO_FLAGS = { hidden: false, main: false };

export interface ReadablePart {
  heading: boolean;
  text: string;
}

export interface Readable {
  /** Paragraphs separated by a blank line; '' when the page has none. */
  text: string;
  from: 'article' | 'main' | 'body' | null;
  /** True when collection stopped at the cap. */
  capTripped: boolean;
}

interface Bucket {
  parts: ReadablePart[];
  chars: number;
  paragraphs: number;
}

const isNameChar = (code: number): boolean =>
  (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) || code === 45 || code === 58;

/** The index just past the `>` that ends the tag starting at `from`, minding quoted attribute values. */
const tagEnd = (html: string, from: number): number => {
  const length = html.length;
  let at = from;
  while (at < length) {
    const code = html.charCodeAt(at);
    if (code === 62) return at + 1;
    if (code === 34 || code === 39) {
      const close = html.indexOf(code === 34 ? '"' : "'", at + 1);
      if (close === -1) return length;
      at = close + 1;
    } else at += 1;
  }
  return length;
};

/**
 * @param html the page (or its first few hundred KB)
 * @param textCap stop once the best part seen has this many characters
 * @param title the page's <title>: a first heading that repeats it is dropped
 */
export function extractReadable(html: string, textCap: number, title = ''): Readable {
  const length = html.length;
  const article: Bucket = { parts: [], chars: 0, paragraphs: 0 };
  const main: Bucket = { parts: [], chars: 0, paragraphs: 0 };
  const body: Bucket = { parts: [], chars: 0, paragraphs: 0 };

  let articleDepth = 0;
  let mainDepth = 0;
  let seenArticle = false;
  let seenMain = false;
  /** A [role=main] element, followed by its tag name and nesting. */
  let roleName = '';
  let roleDepth = 0;
  /** A skipped region, followed the same way. */
  let skipName = '';
  let skipDepth = 0;

  let open = false;
  let heading = false;
  let raw = '';
  let blockInArticle = false;
  let blockInMain = false;
  let done = false;

  const add = (bucket: Bucket, text: string) => {
    if (bucket.chars >= textCap) return;
    bucket.parts.push({ heading, text });
    bucket.chars += text.length;
    if (!heading) bucket.paragraphs += 1;
  };
  const flush = () => {
    if (!open) return;
    open = false;
    if (!raw) return;
    const text = oneLine(decodeEntities(raw));
    raw = '';
    if (!text || (!heading && text.length < MIN_PARAGRAPH)) return;
    add(body, text);
    if (blockInMain) add(main, text);
    if (blockInArticle) add(article, text);
    // Enough of the best part seen so far: the article if there is one, else main, else the body.
    if ((seenArticle ? article : seenMain ? main : body).chars >= textCap) done = true;
  };

  let at = 0;
  while (at < length && !done) {
    const lt = html.indexOf('<', at);
    if (skipName === '' && open && raw.length < MAX_BLOCK) raw += lt === -1 ? html.slice(at) : html.slice(at, lt);
    if (lt === -1) break;

    const next = html.charCodeAt(lt + 1);
    // <!-- comment -->, <!doctype>, <?xml?>
    if (next === 33) {
      if (html.startsWith('<!--', lt)) {
        const close = html.indexOf('-->', lt + 4);
        at = close === -1 ? length : close + 3;
      } else at = tagEnd(html, lt + 2);
      continue;
    }
    if (next === 63) {
      at = tagEnd(html, lt + 2);
      continue;
    }

    const closing = next === 47;
    let nameEnd = lt + (closing ? 2 : 1);
    const nameStart = nameEnd;
    while (nameEnd < length && isNameChar(html.charCodeAt(nameEnd))) nameEnd += 1;
    const first = html.charCodeAt(nameStart);
    if (nameEnd === nameStart || !((first >= 97 && first <= 122) || (first >= 65 && first <= 90))) {
      // A stray "<": text.
      if (skipName === '' && open && raw.length < MAX_BLOCK) raw += '<';
      at = lt + 1;
      continue;
    }
    const name = html.slice(nameStart, nameEnd).toLowerCase();
    const end = tagEnd(html, nameEnd);
    at = end;

    if (closing) {
      if (skipName !== '') {
        if (name === skipName) {
          skipDepth -= 1;
          if (skipDepth === 0) skipName = '';
        }
        continue;
      }
      if (name === roleName) {
        roleDepth -= 1;
        if (roleDepth === 0) {
          roleName = '';
          mainDepth = Math.max(0, mainDepth - 1);
        }
      }
      if (name === 'article') articleDepth = Math.max(0, articleDepth - 1);
      else if (name === 'main') mainDepth = Math.max(0, mainDepth - 1);
      if (BLOCKS.has(name) || BREAKS.has(name)) flush();
      continue;
    }

    if (RAW_TEXT.has(name)) {
      // Its content is not markup: jump to its end tag, in either case.
      const finder = RAW_TEXT_END[name];
      finder.lastIndex = end;
      const close = finder.exec(html)?.index ?? -1;
      at = close === -1 ? length : tagEnd(html, close + 2);
      continue;
    }
    if (skipName !== '') {
      if (name === skipName && html.charCodeAt(end - 2) !== 47) skipDepth += 1;
      continue;
    }

    const isVoid = VOID.has(name) || html.charCodeAt(end - 2) === 47;
    const flagged = end - nameEnd > 6 ? flags(html.slice(nameEnd, end - 1)) : NO_FLAGS;
    if (!isVoid && (SKIPPED.has(name) || flagged.hidden)) {
      // A menu or a table ends the paragraph before it; a button or an icon inside a paragraph does not.
      if (ENDS_PARAGRAPH.has(name)) flush();
      skipName = name;
      skipDepth = 1;
      continue;
    }
    if (isVoid) {
      if (name === 'br' && open) raw += ' ';
      else if (name === 'hr') flush();
      continue;
    }

    if (name === roleName) roleDepth += 1;
    if (name === 'article') {
      articleDepth += 1;
      seenArticle = true;
    } else if (name === 'main') {
      mainDepth += 1;
      seenMain = true;
    } else if (roleName === '' && flagged.main) {
      roleName = name;
      roleDepth = 1;
      mainDepth += 1;
      seenMain = true;
    }

    if (BLOCKS.has(name)) {
      flush();
      open = true;
      heading = HEADINGS.has(name);
      raw = '';
      blockInArticle = articleDepth > 0;
      blockInMain = mainDepth > 0;
    } else if (BREAKS.has(name)) flush();
  }
  flush();

  const from = article.paragraphs > 0 ? article : main.paragraphs > 0 ? main : body.paragraphs > 0 ? body : null;
  if (!from) return { text: '', from: null, capTripped: false };
  const parts = [...from.parts];
  while (parts.length && parts[parts.length - 1].heading) parts.pop();
  const tidyTitle = oneLine(decodeEntities(title)).toLowerCase();
  if (parts.length && parts[0].heading && tidyTitle && tidyTitle.startsWith(parts[0].text.toLowerCase())) parts.shift();
  return {
    text: parts.map((part) => part.text).join('\n\n'),
    from: from === article ? 'article' : from === main ? 'main' : 'body',
    capTripped: from.chars >= textCap,
  };
}
