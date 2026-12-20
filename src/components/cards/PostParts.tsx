import { Fragment, useState, type ReactNode } from 'react';
import { cardAuthor, cardAvatar, type ContentQuoted, type LinkWithTag } from '@memex/core';
import { dateTitle, shortDate } from '../../utils/postDates';

/*
 * The parts of a card that say what was saved (docs/link-content.md): who
 * wrote a post, its words, the post it quotes. Everything here is text that
 * came from the web: it is drawn as plain text, never as HTML.
 */

/** The first letter or digit of a name (not half an emoji, not a bracket). */
const initialOf = (name: string) => (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '?').toUpperCase();

/** A round avatar; the author's initial when there's no picture or it fails. Its size never changes. */
export const Avatar = ({ src, name, size = 20 }: { src: string | null; name: string; size?: number }) => {
  const [failed, setFailed] = useState(false);
  return (
    <span className="mc-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }} aria-hidden="true">
      {src && !failed ? (
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        initialOf(name)
      )}
    </span>
  );
};

/** The X mark, for rows too small for an author line. */
export const XMark = () => (
  <svg className="mc-xmark" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43Z" />
  </svg>
);

/**
 * One line: avatar, name, @handle, and when it was saved (the card's date, as
 * on every card; when the post was written is in the open card). It keeps its
 * height whatever is missing.
 */
export const AuthorLine = ({ link, size = 20 }: { link: LinkWithTag; size?: number }) => {
  const author = cardAuthor(link);
  const name = author?.name ?? '';
  const handle = author?.handle ? `@${author.handle}` : '';
  const date = shortDate(link.created_at);
  return (
    <p className="mc-post-by">
      <Avatar src={cardAvatar(link)} name={name || handle || 'X'} size={size} />
      {name && (
        <b translate="no" dir="auto">
          {name}
        </b>
      )}
      {handle && (
        <span className="mc-post-handle" translate="no">
          {handle}
        </span>
      )}
      {!name && !handle && <span className="mc-post-handle">A post on X</span>}
      {date && (
        <time dateTime={link.created_at} title={dateTitle('Saved', link.created_at)}>
          {date}
        </time>
      )}
    </p>
  );
};

/** The post this one quotes: a framed block, who and two lines. */
export const QuotedPost = ({ quoted }: { quoted: ContentQuoted }) => (
  <span className="mc-post-quote">
    <span className="mc-post-quote-by">
      Quoted{quoted.author_handle ? ' · ' : ''}
      {quoted.author_handle && <span translate="no">@{quoted.author_handle}</span>}
    </span>
    <span className="mc-post-quote-text" dir="auto">
      {quoted.text}
    </span>
  </span>
);

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/g;
/** Punctuation that ends a sentence, not an address. */
const TRAILING = /[.,;:!?)\]}»”’]+$/;

/**
 * Fetched text with its addresses tappable. The text stays plain (React
 * escapes it; no HTML is ever parsed) and a link only opens when pressed.
 */
export const Linkified = ({ text }: { text: string }) => {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    let href = match[0];
    const tail = TRAILING.exec(href)?.[0] ?? '';
    if (tail) href = href.slice(0, -tail.length);
    let safe = false;
    try {
      const protocol = new URL(href).protocol;
      safe = protocol === 'http:' || protocol === 'https:';
    } catch {
      safe = false;
    }
    if (!safe) continue;
    if (start > last) parts.push(<Fragment key={`t${last}`}>{text.slice(last, start)}</Fragment>);
    parts.push(
      <a key={`a${start}`} href={href} target="_blank" rel="noopener noreferrer nofollow" translate="no">
        {href.replace(/^https?:\/\//, '')}
      </a>,
    );
    last = start + href.length;
  }
  if (last < text.length) parts.push(<Fragment key={`t${last}`}>{text.slice(last)}</Fragment>);
  return <>{parts}</>;
};
