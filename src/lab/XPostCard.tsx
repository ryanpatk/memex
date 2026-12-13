import type { CSSProperties } from 'react';
import MemoryCard from '../components/cards/MemoryCard';
import type { LabPost } from './data';

/*
 * A text-led X post card, lab only. Milestone B1 is building the real one on
 * main; this is a stand-in made from the brief so each direction can be judged
 * on it: an author line, four to eight lines of the post's own text, an
 * optional photo from the post, and never the author's avatar as the picture.
 * It sits on the real MemoryCard (Cozy, Compact) and the real List row
 * classes (Dense), so it wears whatever the kit wears.
 */

const XGlyph = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor">
    <path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.3L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.3 4.7H5.5l11.2 14.5Z" />
  </svg>
);

const Author = ({ post }: { post: LabPost }) => (
  <p className="lab-xpost-author">
    <span className="lab-xpost-x">
      <XGlyph />
    </span>
    <strong>{post.name}</strong>
    <span translate="no">{post.handle}</span>
    <time>{post.when}</time>
  </p>
);

export const XPostCard = ({ post }: { post: LabPost }) => (
  <div className={`lab-xpost${post.photo ? ' has-photo' : ''}`}>
    <MemoryCard
      kind="link"
      title={post.text}
      label={post.deck}
      meta="x"
      ariaLabel={`Post by ${post.name}`}
      onActivate={() => {}}
      top={<Author post={post} />}
      below={post.photo ? <img className="lab-xpost-photo" src={post.photo} alt="" width={320} height={200} /> : undefined}
    />
  </div>
);

/** Dense: one List row. The handle and date are the metadata; the post's first line is the title. */
export const XPostRow = ({ post }: { post: LabPost }) => (
  <div className="memex-row lab-xpost-row" role="button" tabIndex={0}>
    <span className="memex-row-leading">
      <XGlyph />
    </span>
    <span className="memex-row-text">
      <span className="memex-row-title">{post.text.split('\n')[0]}</span>
      <span className="memex-row-meta" translate="no">
        {post.handle} · {post.when}
      </span>
    </span>
    <span className={`memex-row-dot${post.deck.color ? '' : ' is-none'}`} style={post.deck.color ? ({ background: post.deck.color } as CSSProperties) : undefined} aria-hidden="true" />
  </div>
);
