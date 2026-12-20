import type { KeyboardEvent, ReactNode, Ref } from 'react';
import { ArrowDownUp, Check, ChevronDown, Layers, PanelRight, Plus, Search, X } from 'lucide-react';
import {
  MEDIA_KINDS,
  SAVED_LABELS,
  SAVED_RANGES,
  SORT_OPTIONS,
  SOURCE_KEYS,
  sameSort,
  sortLabel,
  sourceKeyLabel,
  typeLabel,
  type ItemType,
  type LibrarySort,
  type MediaKind,
  type QueryChip,
  type SearchQuery,
  type SourceKey,
} from '@memex/core';
import Menu, { type MenuEntry } from './Menu';
import PasteButton from './PasteButton';
import { orderFilterDecks } from '../../utils/deckBuilder';
import Breath from '../ui/Breath';
import type { LinkLoad } from '../../data/linkLoad';

/*
 * Everything's head (docs/library-views.md → The bar): the search field is
 * the hero, with the result count and the sort beside it, then one row of
 * chips. The chips that are on (anything typed as an operator, or picked
 * from a facet) come first, each with a ✕; the facets follow: type, site,
 * saved, In a deck, Loose. Everything here writes the URL; the page reads it
 * back (core query.ts), so the field, the chips and a shared link agree.
 */

const numberFormat = new Intl.NumberFormat();
const TYPES: readonly ItemType[] = ['link', 'note', 'task'];
const toggle = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((one) => one !== value) : [...list, value]);

export interface FacetDeck {
  id: string;
  name: string;
  color: string;
}

interface EverythingBarProps {
  fieldRef: Ref<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onSubmit: () => void;
  onPasteSave: (text: string) => void;
  /** Undefined until the cards are in. */
  count: number | undefined;
  /** “cards”, or “entries” in the Timeline. */
  noun: [one: string, many: string];
  sort: LibrarySort;
  onSort: (sort: LibrarySort) => void;
  /** Hide the sort (the Timeline is always by time). */
  fixedOrder?: boolean;
  chips: QueryChip[];
  onRemoveChip: (chip: QueryChip) => void;
  onClear: () => void;
  /** The query the chips stand for (what's in the URL, without the words being typed). */
  query: SearchQuery;
  onQuery: (next: SearchQuery) => void;
  sites: { site: string; count: number }[];
  decks: FacetDeck[];
  /** Density, ••• and the like. */
  tools: ReactNode;
  saveDeckRef: Ref<HTMLButtonElement>;
  onSaveAsDeck: () => void;
  canSaveDeck: boolean;
  /** Optional building-deck mode toggle. */
  builderOpen?: boolean;
  onToggleBuilder?: () => void;
  /** Briefly true right after a save lands: shows a springy check on +. */
  justSaved?: boolean;
  /** The cards' read while it shows (data/linkLoad.ts): a first load's progress, or a sync running behind the cards. */
  load?: LinkLoad | null;
}

/**
 * A first load's count so far, as “Loading 6,000 of 23,694…”. The number
 * so far keeps the total's width, so the words beside it hold still while
 * it climbs.
 */
const LoadingCount = ({ loaded, total, short }: { loaded: number; total: number; short?: boolean }) => {
  const of = numberFormat.format(total);
  return (
    <span className="mc-ev-loading">
      {short ? null : 'Loading '}
      <strong className="mc-ev-loaded" style={{ minWidth: `${of.length}ch` }}>
        {numberFormat.format(Math.min(loaded, total))}
      </strong>{' '}
      of {of}
      {short ? null : '…'}
    </span>
  );
};

/**
 * One royal-blue hairline along the head's lower edge while the cards are
 * read: it fills as a first load's pages come in; a sync behind the cards
 * (or a first page still on its way) is a short calm segment instead.
 */
const LoadLine = ({ load }: { load: LinkLoad }) => {
  const determinate = load.mode === 'full' && load.total !== null && load.total > 0;
  const fraction = determinate ? Math.min(1, load.loaded / (load.total as number)) : 0;
  return (
    <div
      className={`mc-ev-progress${determinate ? '' : ' is-indeterminate'}`}
      role="progressbar"
      aria-label={load.phase === 'loading' ? 'Loading your cards' : 'Bringing your cards up to date'}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? (load.total as number) : undefined}
      aria-valuenow={determinate ? Math.min(load.loaded, load.total as number) : undefined}
    >
      <span className="mc-ev-progress-fill" style={determinate ? { transform: `scaleX(${fraction})` } : undefined} />
    </div>
  );
};

const EverythingBar = (props: EverythingBarProps) => {
  const { query, onQuery, count, load } = props;
  // A first load counts up honestly instead of showing whatever arrived first
  const loadingCount = count === undefined && load?.phase === 'loading' && load.mode === 'full' && load.total !== null && load.loaded < load.total
    ? { loaded: load.loaded, total: load.total }
    : null;
  const typed = props.value.trim().length > 0;

  const typeEntry = (type: (typeof TYPES)[number]): MenuEntry => ({ id: type, label: typeLabel(type), checked: query.types.includes(type), onSelect: () => onQuery({ ...query, types: toggle(query.types, type) }) });
  const kindEntry = (kind: MediaKind): MenuEntry => ({ id: kind, label: typeLabel(kind), checked: query.kinds.includes(kind), onSelect: () => onQuery({ ...query, kinds: toggle(query.kinds, kind) }) });
  const typeEntries: MenuEntry[] = [
    { id: 'all', label: 'All types', checked: query.types.length === 0 && query.kinds.length === 0, onSelect: () => onQuery({ ...query, types: [], kinds: [] }) },
    { kind: 'separator', id: 'sep' },
    // Posts sit beside Links and Notes (a post is still a link: type:link counts it too)
    ...TYPES.flatMap((type): MenuEntry[] => [typeEntry(type), ...(type === 'link' ? [kindEntry('post')] : [])]),
    ...MEDIA_KINDS.filter((kind) => kind !== 'post').map(kindEntry),
  ];
  const siteEntries: MenuEntry[] = [
    { kind: 'header', id: 'from', label: 'Saved from' },
    ...SOURCE_KEYS.map((key: SourceKey): MenuEntry => ({ id: `source-${key}`, label: key === 'web' ? 'Other sites' : sourceKeyLabel(key), checked: query.sources.includes(key), onSelect: () => onQuery({ ...query, sources: toggle(query.sources, key) }) })),
    ...(props.sites.length ? [{ kind: 'header', id: 'sites', label: 'Most saved' } as MenuEntry] : []),
    ...props.sites.map(({ site, count: n }): MenuEntry => ({ id: `site-${site}`, label: site, shortcut: numberFormat.format(n), checked: query.sites.includes(site), onSelect: () => onQuery({ ...query, sites: toggle(query.sites, site) }) })),
  ];
  const savedEntries: MenuEntry[] = [
    { id: 'any', label: 'Any time', checked: query.saved === null, onSelect: () => onQuery({ ...query, saved: null }) },
    { kind: 'separator', id: 'sep' },
    ...SAVED_RANGES.map((range): MenuEntry => ({ id: range, label: SAVED_LABELS[range], checked: query.saved === range, onSelect: () => onQuery({ ...query, saved: query.saved === range ? null : range }) })),
  ];
  const orderedDecks = orderFilterDecks(props.decks, query.decks);
  const deckEntries: MenuEntry[] = [
    { id: 'any', label: 'In any deck', checked: query.in === 'deck', onSelect: () => onQuery({ ...query, in: query.in === 'deck' ? null : 'deck' }) },
    ...(orderedDecks.length ? [{ kind: 'separator', id: 'sep' } as MenuEntry] : []),
    ...orderedDecks.map((deck): MenuEntry => ({ id: deck.id, label: deck.name, color: deck.color, checked: query.decks.includes(deck.id), onSelect: () => onQuery({ ...query, in: query.in === 'deck' ? null : query.in, decks: toggle(query.decks, deck.id) }) })),
  ];

  const facet = (label: string, on: boolean, entries: MenuEntry[], options?: { searchable?: boolean; searchPlaceholder?: string }) => (
    <Menu
      label={label}
      align="start"
      entries={entries}
      searchable={options?.searchable}
      searchPlaceholder={options?.searchPlaceholder}
      trigger={(triggerProps) => (
        <button {...triggerProps} type="button" className={`mc-ev-facet${on ? ' is-on' : ''}`}>
          <span>{label}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      )}
    />
  );
  const typeOn = query.types.length + query.kinds.length;
  const typeName = typeOn === 0 ? 'All types' : typeOn === 1 ? typeLabel(query.types[0] ?? query.kinds[0]) : `${typeOn} types`;

  return (
    <div className="mc-ev-head">
      <Breath />
      {load && <LoadLine load={load} />}
      <div className="mc-ev-bar">
        <form
          className={`mc-field mc-ev-field${typed ? '' : ' is-empty'}`}
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmit();
          }}
        >
          <div className="mc-ev-input-box">
            <span className="mc-field-glyph" aria-hidden="true">
              <Search />
            </span>
            <label className="mc-sr-only" htmlFor="mc-ev-field">
              Search everything, or save something
            </label>
            <input
              id="mc-ev-field"
              ref={props.fieldRef}
              type="text"
              name="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Search or save a link, a thought…"
              value={props.value}
              onChange={(event) => props.onChange(event.target.value)}
              onKeyDown={props.onKeyDown}
              aria-describedby="mc-ev-field-hint"
            />
            <span id="mc-ev-field-hint" className="mc-sr-only">
              Typing filters your cards. Words like site:, type: and deck: narrow it. Enter saves what you typed as a new card.
            </span>
            {typed ? (
              <button
                type="button"
                className="mc-ev-clear-btn"
                aria-label="Clear search text"
                onClick={() => props.onChange('')}
              >
                <X aria-hidden="true" />
              </button>
            ) : (
              <kbd className="mc-kb" aria-hidden="true">
                /
              </kbd>
            )}
            {!props.value && <PasteButton onPaste={props.onPasteSave} label="Paste and save" />}
          </div>
          <button
            type="submit"
            className={`mc-plus${props.justSaved ? ' is-done' : ''}`}
            data-done={props.justSaved ? 'true' : undefined}
            aria-label="Save something"
          >
            <span className="mc-glyphs" aria-hidden="true">
              <Plus />
              <Check />
            </span>
          </button>
        </form>
        <div className="mc-ev-meta">
          <p className="mc-ev-count" aria-live="polite">
            {loadingCount ? (
              <>
                <span className="mc-sr-only">Loading your cards…</span>
                <span aria-hidden="true">
                  <LoadingCount {...loadingCount} />
                </span>
              </>
            ) : count === undefined ? (
              <span className="mc-sk mc-ev-count-sk" aria-hidden="true" />
            ) : (
              <>
                <strong>{numberFormat.format(count)}</strong> {count === 1 ? props.noun[0] : props.noun[1]}
              </>
            )}
          </p>
          {!props.fixedOrder && (
            <Menu
              label="Sort"
              align="end"
              entries={SORT_OPTIONS.map((option) => ({
                id: `${option.field}:${option.direction}`,
                label: sortLabel(option),
                checked: sameSort(option, props.sort),
                onSelect: () => props.onSort(option),
              }))}
              trigger={(triggerProps) => (
                <button {...triggerProps} type="button" className="mc-ev-facet mc-ev-sort" aria-label={`Sort: ${sortLabel(props.sort)}`}>
                  <ArrowDownUp aria-hidden="true" />
                  <span>{sortLabel(props.sort)}</span>
                </button>
              )}
            />
          )}
          <span className="mc-ev-tools">{props.tools}</span>
        </div>
      </div>
      <div className="mc-ev-chips" role="group" aria-label="Filters">
        {/* On a phone the count rides at the head of this row (the one beside the field is hidden there) */}
        <p className="mc-ev-count-inline" aria-hidden="true">
          {loadingCount ? (
            <LoadingCount {...loadingCount} short />
          ) : count === undefined ? (
            <span className="mc-sk mc-ev-count-sk" />
          ) : (
            <>
              <strong>{numberFormat.format(count)}</strong> {count === 1 ? props.noun[0] : props.noun[1]}
            </>
          )}
        </p>
        {props.chips.map((chip) => (
          <span key={chip.id} className="mc-ev-chip" data-chip={chip.id}>
            <span className="mc-ev-chip-label">{chip.label}</span>
            <button type="button" className="mc-ev-chip-x" aria-label={`Remove ${chip.label}`} onClick={() => props.onRemoveChip(chip)}>
              <X aria-hidden="true" />
            </button>
          </span>
        ))}
        {facet(typeName, typeOn > 0, typeEntries)}
        {facet('Site', query.sites.length + query.sources.length > 0, siteEntries)}
        {facet('Saved', query.saved !== null, savedEntries)}
        {!props.builderOpen &&
          facet('In a deck', query.in === 'deck' || query.decks.length > 0, deckEntries, {
            searchable: props.decks.length > 8,
            searchPlaceholder: 'Filter decks…',
          })}
        <button type="button" className={`mc-ev-facet${query.in === 'loose' ? ' is-on' : ''}`} aria-pressed={query.in === 'loose'} onClick={() => onQuery({ ...query, in: query.in === 'loose' ? null : 'loose', decks: query.in === 'loose' ? query.decks : [] })}>
          Loose
        </button>
        {(props.chips.length > 0 || typed) && (
          <button type="button" className="mc-ev-facet is-quiet" onClick={props.onClear}>
            Clear
          </button>
        )}
        <button ref={props.saveDeckRef} type="button" className="mc-ev-facet mc-ev-save" onClick={props.onSaveAsDeck} disabled={!props.canSaveDeck}>
          <Layers aria-hidden="true" />
          <span>Save as deck</span>
          <kbd className="mc-kb" aria-hidden="true">S</kbd>
        </button>
        {props.onToggleBuilder && (
          <button
            type="button"
            className={`mc-ev-facet mc-ev-build${props.builderOpen ? ' is-on' : ''}`}
            aria-pressed={Boolean(props.builderOpen)}
            onClick={props.onToggleBuilder}
          >
            <PanelRight aria-hidden="true" />
            <span>Build deck</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default EverythingBar;
