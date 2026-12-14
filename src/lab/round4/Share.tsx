import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Copy, Plus } from 'lucide-react';
import { LAB_R2_SHARE_DECK } from '../data';
import { decks, type Card, type Deck } from './data';
import { AddButton, Brand, DeckLabel, Glyphs, Swap, Toast } from './parts';
import { Sheet } from './Sheet';
import { count, middleOf, tick, tint, toggle, useToast, type Origin } from './util';

const updated = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(2026, 11, 12));

/** The URLs are invented, so the lab shows the order the tabs would open in and opens nothing. */
export function OpenTabs({ items, main }: { items: { title: string; site?: string }[]; /** The one main action where it sits. */ main?: boolean }) {
  const [origin, setOrigin] = useState<Origin>();
  return (
    <>
      <button type="button" className={`r4-btn ${main ? 'is-primary' : 'is-soft'}`} disabled={!items.length} onClick={(e) => setOrigin(middleOf(e.currentTarget))}>
        <ArrowUpRight />
        Open {count(items.length, 'tab')}
      </button>
      {origin && (
        <Sheet title="Tab preview" caption="Tab preview" origin={origin} close={() => setOrigin(undefined)}>
          <p>These example sites stay closed in the design lab. They would open in this order.</p>
          <ol className="r4-order">
            {items.map((item, index) => (
              <li key={index}>
                <b>{index + 1}</b>
                <span>
                  {item.title}
                  <small>{item.site}</small>
                </span>
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </>
  );
}

/**
 * A shared deck, as someone without an account sees it. This is one of the two
 * places a link is a raw hyperlink: royal blue, underlined, purple once visited.
 */
export function Share({ deck, items, back }: { deck?: Deck; items?: Card[]; back?: () => void }) {
  const [added, setAdded] = useState<string[]>(['sh-3']);
  const [saved, setSaved] = useState(false);
  const [visited, setVisited] = useState<string[]>(['sh-2']);
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  const toaster = useToast();
  const { announce } = toaster;
  const heading = useRef<HTMLHeadingElement>(null);
  const replaced = useRef(Boolean(back));
  useEffect(() => {
    // Reached from the builder, this replaces the screen: start reading at its name
    if (replaced.current) heading.current?.focus({ preventScroll: true });
    return () => window.clearTimeout(timer.current);
  }, []);
  const links = items?.map((item) => ({ ...item, url: item.url!, site: item.site, note: undefined as string | undefined })) ?? LAB_R2_SHARE_DECK.links;
  const copyLinks = async () => {
    try {
      await navigator.clipboard.writeText(links.map((link) => link.url).join('\n'));
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
      announce(`${count(links.length, 'link')} copied`);
    } catch {
      announce('The browser blocked the copy', { retry: copyLinks });
    }
  };
  const keep = (id: string) => {
    const on = !added.includes(id);
    setAdded(toggle(added, id));
    if (on) tick();
    announce(on ? 'Link saved' : 'Link removed', on ? undefined : { undo: () => setAdded((now) => [id, ...now]) });
  };
  return (
    <main className="r4-share" style={tint(deck ?? decks[0])}>
      <header className="r4-row">
        {back ? (
          <button type="button" className="r4-btn" onClick={back}>
            <ArrowLeft />
            Back
          </button>
        ) : (
          <Brand />
        )}
        <span>Shared deck</span>
      </header>
      <section>
        <div className="r4-row r4-byline">
          <DeckLabel deck={deck ?? decks[0]}>{count(links.length, 'link')}</DeckLabel>
          <span translate="no">{LAB_R2_SHARE_DECK.curator}</span>
          <span>Updated {updated}</span>
        </div>
        <h1 ref={heading} tabIndex={-1}>
          {deck?.name ?? LAB_R2_SHARE_DECK.name}
        </h1>
        {!deck && <p>{LAB_R2_SHARE_DECK.summary}</p>}
        <div className="r4-row r4-share-actions">
          <button
            type="button"
            className="r4-btn is-primary"
            data-on={saved}
            onClick={() => {
              setSaved(!saved);
              if (!saved) tick();
              announce(saved ? 'Deck removed' : 'Deck saved to your decks', saved ? { undo: () => setSaved(true) } : undefined);
            }}
          >
            <Glyphs on={saved} off={<Plus />} done={<Check />} />
            <Swap on={saved} off="Save deck" done="Deck saved" />
          </button>
          <OpenTabs items={links} />
          <button type="button" className="r4-btn is-soft" onClick={copyLinks}>
            <Glyphs on={copied} off={<Copy />} done={<Check />} />
            Copy links
          </button>
        </div>
      </section>
      <ol>
        {links.map(({ id, title, url, favicon, site, note }, i) => (
          <li key={id}>
            <span>{i + 1}</span>
            {favicon ? <img width="18" height="18" src={favicon} alt="" draggable={false} /> : <span />}
            <div>
              <a
                href={url}
                className={visited.includes(id) ? 'visited' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  setVisited([...visited, id]);
                }}
              >
                {title}
              </a>
              {site && <small translate="no">{site}</small>}
              {note && id !== 'sh-2' && <p>{note}</p>}
            </div>
            <AddButton on={added.includes(id)} label={`Save ${title}`} onClick={() => keep(id)} />
          </li>
        ))}
      </ol>
      <Toast {...toaster} />
    </main>
  );
}
