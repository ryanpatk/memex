import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { useDeckLabels } from '../hooks/useDeckLabels';
import { useAllSelfMessages } from '../hooks/useSelfMessages';
import SaveState from '../components/cards/SaveState';
import { JotMemoryCard, LinkMemoryCard, NoteMemoryCard, TaskMemoryCard } from '../components/cards/cards';
import CaptureSheet, { type CaptureSheetHandle } from '../components/cards/CaptureSheet';
import { saveLink } from '../data/linkSaves';
import { addToDeck, createDeck, createJot, createView, deleteJot, deleteLink, deleteNote, deleteTask, deleteView, hideInDeck, removeFromDeck, unhideInDeck, updateLink, updateNote, updateTask, updateView } from '../data/writes';
import { openAll } from '../utils/openAll';
import SaveAsDeck from '../components/decks/SaveAsDeck';
import DeckPicker from '../components/decks/DeckPicker';
import DeckBuilderPanel from '../components/decks/DeckBuilderPanel';
import ToReadView, { ToReadSkeleton } from '../components/toread/ToReadView';
import { useEinkSettle } from '../utils/eink';
import { pageTitle } from '../constants/brand';
import { consumeBackgroundTabTip, readBuilderPreference, resolveBuilderDeck, writeBuilderDeckId, writeBuilderOpen } from '../utils/deckBuilder';
import EverythingBar from '../components/cards/EverythingBar';
import TimelineView from '../components/cards/TimelineView';
import DensityButton from '../components/decks/DensityButton';
import OpenCardSheet, { type RescrapeResult } from '../components/cards/OpenCardSheet';
import ViewPanel, { type ViewPanelTab } from '../components/cards/ViewPanel';
import CardsSelectionBar from '../components/cards/SelectionBar';
import { EmptySlot } from '../components/cards/Controls';
import CardsSkeleton from '../components/cards/CardsSkeleton';
import { interleaveNewestFirst } from '../utils/cardsGrid';
import {
  compactCardHeight,
  compactPostHeight,
  withoutBlankLines,
  postCardHeight,
  jotCardHeight,
  linkCardHeight,
  noteCardHeight,
  pictureCardHeight,
  taskCardHeight,
} from '../utils/memoryCardEstimates';
import LibraryTable, { type TableSpace } from '../components/library/LibraryTable';
import MasonryLayout, { type MasonryItem } from '../components/stream/MasonryLayout';
import type { MasonryResult } from '../utils/masonry';
import { useScrollRail, type RailOrder } from '../components/cards/scrollRailFeed';
import { monotoneTops, railDating } from '../components/cards/scrollRailRules';
import StreamRow from '../components/stream/StreamRow';
import RowDate from '../components/stream/RowDate';
import { XMark } from '../components/cards/PostParts';
import NoteEditor from '../components/NoteEditor';
import { FeedbackToast } from '../components/ui';
import {
  isOnToRead,
  toReadItems,
  toReadSnapshot,
  LinkWithTag,
  NoteWithTags,
  type Profile,
  SelfMessage,
  TaskWithTags,
  getHostname,
  getLinkTitle,
  markdownExcerpt,
  noteDisplayTitle,
  dueDateIso,
  groupByTime,
  relativeTime,
  StreamItem,
  buildStreamItems,
  BUILT_IN_VIEWS,
  SORT_OPTIONS,
  UNFILED,
  countMatching,
  findActiveView,
  formatLibraryFilters,
  formatSort,
  groupDateFor,
  isHideableWhenEmpty,
  nextSort,
  nextViewPosition,
  parseSort,
  sameSort,
  sanitizeFilters,
  savedViewsToTabs,
  serializeViewDefinition,
  sortItems,
  sortLabel,
  spaceIdsByItem,
  suggestViewName,
  tableColumns,
  uniqueViewName,
  viewDiffers,
  type LibraryFilters,
  type LibraryLayout,
  type LibrarySort,
  type LibraryView,
  type SortField,
  isPendingItem,
  isUrlLike,
  itemKey,
  parseComposer,
  findSavedLink,
  cardsCount,
  isDoneTask,
  gridMinColumn,
  cardAuthor,
  cardPicture,
  cardText,
  decodeHtmlEntities,
  isXPost,
  linkCardTitle,
  linkContentMeta,
  compileJotQuery,
  compileQuery,
  decksByRecent,
  deckSpaceId,
  formatQueryParams,
  formatQueryWords,
  hasOpenQuote,
  hasOperators,
  isEmptyQuery,
  mergeQueries,
  parseQueryParams,
  parseQueryText,
  queryChips,
  removeChip,
  suggestDeckName,
  topSites,
  withoutWords,
  type QueryChip,
  type QueryParams,
  type SearchQuery,
} from '@memex/core';
import {
  deckPath,
  LIBRARY_PATH,
  timelineJotPath,
  DECK_PARAM,
  IN_PARAM,
  QUERY_PARAM,
  SAVED_PARAM,
  SITE_PARAM,
  FROM_PARAM,
  LINK_PARAM,
  NOTE_PARAM,
  SHOW_PARAM,
  SHOW_TAGS_UI,
  SORT_PARAM,
  parseShow,
  toggleShow,
  SOURCE_PARAM,
  SPACE_PARAM,
  VIEW_PARAM,
  TAGS_PARAM,
  TYPE_PARAM,
  UNTAGGED_PARAM,
} from '../constants/modules';
import { useFeedbackToast } from '../hooks/useFeedbackToast';
import { useDeckData } from '../hooks/useDecks';
import { useDeckColor } from '../hooks/useDeckColor';
import { useItemCounts } from '../hooks/useItemCounts';
import { useAllLinks } from '../hooks/useLinks';
import { useToRead } from '../hooks/useToRead';
import { addToRead, restoreToRead } from '../data/toRead';
import { useAllNotes } from '../hooks/useNotes';
import { useProfileLinkMembership } from '../hooks/useProfileLinks';
import { usePins } from '../hooks/usePins';
import { useProfileNoteMembership } from '../hooks/useProfileNotes';
import { useProfileTaskMembership } from '../hooks/useProfileTasks';
import { useProfiles } from '../hooks/useProfiles';
import { useTags } from '../hooks/useTags';
import { useAllTasks } from '../hooks/useTasks';
import { useSavedViews } from '../hooks/useSavedViews';
import { urlScraperApi } from '../hooks/useUrlScraper';
import { useAppStore } from '../store';
import { handleBackgroundLinkClick, openUrlInBackgroundTab } from '../utils/openUrlInBackgroundTab';
import { cue } from '../utils/sound';
import { isPhone } from '../utils/phone';
import { setDeviceDensity, useDeviceDensity, useWorkMode } from '../utils/density';
import { useArriving } from '../hooks/useArriving';
import { useShownLinkLoad } from '../data/linkLoad';
import { loadStateOf } from '../utils/loadState';
import { useSpaceColors } from '../hooks/useSpaceColors';
import { useShownCount } from '../hooks/useShownCount';
import { useStableCallback } from '../hooks/useStableCallback';
import { useStableList } from '../hooks/useStableKeyedList';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { usePhone } from '../hooks/usePhone';
import { getImageRatio, getShownRatio, layoutRatio, prefetchImageRatios, subscribeImageRatios } from '../utils/imageRatios';
import {
  AlertTriangle,
  MoreHorizontal,
  Search,
  Check,
  ExternalLink,
  Link as LinkIcon,
  Plus,
  StickyNote,
  X,
} from 'lucide-react';

const VIEW_STORAGE_KEY = 'memex.stream-view';
const UNDO_WINDOW_MS = 6000;

type StreamView = LibraryLayout;

const isStreamView = (value: string | null): value is StreamView =>
  value === 'grid' || value === 'list' || value === 'table' || value === 'timeline';

/** A device with no layout chosen yet: the Timeline on a phone, the grid on anything wider. */
const defaultView = (): StreamView => (isPhone() ? 'timeline' : 'grid');

const readStoredView = (): StreamView => {
  try {
    const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return isStreamView(stored) ? stored : defaultView();
  } catch {
    return defaultView();
  }
};

const storeView = (next: StreamView) => {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, next);
  } catch {
    /* storage unavailable — URL still carries it */
  }
};

const numberFormat = new Intl.NumberFormat();
const NO_SPACES: Profile[] = [];
/** A card that didn't save carries a row of buttons: part of what its height depends on. */
const unsavedToken = (state: string | undefined) => (state && state !== 'saving' ? state : '');

/** When an item was first saved (the Saved sort), for weaving jots into the grid. */
const itemCreatedAt = (item: StreamItem) =>
  item.type === 'link' ? item.link.created_at : item.type === 'note' ? item.note.created_at : item.task.created_at;

/** A note's grid excerpt length, worked out once per note version (estimates run on every layout). */
const excerptLengths = new WeakMap<NoteWithTags, number>();
const noteExcerptLength = (note: NoteWithTags) => {
  let length = excerptLengths.get(note);
  if (length === undefined) {
    length = markdownExcerpt(note.body, 420).length;
    excerptLengths.set(note, length);
  }
  return length;
};

/*
 * A card's estimated height and size token, kept against its row object (a
 * change to a row makes a new object), so laying out 20,000 cards again (a
 * picture's size learned, a filter toggled, one card saved) works out only
 * the cards whose inputs changed. Each entry is checked against what else
 * the answer depends on: the width and density, the picture shown and its
 * ratio, the deck label.
 */
interface EstimateMemo {
  width: number;
  mode: number;
  url: string | null;
  ratio: number;
  value: number;
}
const estimateMemo = new WeakMap<object, EstimateMemo>();
interface TokenMemo {
  prefix: string;
  label: unknown;
  url: string | null;
  ratio: number | undefined;
  value: string;
}
const tokenMemo = new WeakMap<object, TokenMemo>();

/** The URL params a Library filter set writes (the app's names for core's FilterParams). */
const FILTER_PARAM_NAMES = {
  type: TYPE_PARAM,
  source: SOURCE_PARAM,
  space: SPACE_PARAM,
  tags: TAGS_PARAM,
  untagged: UNTAGGED_PARAM,
} as const;

/** The URL params a search writes (core QueryParams → the app's names). */
const QUERY_PARAM_NAMES: Record<keyof QueryParams, string> = {
  q: QUERY_PARAM,
  type: TYPE_PARAM,
  source: SOURCE_PARAM,
  space: SPACE_PARAM,
  tags: TAGS_PARAM,
  untagged: UNTAGGED_PARAM,
  site: SITE_PARAM,
  from: FROM_PARAM,
  saved: SAVED_PARAM,
  deck: DECK_PARAM,
  in: IN_PARAM,
};
const QUERY_KEYS = Object.keys(QUERY_PARAM_NAMES) as (keyof QueryParams)[];

/** An operator written out in full (`site:example.com`): what stacks as a chip the moment you press space. */
const EXPLICIT_OPERATOR = /(^|\s)-?(site|type|deck|saved|in|is|source|from|space):\S/i;
const LAST_TOKEN_OPERATOR = /(^|\s)(site|type|deck|saved|in|is|source|from|space):[^\s"]+$/i;
const NO_LINKS: LinkWithTag[] = [];
const NO_TABS: ViewPanelTab[] = [];
const NO_GROUPS: { label: string; items: StreamItem[] }[] = [];

/**
 * Everything (`/everything`): one searchable view of every card. The search
 * field is the hero (it searches as you type and saves on Enter), with the
 * count and sort beside it and a row of chips under it; operators typed in
 * it (`site:`, `type:`, `deck:`, `-word`, "a phrase", `today`) stack as
 * chips. Four layouts behind •••: Grid, List, Table and Timeline (what the
 * Journal was). S saves what's shown as a deck, A adds to one.
 */
const StreamPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchQuery, setSearchQuery] = useState(() => parseQueryText(searchParams.get(QUERY_PARAM) ?? '').words.join(' '));
  // The input stays instant; the grid follows once typing pauses, rendered
  // at low priority so a keystroke never waits on it
  const typedSearch = useDeferredValue(useDebouncedValue(searchQuery, 120));
  const navigationType = useNavigationType();
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const [brokenPreviews, setBrokenPreviews] = useState<Set<string>>(() => new Set());

  const selectionMode = useAppStore((state) => state.selectionMode);
  const selectedItemKeys = useAppStore((state) => state.selectedItemKeys);
  const setSelectionMode = useAppStore((state) => state.setSelectionMode);
  const toggleItemSelection = useAppStore((state) => state.toggleItemSelection);
  const setItemSelection = useAppStore((state) => state.setItemSelection);
  const clearItemSelection = useAppStore((state) => state.clearItemSelection);

  const linksQuery = useAllLinks();
  const notesQuery = useAllNotes();
  const tasksQuery = useAllTasks();
  const allLinks = linksQuery.data;
  const allNotes = notesQuery.data;
  const allTasks = tasksQuery.data;
  const loadState = loadStateOf([linksQuery, notesQuery, tasksQuery]);
  /** First load with nothing cached yet: the grid shows its skeleton, never the empty state. */
  const itemsPending = loadState === 'loading';
  const arriving = useArriving();
  /** The cards' read, for the bar's count and hairline (data/linkLoad.ts). */
  const linkLoadShown = useShownLinkLoad();
  const { refetch: refetchLinks } = linksQuery;
  const { refetch: refetchNotes } = notesQuery;
  const { refetch: refetchTasks } = tasksQuery;
  const refetchLibrary = useCallback(
    () => Promise.all([refetchLinks(), refetchNotes(), refetchTasks()]),
    [refetchLinks, refetchNotes, refetchTasks],
  );
  const { data: profiles } = useProfiles();
  const spaceColors = useSpaceColors();
  const { data: tags } = useTags();
  const { data: linkMembership } = useProfileLinkMembership();
  const { data: noteMembership } = useProfileNoteMembership();
  const { data: taskMembership } = useProfileTaskMembership();
  const { toast, flash, dismiss: dismissToast, handleAnimationEnd } = useFeedbackToast();
  const { decks, rows: deckRows, index: deckIndex, settled: decksSettled } = useDeckData();
  const deckColor = useDeckColor();

  // Optional building-deck mode: desktop right-hand live panel / phone compact bottom tray
  const [builderOpen, setBuilderOpen] = useState(() => Boolean(searchParams.get('build')) || readBuilderPreference().open);
  const [builderDeckId, setBuilderDeckId] = useState<string | null>(() => searchParams.get('build') || readBuilderPreference().deckId);
  const toggleBuilder = useCallback(() => {
    setBuilderOpen((prev) => {
      const next = !prev;
      writeBuilderOpen(next);
      return next;
    });
  }, []);
  const selectBuilderDeck = useCallback((id: string) => {
    setBuilderDeckId(id);
    writeBuilderDeckId(id);
  }, []);
  // Auto-open the deck builder when arriving from a deck's "Add cards" action (?build=<deckId>)
  const buildParam = searchParams.get('build');
  useEffect(() => {
    if (!buildParam) return;
    setBuilderDeckId(buildParam);
    writeBuilderDeckId(buildParam);
    setBuilderOpen(true);
    writeBuilderOpen(true);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('build');
        return next;
      },
      { replace: true },
    );
  }, [buildParam, setSearchParams]);
  const activeBuilderDeck = useMemo(() => resolveBuilderDeck(decks, builderDeckId), [builderDeckId, decks]);
  const activeBuilderContents = useMemo(
    () => (builderOpen && activeBuilderDeck ? deckIndex.contents(activeBuilderDeck.id) : null),
    [activeBuilderDeck, builderOpen, deckIndex],
  );
  const builderLinkIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeBuilderContents) return set;
    for (const entry of activeBuilderContents.entries) {
      if (entry.item.type === 'link') set.add(entry.item.link.id);
    }
    return set;
  }, [activeBuilderContents]);

  /* ---------- URL state: type filter, tag filter, open note ---------- */

  // The search as the URL has it: keyed only on the query params themselves so
  // unrelated URL changes (?note=, ?link=, ?view=, ?sort=) never re-filter/re-sort
  const queryParamSig = QUERY_KEYS.map((key) => searchParams.get(QUERY_PARAM_NAMES[key]) ?? '').join('\0');
  const urlQuery = useMemo<SearchQuery>(() => {
    const values = queryParamSig.split('\0');
    const params = {} as QueryParams;
    QUERY_KEYS.forEach((key, index) => {
      params[key] = values[index] || null;
    });
    return parseQueryParams(params);
  }, [queryParamSig]);
  /** What the chips stand for: the URL's search without the plain words (those live in the field). */
  const chipQuery = useMemo(() => withoutWords(urlQuery), [urlQuery]);
  const sortParam = searchParams.get(SORT_PARAM);
  const sort = useMemo(() => parseSort(sortParam), [sortParam]);
  const openNoteId = searchParams.get(NOTE_PARAM);
  const expandedLinkId = searchParams.get(LINK_PARAM);
  const viewParam = searchParams.get(VIEW_PARAM);
  /** The layout chosen (URL, else this device's); Dense shows the grid as the List (below). */
  const chosenView: StreamView = isStreamView(viewParam) ? viewParam : readStoredView();

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void, replace = false) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  const openNote = useCallback(
    (noteId: string) => updateParams((params) => params.set(NOTE_PARAM, noteId)),
    [updateParams],
  );

  const closeNote = useCallback(
    () => updateParams((params) => params.delete(NOTE_PARAM)),
    [updateParams],
  );

  const setExpandedLinkId = useCallback(
    (linkId: string | null) =>
      updateParams((params) => {
        if (linkId) params.set(LINK_PARAM, linkId);
        else params.delete(LINK_PARAM);
      }),
    [updateParams],
  );

  const setView = useCallback(
    (next: StreamView) => {
      storeView(next);
      updateParams((params) => {
        if (next === 'grid') params.delete(VIEW_PARAM);
        else params.set(VIEW_PARAM, next);
      }, true);
    },
    [updateParams],
  );

  const setSort = useCallback(
    (next: LibrarySort) =>
      updateParams((params) => {
        const value = formatSort(next);
        if (value) params.set(SORT_PARAM, value);
        else params.delete(SORT_PARAM);
      }, true),
    [updateParams],
  );

  const sortBy = useCallback((field: SortField) => setSort(nextSort(sort, field)), [setSort, sort]);

  // J switches to the Timeline layout (what the Journal was) from anywhere
  // outside a text field
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'j' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setView('timeline');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setView]);

  /* ---------- Page chrome effects ---------- */

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');

    html.classList.add('dashboard-scroll-lock');
    body.classList.add('dashboard-scroll-lock');
    root?.classList.add('dashboard-scroll-lock');

    return () => {
      html.classList.remove('dashboard-scroll-lock');
      body.classList.remove('dashboard-scroll-lock');
      root?.classList.remove('dashboard-scroll-lock');
    };
  }, []);

  /* ---------- Items ---------- */

  // Items deleted in the last few seconds stay hidden until Undo expires
  const allItems = useMemo(
    () => buildStreamItems(allLinks, allNotes, allTasks).filter((item) => !hiddenKeys.has(item.key)),
    [allLinks, allNotes, allTasks, hiddenKeys],
  );

  // A URL that's in none of your cards isn't a search, it's about to be
  // saved: the cards stay as they are. (Emptying the grid for it meant laying
  // it all out again the moment you saved.)
  const gridSearch = useMemo(() => {
    if (!searchQuery) return ''; // cleared: at once, not a pause later
    const url = typedSearch.trim().toLowerCase();
    if (!url || !isUrlLike(url)) return typedSearch;
    const known = allItems.some((item) =>
      item.type === 'link'
        ? item.link.url.toLowerCase().includes(url)
        : (item.type === 'note' ? `${item.note.title} ${item.note.body}` : `${item.task.title} ${item.task.detail ?? ''}`).toLowerCase().includes(url),
    );
    return known ? typedSearch : '';
  }, [allItems, searchQuery, typedSearch]);

  const itemsByKey = useMemo(() => {
    const map = new Map<string, StreamItem>();
    allItems.forEach((item) => map.set(item.key, item));
    return map;
  }, [allItems]);

  /** Space ids per item key: the decks made from spaces follow them; the Table sorts by them. */
  const spacesByItem = useMemo(
    () => spaceIdsByItem({ links: linkMembership, notes: noteMembership, tasks: taskMembership }),
    [linkMembership, noteMembership, taskMembership],
  );

  const spaceById = useMemo(() => new Map((profiles ?? []).map((p) => [p.id, p])), [profiles]);

  // The saved-view part of the search (types, sources, spaces, tags). Ids
  // from a deleted space or tag (an old link, a saved view) are ignored once
  // spaces and tags have loaded
  const activeFilters = useMemo<LibraryFilters>(() => {
    const filters: LibraryFilters = {
      types: chipQuery.types,
      sources: chipQuery.sources,
      spaces: chipQuery.spaces,
      tagIds: chipQuery.tagIds,
      untagged: chipQuery.untagged,
    };
    return profiles && tags
      ? sanitizeFilters(filters, {
          spaceIds: new Set(profiles.map((p) => p.id)),
          tagIds: new Set(tags.map((t) => t.id)),
        })
      : filters;
  }, [chipQuery, profiles, tags]);

  /** What's typed, read as a search (operators and all). Parsed once per keystroke. */
  const typedQuery = useMemo(() => parseQueryText(gridSearch), [gridSearch]);
  /** The whole search: the chips plus what's being typed. */
  const liveQuery = useMemo<SearchQuery>(
    () => mergeQueries({ ...chipQuery, spaces: activeFilters.spaces, tagIds: activeFilters.tagIds }, typedQuery),
    [activeFilters.spaces, activeFilters.tagIds, chipQuery, typedQuery],
  );
  const searching = !isEmptyQuery(liveQuery);

  const spacesOf = useCallback(
    (key: string) => spacesByItem.get(key) ?? [],
    [spacesByItem],
  );

  const spaceNamesOf = useCallback(
    (key: string) => spacesOf(key).map((id) => spaceById.get(id)?.name ?? ''),
    [spaceById, spacesOf],
  );

  /** The search as one test, built once per change (core compileQuery), run on every card. */
  const itemTest = useMemo(
    () => compileQuery(liveQuery, { spacesOf, decksOf: deckIndex.decksOf, deckHas: deckIndex.deckHas, resolveDeck: deckIndex.resolveDeck }),
    [deckIndex, liveQuery, spacesOf],
  );
  const jotTest = useMemo(() => compileJotQuery(liveQuery), [liveQuery]);

  const rawFilteredItems = useMemo(
    () => sortItems(searching ? allItems.filter(itemTest) : allItems, sort, { spaceNamesOf }),
    [allItems, itemTest, searching, sort, spaceNamesOf],
  );
  // Keep the previous array identity when consecutive keystrokes match the exact
  // same ordered items so cards never re-render or flicker.
  const filteredItems = useStableList(rawFilteredItems);
  /** The links the search shows, for the To-Read reading list. */
  const filteredLinks = useMemo(() => filteredItems.flatMap((item) => (item.type === 'link' ? [item.link] : [])), [filteredItems]);
  const readCount = useMemo(() => toReadItems(filteredLinks).length, [filteredLinks]);
  const toRead = useToRead();

  /* ---------- The search in the URL: chips, and the words once typing pauses ---------- */

  const typedWordsRef = useRef('');
  typedWordsRef.current = parseQueryText(searchQuery).words.join(' ');
  /** The `q` this page last wrote: any other value came from outside (Back, a link, ⌘K). */
  const writtenQ = useRef<string | null>(searchParams.get(QUERY_PARAM));

  /** Write a search to the URL: `chips` as its facets, with `words` (default: what's in the field). */
  // The chips as last written: the router applies an address change a beat
  // later (a transition), and a second chip stacked inside that beat must
  // build on the first, not on the render that hasn't caught up
  const latestChips = useRef(chipQuery);
  useEffect(() => {
    latestChips.current = chipQuery;
  }, [chipQuery]);

  const writeQuery = useCallback(
    (chips: SearchQuery, words: string = typedWordsRef.current, replace = false) => {
      latestChips.current = withoutWords(chips);
      const values = formatQueryParams({ ...chips, words: words.split(/\s+/).filter(Boolean) });
      writtenQ.current = values.q;
      updateParams((params) => {
        QUERY_KEYS.forEach((key) => {
          const value = values[key];
          if (value) params.set(QUERY_PARAM_NAMES[key], value);
          else params.delete(QUERY_PARAM_NAMES[key]);
        });
      }, replace);
    },
    [updateParams],
  );

  // The words follow the field into the URL a beat after typing stops (a URL
  // about to be saved isn't a search and stays out)
  const settledText = useDebouncedValue(searchQuery, 350);
  useEffect(() => {
    if (settledText !== searchQuery) return;
    const typing = settledText.trim();
    const words = typing && isUrlLike(typing.toLowerCase()) ? '' : parseQueryText(settledText).words.join(' ');
    const wanted = formatQueryWords({ words: words.split(/\s+/).filter(Boolean), phrases: chipQuery.phrases, exclude: chipQuery.exclude }) || null;
    if (wanted === (searchParams.get(QUERY_PARAM) || null)) return;
    writeQuery(latestChips.current, words, true);
  }, [chipQuery, searchParams, searchQuery, settledText, writeQuery]);

  // A `q` this page didn't write (Back, a saved view, a link): the field follows it
  const urlQ = searchParams.get(QUERY_PARAM);
  useEffect(() => {
    if (urlQ === writtenQ.current) return;
    writtenQ.current = urlQ;
    setSearchQuery(parseQueryText(urlQ ?? '').words.join(' '));
  }, [urlQ]);

  const setChipQuery = useCallback((next: SearchQuery) => writeQuery(withoutWords(next)), [writeQuery]);

  /** Operators in the field become chips; the plain words stay. `keepTyping`: a space was pressed. */
  const stackOperators = useCallback(
    (keepTyping: boolean) => {
      const typed = parseQueryText(searchQuery);
      const words = typed.words.join(' ');
      const nextText = keepTyping && words ? `${words} ` : words;
      typedWordsRef.current = words;
      setSearchQuery(nextText);
      writeQuery(withoutWords(mergeQueries(latestChips.current, typed)), words);
    },
    [searchQuery, writeQuery],
  );

  const clearSearch = useCallback(() => {
    typedWordsRef.current = '';
    setSearchQuery('');
    writeQuery(withoutWords({ ...urlQuery, phrases: [], exclude: [], sites: [], types: [], kinds: [], sources: [], saved: null, decks: [], in: null, spaces: [], tagIds: [], untagged: false }), '');
  }, [urlQuery, writeQuery]);

  // An old `?space=<id>` link (the Library's space pills): the same cards are
  // that space's deck now, so it becomes the `deck:` chip
  useEffect(() => {
    if (chipQuery.spaces.length !== 1 || chipQuery.spaces[0] === UNFILED) return;
    const deck = decks.find((one) => deckSpaceId(one) === chipQuery.spaces[0]);
    if (!deck) return;
    writeQuery({ ...chipQuery, spaces: [], decks: [...chipQuery.decks.filter((id) => id !== deck.id), deck.id] }, undefined, true);
  }, [chipQuery, decks, writeQuery]);

  const openItems = useMemo(
    () => filteredItems.filter((item) => !isDoneTask(item)),
    [filteredItems],
  );

  const doneTasks = useMemo(
    () => filteredItems.filter(isDoneTask),
    [filteredItems],
  );

  // Selection survives filters and search (gather across several views);
  // arriving at the Library starts over
  useEffect(() => {
    clearItemSelection();
    setSelectionMode(false);
  }, [clearItemSelection, setSelectionMode]);

  // Drop keys whose items are gone (deleted here or elsewhere)
  useEffect(() => {
    if (selectedItemKeys.length === 0) return;
    const present = selectedItemKeys.filter((key) => itemsByKey.has(key));
    if (present.length !== selectedItemKeys.length) setItemSelection(present);
  }, [itemsByKey, selectedItemKeys, setItemSelection]);

  // Leaving Cards (unmount) must not leave the app in selection mode
  useEffect(() => () => setSelectionMode(false), [setSelectionMode]);

  const handleToggleSelectionMode = () => {
    const next = !selectionMode;
    setSelectionMode(next);
    if (next) setExpandedLinkId(null);
  };

  const handleToggleSelect = useCallback(
    (item: StreamItem) => {
      if (isPendingItem(item)) return;
      toggleItemSelection(item.key);
    },
    [toggleItemSelection],
  );

  /* ---------- Item behaviors ---------- */

  const handleOpenLink = useCallback((link: LinkWithTag) => {
    openUrlInBackgroundTab(link.url);
  }, []);

  const handleOpenNote = useCallback(
    (note: NoteWithTags) => {
      openNote(note.id);
    },
    [openNote],
  );

  const handleToggleTaskDone = useCallback(
    (task: TaskWithTags) => {
      cue('toggle');
      updateTask(task.id, { is_done: !task.is_done });
    },
    [],
  );

  /* ---------- Undoable delete ---------- */

  // A delete hides the item at once and commits after the Undo window;
  // leaving the page commits anything still pending.
  const pendingDeletes = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>(),
  );

  useEffect(() => {
    const pending = pendingDeletes.current;
    return () => {
      pending.forEach(({ timer, commit }) => {
        clearTimeout(timer);
        commit();
      });
      pending.clear();
    };
  }, []);

  // Hide every key now; one Undo restores them all, otherwise each commits
  const scheduleDeletes = useCallback(
    (entries: { key: string; commit: () => void }[], message: string) => {
      if (entries.length === 0) return;
      cue('dismiss');
      const keys = entries.map((entry) => entry.key);
      const unhide = () =>
        setHiddenKeys((prev) => {
          const next = new Set(prev);
          keys.forEach((key) => next.delete(key));
          return next;
        });
      setHiddenKeys((prev) => {
        const next = new Set(prev);
        keys.forEach((key) => next.add(key));
        return next;
      });
      entries.forEach(({ key, commit }) => {
        const finish = () => {
          pendingDeletes.current.delete(key);
          commit();
          setHiddenKeys((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        };
        const timer = setTimeout(finish, UNDO_WINDOW_MS);
        pendingDeletes.current.set(key, { timer, commit });
      });
      flash(message, {
        label: 'Undo',
        onClick: () => {
          let restored = false;
          keys.forEach((key) => {
            const entry = pendingDeletes.current.get(key);
            if (!entry) return;
            clearTimeout(entry.timer);
            pendingDeletes.current.delete(key);
            restored = true;
          });
          if (!restored) return;
          unhide();
          cue('confirm');
          dismissToast();
        },
      });
    },
    [dismissToast, flash],
  );

  const scheduleDelete = useCallback(
    (key: string, label: string, commit: () => void) =>
      scheduleDeletes([{ key, commit }], `Deleted “${label}”.`),
    [scheduleDeletes],
  );

  const handleDeleteTask = useCallback(
    (taskId: string) => {
      const task = (allTasks ?? []).find((t) => t.id === taskId);
      scheduleDelete(itemKey('task', taskId), task?.title ?? 'task', () => deleteTask(taskId));
    },
    [allTasks, scheduleDelete],
  );

  const handleDeleteNote = useCallback(
    (noteId: string) => {
      if (openNoteId === noteId) closeNote();
      const note = (allNotes ?? []).find((n) => n.id === noteId);
      scheduleDelete(itemKey('note', noteId), note ? noteDisplayTitle(note) : 'note', () =>
        deleteNote(noteId),
      );
    },
    [allNotes, closeNote, openNoteId, scheduleDelete],
  );

  /* ---------- Journal: jots ---------- */

  const hiddenJotIds = useMemo(
    () =>
      new Set(
        Array.from(hiddenKeys)
          .filter((key) => key.startsWith('jot:'))
          .map((key) => key.slice(4)),
      ),
    [hiddenKeys],
  );

  /* ---------- Link expanded in place (?link=) ---------- */

  const expandedLink = useMemo(() => {
    if (!expandedLinkId) return undefined;
    const item = itemsByKey.get(itemKey('link', expandedLinkId));
    return item?.type === 'link' ? item.link : undefined;
  }, [expandedLinkId, itemsByKey]);

  // A stale ?link= (deleted link) is dropped once links have loaded
  useEffect(() => {
    if (expandedLinkId && allLinks && !expandedLink) setExpandedLinkId(null);
  }, [allLinks, expandedLink, expandedLinkId, setExpandedLinkId]);

  // Pins follow the top bar: this space's when one space is chosen, the global ones otherwise
  const pinsApi = usePins(null);
  const expandedIsPinned = expandedLinkId ? pinsApi.isPinned(expandedLinkId) : false;

  const handleOpenLinkDetails = useCallback(
    (link: LinkWithTag) => {
      clearItemSelection();
      setSelectionMode(false);
      setExpandedLinkId(expandedLinkId === link.id ? null : link.id);
    },
    [clearItemSelection, expandedLinkId, setExpandedLinkId, setSelectionMode],
  );

  const { pin: pinLinks, unpin: unpinLink } = pinsApi;
  const handleTogglePin = useCallback(
    (next: boolean) => {
      if (!expandedLinkId) return;
      cue('toggle');
      if (next) pinLinks([expandedLinkId]);
      else unpinLink(expandedLinkId);
    },
    [expandedLinkId, pinLinks, unpinLink],
  );

  // Field-level merge: a fresh value overwrites, a missing one never blanks
  // out what's stored — a thinner scrape can only be a no-op.
  const handleRescrape = useCallback(async (): Promise<RescrapeResult> => {
    if (!expandedLink) return 'failed';
    const scraped = await urlScraperApi.tryScrape(expandedLink.url);
    // A successful scrape always carries a favicon; {} means the worker
    // errored or is unconfigured.
    if (!scraped.logo) return 'failed';

    const updates: Record<string, string> = {};
    const nextTitle = scraped.title ? decodeHtmlEntities(scraped.title).trim() : '';
    const nextDescription = scraped.description ? decodeHtmlEntities(scraped.description).trim() : '';
    if (nextTitle && nextTitle !== expandedLink.title) updates.title = nextTitle;
    if (nextDescription && nextDescription !== expandedLink.description) {
      updates.description = nextDescription;
    }
    if (scraped.logo !== expandedLink.favicon_url) updates.favicon_url = scraped.logo;
    if (scraped.image && scraped.image !== expandedLink.preview_image_url) {
      updates.preview_image_url = scraped.image;
    }

    if (Object.keys(updates).length === 0) return 'unchanged';
    updateLink(expandedLink.id, updates);
    setBrokenPreviews((prev) => {
      const next = new Set(prev);
      next.delete(expandedLink.id);
      return next;
    });
    return 'updated';
  }, [expandedLink]);

  const handleDeleteLink = useCallback(
    (link: LinkWithTag) => {
      if (expandedLinkId === link.id) setExpandedLinkId(null);
      scheduleDelete(itemKey('link', link.id), getLinkTitle(link), () => deleteLink(link.id));
    },
    [expandedLinkId, scheduleDelete, setExpandedLinkId],
  );

  /* ---------- Multi-select ---------- */

  const pageRef = useRef<HTMLDivElement>(null);
  const selectionAnchorRef = useRef<string | null>(null);

  const visibleKeySet = useMemo(() => new Set(filteredItems.map((item) => item.key)), [filteredItems]);
  const hiddenSelectedCount = selectedItemKeys.filter((key) => !visibleKeySet.has(key)).length;

  const exitSelection = useCallback(() => {
    clearItemSelection();
    setSelectionMode(false);
    selectionAnchorRef.current = null;
  }, [clearItemSelection, setSelectionMode]);

  /** Every item's key in display order, mounted or not: each layout mounts only what's near the screen. */
  const orderRef = useRef<string[]>([]);

  /** Keys of the selectable items shown, in display order. */
  const renderedKeys = useCallback(() => orderRef.current, []);

  const handleBulkDelete = useCallback(() => {
    const items = selectedItemKeys
      .map((key) => itemsByKey.get(key))
      .filter((item): item is StreamItem => !!item && !isPendingItem(item));
    if (items.length === 0) return;
    if (items.some((item) => item.type === 'note' && item.id === openNoteId)) closeNote();
    if (items.some((item) => item.type === 'link' && item.id === expandedLinkId)) setExpandedLinkId(null);
    const entries = items.map((item) => ({
      key: item.key,
      commit:
        item.type === 'link'
          ? () => deleteLink(item.id)
          : item.type === 'note'
            ? () => deleteNote(item.id)
            : () => deleteTask(item.id),
    }));
    const label =
      items.length === 1
        ? `Deleted “${items[0].type === 'link' ? getLinkTitle(items[0].link) : items[0].type === 'note' ? noteDisplayTitle(items[0].note) : items[0].task.title}”.`
        : `Deleted ${items.length} items.`;
    exitSelection();
    scheduleDeletes(entries, label);
  }, [
    closeNote,
    exitSelection,
    expandedLinkId,
    itemsByKey,
    openNoteId,
    scheduleDeletes,
    selectedItemKeys,
    setExpandedLinkId,
  ]);

  // Esc leaves selection mode; ⌘/Ctrl A selects everything on screen
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing =
        !!target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (editing || openNoteId || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && selectionMode) {
        event.preventDefault();
        exitSelection();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        const keys = renderedKeys();
        if (keys.length === 0) return;
        event.preventDefault();
        setExpandedLinkId(null);
        setSelectionMode(true);
        setItemSelection(keys);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    exitSelection,
    openNoteId,
    renderedKeys,
    selectionMode,
    setExpandedLinkId,
    setItemSelection,
    setSelectionMode,
  ]);

  // Modifier clicks on any card or row: ⌘/Ctrl toggles (and starts selecting),
  // Shift selects the range from the last item clicked. Plain clicks in
  // selection mode fall through to the card's own toggle and set the anchor.
  useEffect(() => {
    const body = pageRef.current;
    if (!body) return;
    const keyFor = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const el = target.closest<HTMLElement>('[data-item-key]');
      if (!el || !el.closest('.memex-stream-body')) return null;
      // Links and controls inside a card keep their own behaviour
      // (⌘-click on the open-link button still opens a new tab)
      const control = target.closest('a, button, input, textarea');
      if (control && control !== el && el.contains(control)) return null;
      const key = el.dataset.itemKey as string;
      return key;
    };
    const onMouseDown = (event: MouseEvent) => {
      // Keep Shift/⌘ clicks from selecting text across cards
      if ((event.shiftKey || event.metaKey || event.ctrlKey) && keyFor(event)) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      const key = keyFor(event);
      if (!key) return;
      const state = useAppStore.getState();
      if (event.shiftKey && (state.selectionMode || selectionAnchorRef.current)) {
        event.preventDefault();
        event.stopPropagation();
        const order = renderedKeys();
        const from = order.indexOf(selectionAnchorRef.current ?? key);
        const to = order.indexOf(key);
        const range = from === -1 ? [key] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
        if (!state.selectionMode) setSelectionMode(true);
        setItemSelection([...state.selectedItemKeys, ...range]);
        selectionAnchorRef.current = key;
        return;
      }
      if (event.metaKey || event.ctrlKey || event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!state.selectionMode) {
          setExpandedLinkId(null);
          setSelectionMode(true);
        }
        toggleItemSelection(key);
        selectionAnchorRef.current = key;
        return;
      }
      if (state.selectionMode) selectionAnchorRef.current = key;
    };
    body.addEventListener('mousedown', onMouseDown, true);
    body.addEventListener('click', onClick, true);
    return () => {
      body.removeEventListener('mousedown', onMouseDown, true);
      body.removeEventListener('click', onClick, true);
    };
  }, [renderedKeys, setExpandedLinkId, setItemSelection, setSelectionMode, toggleItemSelection]);

  const markPreviewBroken = useCallback((linkId: string) => {
    setBrokenPreviews((prev) => (prev.has(linkId) ? prev : new Set(prev).add(linkId)));
  }, []);

  /* ---------- Open note (in-stack editor) ---------- */

  const openNoteItem = useMemo(() => {
    if (!openNoteId) return undefined;
    const item = itemsByKey.get(itemKey('note', openNoteId));
    return item?.type === 'note' ? item.note : undefined;
  }, [itemsByKey, openNoteId]);

  // A stale ?note= (deleted note) is dropped once notes have loaded
  useEffect(() => {
    if (openNoteId && allNotes && !openNoteItem) closeNote();
  }, [allNotes, closeNote, openNoteId, openNoteItem]);

  /* ---------- Saved views (15A tabs) ---------- */

  const { data: savedViewRows } = useSavedViews();
  const [hiddenViewIds, setHiddenViewIds] = useState<Set<string>>(() => new Set());
  const pendingViewDeletes = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>());

  useEffect(() => {
    const pending = pendingViewDeletes.current;
    return () => {
      pending.forEach(({ timer, commit }) => {
        clearTimeout(timer);
        commit();
      });
      pending.clear();
    };
  }, []);

  const libraryViews = useMemo<LibraryView[]>(
    () => [
      ...BUILT_IN_VIEWS,
      ...savedViewsToTabs((savedViewRows ?? []).filter((row) => !hiddenViewIds.has(row.id))),
    ],
    [hiddenViewIds, savedViewRows],
  );

  const activeView = useMemo(() => findActiveView(activeFilters, libraryViews), [activeFilters, libraryViews]);

  // Density (docs/decks.md → Density): this device's (a saved view sets it
  // when opened, like its layout). Dense is the List, tightened; Compact and
  // Dense are work mode
  const density = useDeviceDensity();
  const workMode = useWorkMode(density);
  const phone = usePhone();
  const view: StreamView = chosenView === 'grid' && density === 'dense' ? 'list' : chosenView;

  // Hypergarden's one layout (design/hypergarden/README.md): the reading list, shown by `?show=read`
  const rawShow = searchParams.get(SHOW_PARAM);
  const readShown = parseShow(rawShow).includes('read');
  // An old `?show=decks` (the retired deck strip) names nothing: tidy it out of the address
  useEffect(() => {
    if (rawShow === null) return;
    const clean = toggleShow(rawShow, 'read', readShown);
    if (clean === rawShow) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (clean) next.set(SHOW_PARAM, clean);
        else next.delete(SHOW_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [rawShow, readShown, setSearchParams]);

  // The tab's name follows what's on screen (a phone's Timeline has no `?view=` in its address)
  useEffect(() => {
    document.title = pageTitle(readShown ? 'To-Read' : view === 'timeline' ? 'Timeline' : 'Everything');
  }, [readShown, view]);

  /** A view's link: its filters, plus its sort and layout when it carries them. */
  const viewHref = useCallback(
    (target: LibraryView) => {
      const params = new URLSearchParams();
      const values = formatLibraryFilters(target.definition.filters);
      (Object.keys(FILTER_PARAM_NAMES) as (keyof typeof FILTER_PARAM_NAMES)[]).forEach((key) => {
        const value = values[key];
        if (value) params.set(FILTER_PARAM_NAMES[key], value);
      });
      const nextSortValue = formatSort(target.definition.sort ?? sort);
      if (nextSortValue) params.set(SORT_PARAM, nextSortValue);
      const layout = target.definition.layout ?? (viewParam && isStreamView(viewParam) ? viewParam : null);
      if (layout) params.set(VIEW_PARAM, layout);
      const query = params.toString();
      return `${LIBRARY_PATH}${query ? `?${query}` : ''}`;
    },
    [sort, viewParam],
  );

  const [viewPanelOpen, setViewPanelOpen] = useState(false);
  // Each saved view's count runs its filters over every card: worked out only
  // while the View panel is open (it draws nothing when closed)
  const viewTabs = useMemo<ViewPanelTab[]>(() => {
    if (!viewPanelOpen) return NO_TABS;
    const context = { spacesOf };
    const known = {
      spaceIds: new Set((profiles ?? []).map((p) => p.id)),
      tagIds: new Set((tags ?? []).map((t) => t.id)),
    };
    return libraryViews
      .map((candidate) => ({
        view: candidate,
        count: countMatching(allItems, sanitizeFilters(candidate.definition.filters, known), context),
        href: viewHref(candidate),
      }))
      .filter((tab) => !isHideableWhenEmpty(tab.view) || tab.count > 0 || tab.view.id === activeView?.id);
  }, [activeView, allItems, libraryViews, profiles, spacesOf, tags, viewHref, viewPanelOpen]);

  // Selection survives switching views, like any other filter change
  const handleOpenView = useCallback((target: LibraryView) => {
    if (target.definition.layout) storeView(target.definition.layout);
    if (target.definition.density) setDeviceDensity(target.definition.density);
  }, []);

  const suggestedViewName = useMemo(
    () =>
      uniqueViewName(
        suggestViewName(activeFilters, {
          space: (id) => spaceById.get(id)?.name,
          tag: (id) => (tags ?? []).find((t) => t.id === id)?.name,
        }),
        libraryViews.map((v) => v.name),
      ),
    [activeFilters, libraryViews, spaceById, tags],
  );

  const handleSaveView = useCallback(
    async (name: string) => {
      createView({
        name,
        definition: serializeViewDefinition({ filters: activeFilters, sort, layout: chosenView, density }),
        position: nextViewPosition(savedViewRows ?? []),
      });
      cue('confirm');
      flash(`Saved view “${name}”.`);
    },
    [activeFilters, chosenView, density, flash, savedViewRows, sort],
  );

  const handleRenameView = useCallback((target: LibraryView, name: string) => updateView(target.id, { name }), []);

  const canUpdateView = Boolean(activeView && !activeView.builtIn && viewDiffers(activeView, { sort, layout: chosenView, density }));

  const handleUpdateView = useCallback(
    (target: LibraryView) => {
      cue('confirm');
      updateView(target.id, { definition: serializeViewDefinition({ filters: target.definition.filters, sort, layout: chosenView, density }) });
      flash(`Saved this layout and sort to “${target.name}”.`);
    },
    [chosenView, density, flash, sort],
  );

  // Gone at once; the row is deleted after the Undo window
  const handleDeleteView = useCallback(
    (target: LibraryView) => {
      cue('dismiss');
      const unhide = () =>
        setHiddenViewIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
      setHiddenViewIds((prev) => new Set(prev).add(target.id));
      const commit = () => {
        deleteView(target.id);
        unhide();
      };
      const timer = setTimeout(() => {
        pendingViewDeletes.current.delete(target.id);
        commit();
      }, UNDO_WINDOW_MS);
      pendingViewDeletes.current.set(target.id, { timer, commit });
      flash(`Deleted view “${target.name}”.`, {
        label: 'Undo',
        onClick: () => {
          const entry = pendingViewDeletes.current.get(target.id);
          if (!entry) return;
          clearTimeout(entry.timer);
          pendingViewDeletes.current.delete(target.id);
          unhide();
          cue('confirm');
          dismissToast();
        },
      });
    },
    [dismissToast, flash],
  );
  /* ---------- Copy ---------- */

  const rawInput = searchQuery.trim();

  const selectedKeySet = useMemo(() => new Set(selectedItemKeys), [selectedItemKeys]);

  // Stable handlers for the memoized cards: a page re-render (a keystroke,
  // a toast) leaves every card on screen alone
  const activateLink = useStableCallback((link: LinkWithTag) => {
    const item = itemsByKey.get(itemKey('link', link.id));
    if (selectionMode) {
      if (item) handleToggleSelect(item);
    } else handleOpenLinkDetails(link);
  });
  const toggleSelectNote = useStableCallback((noteId: string) => {
    const item = itemsByKey.get(itemKey('note', noteId));
    if (item) handleToggleSelect(item);
  });
  const previewBroken = useStableCallback(markPreviewBroken);
  const removeLinkCard = useStableCallback(handleDeleteLink);
  const handleCardBackgroundOpen = useStableCallback(() => {
    const tip = consumeBackgroundTabTip();
    if (tip) flash(tip);
  });
  const handleCardAddToDeck = useStableCallback((link: LinkWithTag, anchor: HTMLElement | null) => {
    setPickFor({ linkIds: [link.id], anchor });
  });
  const handleCardCopyLink = useStableCallback(async (link: LinkWithTag) => {
    try {
      await navigator.clipboard.writeText(link.url);
      cue('confirm');
      flash('Link copied.');
    } catch {
      flash('Couldn’t copy the link.');
    }
  });
  const toggleLinkInBuilder = useStableCallback((link: LinkWithTag) => {
    let target = activeBuilderDeck;
    if (!target) {
      target = createDeck({ name: 'New deck' });
      selectBuilderDeck(target.id);
    }
    const existing = activeBuilderContents?.entries.find((entry) => entry.item.type === 'link' && entry.item.link.id === link.id);
    if (existing) {
      cue('dismiss');
      if (existing.origin === 'rule') {
        hideInDeck(target.id, [link.id]);
        flash(`Hidden from “${target.name}”.`, {
          label: 'Undo',
          onClick: () => {
            unhideInDeck(target.id, [link.id]);
            dismissToast();
          },
        });
      } else {
        removeFromDeck(target.id, [link.id]);
        flash(`Removed from “${target.name}”.`, {
          label: 'Undo',
          onClick: () => {
            addToDeck(target.id, [link.id]);
            dismissToast();
          },
        });
      }
      return;
    }
    addToDeck(target.id, [link.id]);
    cue('move');
    flash(`Added to “${target.name}”.`, {
      label: 'Undo',
      onClick: () => {
        removeFromDeck(target.id, [link.id]);
        dismissToast();
      },
    });
  });

  /** What the stream shows: a new value is a new query (scroll memory key). */
  const gridQueryKey = useMemo(
    () => JSON.stringify([liveQuery, sort]),
    [liveQuery, sort],
  );

  const streamBodyRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  // A search or a chip narrows the grid: the cards snap to their places, then settle like e-ink
  useEinkSettle(streamBodyRef, gridQueryKey);

  /** Whether a link card is image-first (a preview that hasn't failed). */
  const previewUrlOf = useCallback(
    (item: StreamItem | undefined) =>
      // An author's avatar is never a card's picture (old rows saved one as the preview)
      item?.type === 'link' && !brokenPreviews.has(item.id) ? cardPicture(item.link) : null,
    [brokenPreviews],
  );

  const isCardPending = useCallback(
    (key: string) => {
      const url = previewUrlOf(itemsByKey.get(key));
      return Boolean(url) && getImageRatio(url) === undefined;
    },
    [itemsByKey, previewUrlOf],
  );

  const prefetchCards = useCallback(
    (keys: string[]) => {
      const urls: string[] = [];
      for (const key of keys) {
        const url = previewUrlOf(itemsByKey.get(key));
        if (url) urls.push(url);
      }
      prefetchImageRatios(urls);
    },
    [itemsByKey, previewUrlOf],
  );

  const renderRow = (item: StreamItem) => {
    const isSelected = selectedItemKeys.includes(item.key);
    if (item.type === 'link') {
      const link = item.link;
      const isExpanded = expandedLinkId === item.id;
      // A post leads with its words: the X mark, who wrote it, the text as the title
      const says = cardText(link);
      const post = isXPost(link) && Boolean(says);
      const handle = post ? cardAuthor(link)?.handle : undefined;
      const rowTitle = linkCardTitle(link);
      const unsaved = link.save_state && link.save_state !== 'saving';
      return (
        <div key={item.key} className={`memex-row-wrap${isExpanded ? ' is-expanded' : ''}`}>
          <StreamRow
            itemKey={item.key}
            className={post ? 'is-post' : undefined}
            dot={labelFor(item.key).color}
            leading={
              post ? (
                <XMark />
              ) : link.favicon_url ? (
                <img src={link.favicon_url} alt="" />
              ) : (
                <LinkIcon aria-hidden="true" />
              )
            }
            title={rowTitle}
            meta={
              post ? (
                <>
                  <span className="memex-row-by" translate="no">
                    {handle ? `@${handle}` : 'X'}
                  </span>
                  <span className="memex-row-sep" aria-hidden="true"> · </span>
                  <span className="memex-row-date">{unsaved ? 'Not saved yet' : <RowDate item={item} sort={sort} format="short" />}</span>
                </>
              ) : (
                <>
                  <span translate="no">{getHostname(link.url)}</span>
                  <span aria-hidden="true"> · </span>
                  {unsaved ? 'Not saved yet' : <RowDate item={item} sort={sort} />}
                  {says && <span className="memex-row-excerpt"> · {says.slice(0, 160)}</span>}
                </>
              )
            }
            thumbnail={brokenPreviews.has(link.id) ? null : cardPicture(link)}
            onActivate={() =>
              selectionMode ? handleToggleSelect(item) : handleOpenLinkDetails(link)
            }
            selectionMode={selectionMode}
            isSelected={isSelected}
            isNew={link.save_state === 'saving'}
            ariaLabel={
              selectionMode ? `Select ${rowTitle}` : `Details for ${rowTitle}`
            }
            actions={
              link.save_state && link.save_state !== 'saving' ? (
                <SaveState table="links" id={link.id} state={link.save_state} onRemove={() => handleDeleteLink(link)} compact />
              ) : <a
                className="memex-icon-button"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleBackgroundLinkClick}
                aria-label={`Open ${rowTitle} in a new tab`}
                title="Open link"
              >
                <ExternalLink aria-hidden="true" />
              </a>
            }
          />
        </div>
      );
    }
    if (item.type === 'note') {
      const note = item.note;
      const excerpt = markdownExcerpt(note.body, 140);
      return (
        <StreamRow
          itemKey={item.key}
          key={item.key}
          dot={labelFor(item.key).color}
          leading={<StickyNote aria-hidden="true" />}
          title={noteDisplayTitle(note)}
          meta={
            <>
              <RowDate item={item} sort={sort} />
              {excerpt && <span className="memex-row-excerpt"> · {excerpt}</span>}
            </>
          }
          onActivate={() => (selectionMode ? handleToggleSelect(item) : handleOpenNote(note))}
          selectionMode={selectionMode}
          isSelected={isSelected}
          isNew={note.save_state === 'saving'}
          actions={
            <button
              type="button"
              className="memex-icon-button"
              onClick={() => handleDeleteNote(note.id)}
              aria-label={`Delete “${noteDisplayTitle(note)}”`}
              title="Delete note"
            >
              <X aria-hidden="true" />
            </button>
          }
        />
      );
    }
    const task = item.task;
    return (
      <StreamRow
        itemKey={item.key}
        key={item.key}
        dot={labelFor(item.key).color}
        leading={
          <button
            type="button"
            role="checkbox"
            aria-checked={task.is_done}
            className="mc-chk"
            onClick={() => handleToggleTaskDone(task)}
            aria-label={task.is_done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
          >
            <Check aria-hidden="true" />
          </button>
        }
        title={task.title}
        meta={task.due_date ? `Due ${relativeTime(dueDateIso(task.due_date))}` : <RowDate item={item} sort={sort} />}
        onActivate={selectionMode ? () => handleToggleSelect(item) : undefined}
        selectionMode={selectionMode}
        isSelected={isSelected}
        isNew={task.save_state === 'saving'}
        actions={
          <button
            type="button"
            className="memex-icon-button"
            onClick={() => handleDeleteTask(task.id)}
            aria-label={`Delete “${task.title}”`}
            title="Delete task"
          >
            <X aria-hidden="true" />
          </button>
        }
      />
    );
  };

  // Date sorts keep the Today / This week… groups (oldest first flips them);
  // any other sort is one list under its own name
  // Only the List groups by time: no pass over every card in the other layouts
  const listGroups = useMemo(() => {
    if (view !== 'list') return NO_GROUPS;
    const groupDate = groupDateFor(sort);
    if (!groupDate) return openItems.length ? [{ label: sortLabel(sort), items: openItems }] : [];
    const groups = groupByTime(openItems, groupDate);
    return sort.direction === 'asc' ? groups.reverse() : groups;
  }, [openItems, sort, view]);

  /* ---------- Table ---------- */

  const columns = useMemo(() => tableColumns({ showTags: SHOW_TAGS_UI }), []);

  const tableSpacesOf = useCallback(
    (key: string): TableSpace[] =>
      spacesOf(key)
        .map((id) => spaceById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => ({ id: p.id, name: p.name, color: spaceColors.get(p.id) })),
    [spaceById, spaceColors, spacesOf],
  );

  const handleTableToggleSelect = useCallback(
    (item: StreamItem) => {
      if (isPendingItem(item)) return;
      if (!useAppStore.getState().selectionMode) {
        setExpandedLinkId(null);
        setSelectionMode(true);
      }
      selectionAnchorRef.current = item.key;
      toggleItemSelection(item.key);
    },
    [setExpandedLinkId, setSelectionMode, toggleItemSelection],
  );

  const handleTableSelectAll = useCallback(
    (keys: string[]) => {
      setExpandedLinkId(null);
      setSelectionMode(true);
      setItemSelection(Array.from(new Set([...useAppStore.getState().selectedItemKeys, ...keys])));
    },
    [setExpandedLinkId, setItemSelection, setSelectionMode],
  );

  const handleTableClearSelection = useCallback(() => {
    const visible = new Set(filteredItems.map((item) => item.key));
    setItemSelection(useAppStore.getState().selectedItemKeys.filter((key) => !visible.has(key)));
  }, [filteredItems, setItemSelection]);

  const handleTableDelete = useCallback(
    (item: StreamItem) => {
      if (item.type === 'link') handleDeleteLink(item.link);
      else if (item.type === 'note') handleDeleteNote(item.id);
      else handleDeleteTask(item.id);
    },
    [handleDeleteLink, handleDeleteNote, handleDeleteTask],
  );

  const nothingToShow = openItems.length === 0 && doneTasks.length === 0;

  /* ---------- The Cards page (Memory Cards, design/memory-cards) ---------- */

  const { labelFor } = useDeckLabels();
  const { data: allJots } = useAllSelfMessages();
  const captureRef = useRef<CaptureSheetHandle>(null);
  const closeCapture = useCallback(() => setSearchQuery(''), []);
  const [justSaved, setJustSaved] = useState(false);
  const justSavedTimer = useRef<number | null>(null);
  const markJustSaved = useCallback(() => {
    setJustSaved(true);
    if (justSavedTimer.current !== null) window.clearTimeout(justSavedTimer.current);
    justSavedTimer.current = window.setTimeout(() => setJustSaved(false), 900);
  }, []);
  useEffect(() => () => {
    if (justSavedTimer.current !== null) window.clearTimeout(justSavedTimer.current);
  }, []);
  /** Ready for the next paste (not on touch: it would pop the keyboard up). */
  const afterCapture = useCallback(() => {
    markJustSaved();
    if (window.matchMedia('(hover: hover)').matches) fieldRef.current?.focus();
  }, [markJustSaved]);
  /** Save `text` as it is: a link as a link, anything else as a jot, into the chosen space. */
  const saveNow = (text: string) => {
    const result = parseComposer(text, []);
    let undo: () => void;
    if (result.kind === 'link') {
      const existing = findSavedLink(allLinks ?? [], result.url);
      if (existing) {
        flash('Already saved.', { label: 'Open', onClick: () => setExpandedLinkId(existing.id) });
        return;
      }
      const { id } = saveLink(result.url, []);
      undo = () => deleteLink(id);
    } else {
      const { id } = createJot({ body: text.trim(), profile_id: null });
      undo = () => deleteJot(id);
    }
    markJustSaved();
    cue('confirm');
    flash('Saved.', { label: 'Undo', onClick: undo });
  };
  /** The field's Paste: a link is saved there and then, anything else opens the sheet. */
  const saveClipboard = (text: string) => (parseComposer(text, []).kind === 'link' ? saveNow(text) : captureRef.current?.open(text));
  /** “Save as a jot”, when a search found nothing. */
  const typedIsLink = parseComposer(gridSearch, []).kind === 'link';
  const saveTyped = () => {
    saveNow(searchQuery);
    setSearchQuery('');
  };
  const viewButtonRef = useRef<HTMLButtonElement>(null);

  // Jots join the grid only in date order, newest first (cardsGrid.ts); a
  // search that asks for a type, a site or a deck leaves them out (core
  // compileJotQuery)
  const mcJotsEligible = (sort.field === 'updated' || sort.field === 'saved') && sort.direction === 'desc';
  const rawMcJots = useMemo(() => {
    if (!allJots) return [];
    if (!mcJotsEligible) return [];
    return allJots
      .filter((jot) => !hiddenJotIds.has(jot.id) && jotTest(jot))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [allJots, hiddenJotIds, jotTest, mcJotsEligible]);
  const mcJots = useStableList(rawMcJots);
  const mcJotsById = useMemo(() => new Map(mcJots.map((jot) => [jot.id, jot])), [mcJots]);

  // Tasks are cards in the grid (the task band is gone); done ones stay in Tasks
  const rawMcGridKeys = useMemo(() => {
    const items = openItems.map((item) => ({
      key: item.key,
      at: sort.field === 'saved' ? itemCreatedAt(item) : item.updatedAt,
    }));
    if (mcJots.length === 0) return items.map((item) => item.key);
    return interleaveNewestFirst(
      items,
      mcJots.map((jot) => ({ key: `jot:${jot.id}`, at: jot.created_at })),
    );
  }, [mcJots, openItems, sort.field]);
  const mcGridKeys = useStableList(rawMcGridKeys);

  const mcMasonryItems = useMemo<MasonryItem[]>(() => mcGridKeys.map((key) => ({ key })), [mcGridKeys]);

  // The scroll rail (ScrollRail, in the shell): the grid's cards in order,
  // dated as the grid is ordered when the sort is by date (the date each card
  // says, jots by when they were written), and where each card sits. Only the
  // grid lays out every card, so the List and Table (shown a page at a time)
  // and the Timeline have none. The dates are read once per order, when the
  // rail first needs them.
  const rail = useScrollRail();
  const railDate = railDating(sort);
  const railOrder = useMemo<RailOrder | null>(() => {
    if (view !== 'grid' || readShown || openNoteItem) return null;
    const keys = mcGridKeys;
    if (!railDate) return { count: keys.length, dateAt: null };
    let times: Float64Array | null = null;
    const timesOf = () => {
      if (times) return times;
      times = new Float64Array(keys.length);
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        const jot = key.startsWith('jot:') ? mcJotsById.get(key.slice(4)) : undefined;
        const item = jot ? undefined : itemsByKey.get(key);
        const at = jot ? jot.created_at : item ? (railDate === 'saved' ? itemCreatedAt(item) : item.updatedAt) : undefined;
        times[index] = at ? Date.parse(at) : NaN;
      }
      return times;
    };
    return { count: keys.length, dateAt: (index) => timesOf()[index] };
  }, [itemsByKey, mcGridKeys, mcJotsById, openNoteItem, railDate, readShown, view]);
  useEffect(() => rail.setOrder(railOrder), [rail, railOrder]);
  const onGridLayout = useCallback(
    (layout: MasonryResult, container: HTMLDivElement) => {
      let tops: Float64Array | null = null;
      rail.setPlace({
        container,
        topAt: (index) => {
          tops ??= monotoneTops(layout.y);
          return tops.length ? tops[Math.min(index, tops.length - 1)] : 0;
        },
      });
    },
    [rail],
  );

  const rawDisplayOrder = useMemo(() => {
    if (view === 'grid') return mcGridKeys;
    const items = view === 'list' ? listGroups.flatMap((group) => group.items) : filteredItems;
    return items.map((item) => item.key);
  }, [filteredItems, listGroups, mcGridKeys, view]);
  const displayOrder = useStableList(rawDisplayOrder);
  useLayoutEffect(() => {
    orderRef.current = displayOrder;
  }, [displayOrder]);

  // Only reset List/Table scroll & paging when the ordered results actually change
  // (never when consecutive keystrokes match the exact same items).
  const resultsVersionRef = useRef(0);
  const prevDisplayOrderRef = useRef(displayOrder);
  if (prevDisplayOrderRef.current !== displayOrder) {
    prevDisplayOrderRef.current = displayOrder;
    resultsVersionRef.current += 1;
  }
  const resultsVersion = resultsVersionRef.current;
  const shownResultsVersion = useRef(resultsVersion);
  useLayoutEffect(() => {
    if (shownResultsVersion.current === resultsVersion) return;
    shownResultsVersion.current = resultsVersion;
    const body = streamBodyRef.current;
    if (body && view !== 'grid') body.scrollTop = 0;
  }, [resultsVersion, view]);

  // List and Table render a page of rows, then more as you scroll
  const { count: rowsShown, endRef: rowsEndRef, showAtLeast: showRows } = useShownCount(
    view === 'grid' ? 0 : displayOrder.length,
    `${view}|${resultsVersion}`,
  );

  const compact = density === 'compact';
  /** Density and phone as one number, for the estimate memo. */
  const estimateMode = (compact ? 1 : 0) | (phone ? 2 : 0);
  const mcEstimate = useCallback(
    (key: string, width: number) => {
      const jot = key.startsWith('jot:') ? mcJotsById.get(key.slice(4)) : undefined;
      const item = jot ? undefined : itemsByKey.get(key);
      const row: object | undefined = jot ?? (item?.type === 'link' ? item.link : item?.type === 'task' ? item.task : item?.type === 'note' ? item.note : undefined);
      if (!row) return key.startsWith('jot:') ? (compact ? compactCardHeight(width, false, 40) : jotCardHeight(width, 40)) : 0;
      const url = item?.type === 'link' ? previewUrlOf(item) : null;
      // Compact pictures are square: only whether there is one matters
      const ratio = url && item?.type === 'link' && !compact ? layoutRatio(url, item.link.url, item.link.source) : -1;
      const memo = estimateMemo.get(row);
      if (memo && memo.width === width && memo.mode === estimateMode && memo.url === url && memo.ratio === ratio) return memo.value;
      let value: number;
      if (jot) {
        value = compact ? compactCardHeight(width, false, jot.body.length) : jotCardHeight(width, jot.body.length);
      } else if (item?.type === 'task') {
        value = compact
          ? compactCardHeight(width, false, item.task.title.length)
          : taskCardHeight(width, item.task.title.length, Boolean(item.task.due_date));
      } else if (item?.type === 'note') {
        value = compact
          ? compactCardHeight(width, false, noteDisplayTitle(item.note).length)
          : noteCardHeight(width, noteDisplayTitle(item.note).length, Math.min(220, noteExcerptLength(item.note)));
      } else if (item?.type === 'link') {
        const says = cardText(item.link);
        const post = Boolean(says) && isXPost(item.link);
        if (compact) {
          value = post
            ? compactPostHeight(width, withoutBlankLines(says), { hasPicture: Boolean(url), quoted: linkContentMeta(item.link)?.quoted?.text, narrow: phone })
            : compactCardHeight(width, Boolean(url), getLinkTitle(item.link).length, says.length);
        } else if (post) {
          value = postCardHeight(width, withoutBlankLines(says), {
            pictureRatio: url ? ratio : null,
            quoted: linkContentMeta(item.link)?.quoted?.text,
          });
        } else {
          const titleLength = getLinkTitle(item.link).length;
          value = url ? pictureCardHeight(width, ratio, titleLength, says.length) : linkCardHeight(width, titleLength, says.length);
        }
      } else {
        return 0;
      }
      estimateMemo.set(row, { width, mode: estimateMode, url, ratio, value });
      return value;
    },
    [compact, estimateMode, itemsByKey, mcJotsById, phone, previewUrlOf],
  );

  // A card measured at one density is a different size at another
  const sizePrefix = compact ? 'c|' : '';
  const mcSizeToken = useCallback(
    (key: string) => {
      if (key.startsWith('jot:')) {
        const jot = mcJotsById.get(key.slice(4));
        return `${sizePrefix}mc|j|${jot?.updated_at ?? ''}|${unsavedToken(jot?.save_state)}`;
      }
      const item = itemsByKey.get(key);
      if (!item) return `${sizePrefix}mc|`;
      const label = labelFor(key);
      const row = item.type === 'link' ? item.link : item.type === 'task' ? item.task : item.note;
      const url = item.type === 'link' ? previewUrlOf(item) : null;
      // The same order as layoutRatio: a card's token says the size it will mount at
      const ratio = url ? getImageRatio(url) ?? getShownRatio(url) : undefined;
      const memo = tokenMemo.get(row);
      if (memo && memo.prefix === sizePrefix && memo.label === label && memo.url === url && memo.ratio === ratio) return memo.value;
      const labelToken = `${label.name ?? ''}+${label.extra}`;
      let value: string;
      if (item.type === 'task') value = `${sizePrefix}mc|t|${item.task.updated_at}|${labelToken}|${unsavedToken(item.task.save_state)}`;
      else if (item.type === 'note') value = `${sizePrefix}mc|n|${item.note.updated_at}|${labelToken}|${unsavedToken(item.note.save_state)}`;
      else {
        // A page's words arrive quietly (no “updated” bump): they're part of what sizes the card
        const saysToken = `${item.link.content_status ?? ''}${item.link.excerpt?.length ?? 0}`;
        value = url
          ? `${sizePrefix}mc|p|${item.link.updated_at}|${ratio ?? '?'}|${labelToken}|${saysToken}`
          : `${sizePrefix}mc|l|${item.link.updated_at}|${labelToken}|${unsavedToken(item.link.save_state)}|${saysToken}`;
      }
      tokenMemo.set(row, { prefix: sizePrefix, label, url, ratio, value });
      return value;
    },
    [itemsByKey, labelFor, mcJotsById, previewUrlOf, sizePrefix],
  );

  // A picture's size learned (often ahead of the window) re-estimates only
  // the cards showing that picture, not the whole grid
  const gridItemsRef = useRef({ keys: mcGridKeys, itemsByKey, previewUrlOf });
  gridItemsRef.current = { keys: mcGridKeys, itemsByKey, previewUrlOf };
  const keysByPictureRef = useRef<{ source: typeof gridItemsRef.current; map: Map<string, string[]> } | null>(null);
  const subscribeEstimates = useCallback(
    (onChange: (keys?: readonly string[]) => void) =>
      subscribeImageRatios((url) => {
        if (!url) {
          onChange();
          return;
        }
        const source = gridItemsRef.current;
        let entry = keysByPictureRef.current;
        if (!entry || entry.source.keys !== source.keys || entry.source.itemsByKey !== source.itemsByKey || entry.source.previewUrlOf !== source.previewUrlOf) {
          const map = new Map<string, string[]>();
          for (const key of source.keys) {
            const picture = source.previewUrlOf(source.itemsByKey.get(key));
            if (!picture) continue;
            const keys = map.get(picture);
            if (keys) keys.push(key);
            else map.set(picture, [key]);
          }
          entry = { source, map };
          keysByPictureRef.current = entry;
        }
        onChange(entry.map.get(url) ?? []);
      }),
    [],
  );

  const toggleTaskCard = useStableCallback(handleToggleTaskDone);
  const toggleSelectTask = useStableCallback((task: TaskWithTags) => {
    const item = itemsByKey.get(itemKey('task', task.id));
    if (item) handleToggleSelect(item);
  });
  const openJotCard = useStableCallback((jot: SelfMessage) => {
    if (selectionMode) toggleItemSelection(`jot:${jot.id}`);
    else navigate(timelineJotPath(jot.id));
  });
  const activateNoteCard = useStableCallback((note: NoteWithTags) => {
    if (selectionMode) toggleSelectNote(note.id);
    else handleOpenNote(note);
  });

  const isLinkPinned = pinsApi.isPinned;
  const renderMemoryCard = useCallback(
    (key: string) => {
      const isSelected = selectedKeySet.has(key);
      const label = labelFor(key);
      if (key.startsWith('jot:')) {
        const jot = mcJotsById.get(key.slice(4));
        return jot ? (
          <JotMemoryCard jot={jot} label={label} onActivate={openJotCard} selected={isSelected} selectionMode={selectionMode} />
        ) : null;
      }
      const item = itemsByKey.get(key);
      if (!item) return null;
      if (item.type === 'link') {
        return (
          <LinkMemoryCard
            link={item.link}
            label={label}
            withPicture={Boolean(cardPicture(item.link)) && !brokenPreviews.has(item.id)}
            onActivate={activateLink}
            onImageError={previewBroken}
            onRemove={removeLinkCard}
            selected={isSelected}
            selectionMode={selectionMode}
            pinned={isLinkPinned(item.link.id)}
            inBuilderDeck={builderOpen && builderLinkIds.has(item.link.id)}
            onToggleBuilderDeck={builderOpen ? toggleLinkInBuilder : undefined}
            onAddToDeck={handleCardAddToDeck}
            onBackgroundOpen={handleCardBackgroundOpen}
            onCopyLink={handleCardCopyLink}
          />
        );
      }
      if (item.type === 'note') {
        return (
          <NoteMemoryCard note={item.note} label={label} onActivate={activateNoteCard} selected={isSelected} selectionMode={selectionMode} />
        );
      }
      return (
        <TaskMemoryCard
          task={item.task}
          label={label}
          onToggleDone={toggleTaskCard}
          onActivate={selectionMode ? toggleSelectTask : undefined}
          selected={isSelected}
          selectionMode={selectionMode}
        />
      );
    },
    [
      activateLink,
      activateNoteCard,
      brokenPreviews,
      builderLinkIds,
      builderOpen,
      handleCardAddToDeck,
      handleCardBackgroundOpen,
      handleCardCopyLink,
      isLinkPinned,
      itemsByKey,
      labelFor,
      mcJotsById,
      openJotCard,
      previewBroken,
      removeLinkCard,
      selectedKeySet,
      selectionMode,
      toggleLinkInBuilder,
      toggleSelectTask,
      toggleTaskCard,
    ],
  );

  const resetView = useCallback(() => {
    updateParams((params) => {
      [SORT_PARAM, VIEW_PARAM].forEach((key) => params.delete(key));
    });
    storeView(defaultView());
  }, [updateParams]);

  const mcViewCustomised = !sameSort(sort, SORT_OPTIONS[0]) || chosenView !== defaultView();

  // “/” puts the cursor in the save/search field
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      fieldRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const mcHeroName = activeView && activeView.id !== 'everything' ? activeView.name : 'Everything';

  /* ---------- Chips and facets ---------- */

  const deckById = useMemo(() => new Map(decks.map((deck) => [deck.id, deck])), [decks]);
  const queryNames = useMemo(
    () => ({
      deck: (value: string) => deckById.get(value)?.name,
      space: (id: string) => spaceById.get(id)?.name,
      tag: (id: string) => (tags ?? []).find((tag) => tag.id === id)?.name,
    }),
    [deckById, spaceById, tags],
  );
  const shownChipQuery = useMemo(
    () => ({ ...chipQuery, spaces: activeFilters.spaces, tagIds: activeFilters.tagIds }),
    [activeFilters.spaces, activeFilters.tagIds, chipQuery],
  );
  const chips = useMemo(() => queryChips(shownChipQuery, queryNames), [queryNames, shownChipQuery]);
  const facetSites = useMemo(() => topSites(allItems, 10), [allItems]);
  const facetDecks = useMemo(
    () => decksByRecent(decks).map((deck) => ({ id: deck.id, name: deck.name, color: deckColor(deck) })),
    [deckColor, decks],
  );
  const removeQueryChip = useCallback((chip: QueryChip) => setChipQuery(removeChip(chipQuery, chip)), [chipQuery, setChipQuery]);

  /* ---------- Decks (docs/decks.md): Save as deck (S), Add to deck (A), Open (O) ---------- */

  /** Save as deck is open: from the search as it is, or from the cards selected. */
  const [saveDeck, setSaveDeck] = useState<null | 'search' | 'selection'>(null);
  /** The Add to deck picker is open for these links. */
  const [pickFor, setPickFor] = useState<null | { linkIds: string[]; anchor: HTMLElement | null }>(null);
  const saveDeckButtonRef = useRef<HTMLButtonElement>(null);
  const selectionNewDeckRef = useRef<HTMLButtonElement>(null);
  const selectionAddRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef(itemsByKey);
  itemsRef.current = itemsByKey;
  /** The links among some item keys, in that order. */
  const linksAmong = useCallback(
    (keys: readonly string[]): LinkWithTag[] =>
      keys.flatMap((key) => {
        const item = itemsByKey.get(key);
        return item?.type === 'link' && !item.link.id.startsWith('temp-') ? [item.link] : [];
      }),
    [itemsByKey],
  );
  /** The selection's links in the order they're shown (any hidden by the filters after). */
  const selectedLinks = useMemo(() => {
    if (selectedItemKeys.length === 0) return NO_LINKS;
    const chosen = new Set(selectedItemKeys);
    const shown = displayOrder.filter((key) => chosen.has(key));
    const shownSet = new Set(shown);
    return linksAmong([...shown, ...selectedItemKeys.filter((key) => !shownSet.has(key))]);
  }, [displayOrder, linksAmong, selectedItemKeys]);
  // Open all (the View panel's footer, while searching) is the only reader: no walk over every card otherwise
  const shownLinks = useMemo(
    () => (viewPanelOpen && searching ? linksAmong(displayOrder) : NO_LINKS),
    [displayOrder, linksAmong, searching, viewPanelOpen],
  );
  const openLinks = useCallback(
    (links: LinkWithTag[], name: string) => openAll(links, { name, say: flash }),
    [flash],
  );
  // The hero's count: the same in every layout and on every device (core
  // stream/cardsCount.ts). Exact database totals when nothing is filtered.
  const { data: itemCounts } = useItemCounts();
  const mcPlain = mcJotsEligible && !searching;
  const mcShownCount = cardsCount({ plain: mcPlain, openItems: openItems.length, jots: mcJots.length, counts: itemCounts });
  // List and Table list done tasks and leave jots to the grid; say so when that changes the number
  const mcLayoutNote =
    view !== 'grid' && !arriving && (mcJots.length > 0 || doneTasks.length > 0)
      ? [
          mcJots.length > 0 ? `${numberFormat.format(mcJots.length)} ${mcJots.length === 1 ? 'jot shows' : 'jots show'} in Grid` : '',
          doneTasks.length > 0 ? `${numberFormat.format(doneTasks.length)} done task${doneTasks.length === 1 ? '' : 's'} are listed here` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : null;
  // While a search runs the note keeps its room (invisible), so the List doesn't jump as it comes and goes
  const lastLayoutNote = useRef<string | null>(null);
  // A search for links alone (posts, a site, an author) never has that note: no room is held for it
  const layoutNotePossible =
    liveQuery.kinds.length === 0 && liveQuery.authors.length === 0 && liveQuery.sources.length === 0 && liveQuery.sites.length === 0 && (liveQuery.types.length === 0 || liveQuery.types.includes('task'));
  if (mcLayoutNote) lastLayoutNote.current = mcLayoutNote;
  const heldLayoutNote = !mcLayoutNote && view !== 'grid' && gridSearch.trim() ? lastLayoutNote.current : null;
  const openLinkItem = expandedLinkId ? itemsByKey.get(itemKey('link', expandedLinkId)) : undefined;
  const openLink = openLinkItem?.type === 'link' ? openLinkItem.link : null;
  /** The decks the open card is in right now. */
  const openLinkDecks = useMemo(
    () =>
      openLink
        ? deckIndex.decksOf(itemKey('link', openLink.id)).flatMap((id) => {
            const deck = deckById.get(id);
            return deck ? [{ id, name: deck.name, color: deckColor(deck), to: deckPath(id) }] : [];
          })
        : [],
    [deckById, deckColor, deckIndex, openLink],
  );

  /** What Save as deck would fix in place when it doesn't follow the search: the links shown now. */
  const matchedLinks = useMemo(
    () => (saveDeck === 'search' ? linksAmong(filteredItems.map((item) => item.key)) : NO_LINKS),
    [filteredItems, linksAmong, saveDeck],
  );
  const saveDeckLinks = saveDeck === 'selection' ? selectedLinks : matchedLinks;
  /** A name to start from: the search's words, else the site most of them are from. */
  const saveDeckName = useMemo(() => {
    const fromSearch = saveDeck === 'search' ? suggestDeckName(liveQuery, queryNames) : null;
    if (fromSearch) return fromSearch;
    const counts = new Map<string, number>();
    saveDeckLinks.forEach((link) => {
      const host = getHostname(link.url).replace(/^www\./, '');
      if (host) counts.set(host, (counts.get(host) ?? 0) + 1);
    });
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] * 2 >= saveDeckLinks.length ? top[0] : 'New deck';
  }, [liveQuery, queryNames, saveDeck, saveDeckLinks]);

  const openSaveAsDeck = useStableCallback(() => {
    if (selectedItemKeys.length > 0) {
      if (selectedLinks.length === 0) flash('Only links go in a deck. Select some link cards first.');
      else setSaveDeck('selection');
    } else if (searching) setSaveDeck('search');
    else flash('Search or select some cards first, then press S.');
  });

  /** The card under the pointer, or the one with focus: what X, A and O act on. */
  const hoverKeyRef = useRef<string | null>(null);
  const pointedKey = useCallback(() => {
    const focused = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('[data-item-key]')?.dataset.itemKey;
    return focused ?? hoverKeyRef.current;
  }, []);

  const openDeckPicker = useStableCallback((anchor: HTMLElement | null = null) => {
    let linkIds = selectedLinks.map((link) => link.id);
    if (selectedItemKeys.length === 0) {
      const key = pointedKey();
      const item = key ? itemsByKey.get(key) : undefined;
      linkIds = item?.type === 'link' && !item.link.id.startsWith('temp-') ? [item.link.id] : [];
      if (linkIds.length === 0) return flash(key ? 'Only links go in a deck.' : 'Point at a card or select some, then press A.');
    } else if (linkIds.length === 0) return flash('Only links go in a deck. Select some link cards first.');
    setPickFor({ linkIds, anchor });
  });

  const copySelected = useStableCallback(async (format: 'links' | 'markdown') => {
    const text = selectedLinks.map((link) => (format === 'markdown' ? `- [${getLinkTitle(link).replace(/[[\]]/g, '')}](${link.url})` : link.url)).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${selectedLinks.length} link${selectedLinks.length === 1 ? '' : 's'}.`);
    } catch {
      flash('Couldn’t copy. Check the browser’s clipboard permission.');
    }
  });

  const shareSelected = useStableCallback(async () => {
    const text = selectedLinks.map((link) => link.url).join('\n');
    if (!navigator.share) return copySelected('links');
    try {
      await navigator.share(selectedLinks.length === 1 ? { url: selectedLinks[0].url, title: getLinkTitle(selectedLinks[0]) } : { text });
    } catch {
      // Put away: nothing to say
    }
  });

  // S saves as a deck, A adds to one, X selects the card pointed at, O opens
  // it and ⇧O opens every selected link; Esc clears the search once nothing
  // is selected (the selection's own Esc is above)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const editing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (editing || openNoteId || saveDeck || pickFor || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if (event.key === 'Escape') {
        if (selectionMode || !(searching || searchQuery)) return;
        event.preventDefault();
        clearSearch();
      } else if (key === 's' && !event.shiftKey) {
        event.preventDefault();
        openSaveAsDeck();
      } else if (key === 'a' && !event.shiftKey) {
        event.preventDefault();
        openDeckPicker(selectedItemKeys.length > 0 ? selectionAddRef.current : null);
      } else if (key === 'x' && !event.shiftKey) {
        const pointed = pointedKey();
        const item = pointed ? itemsByKey.get(pointed) : undefined;
        if (!item || isPendingItem(item)) return;
        event.preventDefault();
        if (!selectionMode) {
          setExpandedLinkId(null);
          setSelectionMode(true);
        }
        toggleItemSelection(item.key);
        selectionAnchorRef.current = item.key;
      } else if (key === 'o') {
        if (event.shiftKey) {
          if (selectedLinks.length === 0) return;
          event.preventDefault();
          openAll(selectedLinks, { name: `${selectedLinks.length} selected`, say: flash });
          return;
        }
        const pointed = pointedKey();
        const item = pointed ? itemsByKey.get(pointed) : undefined;
        if (!item) return;
        event.preventDefault();
        if (item.type === 'link') openUrlInBackgroundTab(item.link.url);
        else if (item.type === 'note') openNote(item.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    clearSearch,
    flash,
    itemsByKey,
    openDeckPicker,
    openNote,
    openNoteId,
    openSaveAsDeck,
    pickFor,
    pointedKey,
    saveDeck,
    searchQuery,
    searching,
    selectedItemKeys.length,
    selectedLinks,
    selectionMode,
    setExpandedLinkId,
    setSelectionMode,
    toggleItemSelection,
  ]);

  // The card under the pointer (for X, A, O), and a long press to start
  // selecting on a phone
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const keyAt = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-item-key]')?.dataset.itemKey ?? null;
    const onOver = (event: MouseEvent) => {
      hoverKeyRef.current = keyAt(event.target);
    };
    let press: ReturnType<typeof setTimeout> | null = null;
    let pressed = false;
    const cancel = () => {
      if (press) clearTimeout(press);
      press = null;
    };
    const onTouchStart = (event: TouchEvent) => {
      cancel();
      pressed = false;
      const key = keyAt(event.target);
      if (!key || event.touches.length !== 1 || !(event.target as HTMLElement).closest('.memex-stream-body:not(.is-timeline)')) return;
      press = setTimeout(() => {
        press = null;
        if (document.documentElement.classList.contains('is-item-dragging')) return;
        const item = itemsRef.current.get(key);
        if (!item || isPendingItem(item)) return;
        pressed = true;
        const state = useAppStore.getState();
        if (!state.selectionMode) setSelectionMode(true);
        if (!state.selectedItemKeys.includes(key)) toggleItemSelection(key);
        selectionAnchorRef.current = key;
        navigator.vibrate?.(8);
      }, 480);
    };
    // The tap that ends a long press isn't a tap on the card
    const onClick = (event: MouseEvent) => {
      if (!pressed) return;
      pressed = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onContext = (event: Event) => {
      if (pressed || press) event.preventDefault();
    };
    page.addEventListener('mouseover', onOver);
    page.addEventListener('touchstart', onTouchStart, { passive: true });
    page.addEventListener('touchmove', cancel, { passive: true });
    page.addEventListener('touchend', cancel);
    page.addEventListener('touchcancel', cancel);
    page.addEventListener('click', onClick, true);
    page.addEventListener('contextmenu', onContext);
    return () => {
      cancel();
      page.removeEventListener('mouseover', onOver);
      page.removeEventListener('touchstart', onTouchStart);
      page.removeEventListener('touchmove', cancel);
      page.removeEventListener('touchend', cancel);
      page.removeEventListener('touchcancel', cancel);
      page.removeEventListener('click', onClick, true);
      page.removeEventListener('contextmenu', onContext);
    };
  }, [setSelectionMode, toggleItemSelection]);

  // The Timeline has no selection (jots can't go in a deck): leaving the
  // other layouts ends one
  useEffect(() => {
    if (view === 'timeline' && selectionMode) exitSelection();
  }, [exitSelection, selectionMode, view]);

  /** The Timeline's own count (it reads the Journal's entries itself). */
  const [timelineCount, setTimelineCount] = useState<number | undefined>(undefined);

  /** The field's keys: Enter and space stack operators as chips; Backspace takes the last chip; Esc clears. */
  const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const atEnd = input.selectionStart === searchQuery.length && input.selectionEnd === searchQuery.length;
    if (event.key === 'Enter') {
      // Holding Enter down doesn't reopen the sheet it just closed
      if (event.repeat) return event.preventDefault();
      const typed = parseQueryText(searchQuery);
      if (!hasOpenQuote(searchQuery) && hasOperators(typed) && (EXPLICIT_OPERATOR.test(searchQuery) || typed.words.length === 0)) {
        event.preventDefault();
        stackOperators(false);
      }
    } else if (event.key === ' ' && atEnd && !hasOpenQuote(searchQuery) && LAST_TOKEN_OPERATOR.test(searchQuery) && hasOperators(parseQueryText(searchQuery))) {
      event.preventDefault();
      stackOperators(true);
    } else if (event.key === 'Backspace' && searchQuery === '' && chips.length > 0) {
      event.preventDefault();
      removeQueryChip(chips[chips.length - 1]);
    } else if (event.key === 'Escape') {
      if (selectionMode) {
        event.preventDefault();
        exitSelection();
      } else if (searchQuery) {
        event.preventDefault();
        typedWordsRef.current = '';
        setSearchQuery('');
      } else if (chips.length > 0) {
        event.preventDefault();
        clearSearch();
      } else input.blur();
    }
  };


  const renderCardsPage = () => {
    const emptyLibrary = loadState === 'ready' && allItems.length === 0 && (allJots?.length ?? 0) === 0;
    let body: ReactNode;
    if (view === 'timeline') {
      body = (
        <TimelineView
          filtered={searching}
          itemsByKey={itemsByKey}
          itemTest={itemTest}
          jotTest={jotTest}
          flash={flash}
          dismiss={dismissToast}
          onCount={setTimelineCount}
          onClear={clearSearch}
          onAddToDeck={handleCardAddToDeck}
          onBackgroundOpen={handleCardBackgroundOpen}
          onCopyLink={handleCardCopyLink}
        />
      );
    } else if (loadState === 'failed') {
      body = (
        <EmptySlot
          color="var(--mc-coral)"
          glyph={<AlertTriangle />}
          title="Your cards didn’t load"
          body="Check your connection, then try again. Nothing you saved is lost."
          action={
            <button type="button" className="mc-btn is-primary" onClick={() => void refetchLibrary()}>
              Try again
            </button>
          }
        />
      );
    } else if (arriving || (itemsPending && nothingToShow)) {
      body = <CardsSkeleton view={view} minColumnWidth={gridMinColumn(density, phone)} compact={density === 'compact'} />;
    } else if (emptyLibrary) {
      body = (
        <EmptySlot
          color="var(--mc-blue)"
          glyph={<Plus />}
          title="Your first card goes here"
          body="Paste a link or write a thought in the field above, then press Enter."
          action={
            <button type="button" className="mc-btn is-primary" onClick={() => captureRef.current?.open(searchQuery)}>
              Save something
            </button>
          }
        />
      );
    } else if ((view === 'grid' ? mcGridKeys.length === 0 : filteredItems.length === 0)) {
      body = (
        <EmptySlot
          className="is-search"
          glyph={<Search />}
          title={rawInput ? `Nothing matches “${rawInput}”` : searching ? 'Nothing matches' : 'All clear'}
          body={
            rawInput
              ? 'Press Enter to save it as a card instead.'
              : searching
                ? 'No card fits these chips. Take one off, or clear them.'
                : 'Nothing open. Everything left is done.'
          }
          action={
            rawInput ? (
              <div className="mc-empty-actions">
                <button type="button" className="mc-btn is-primary mc-save-typed" onClick={saveTyped}>
                  {typedIsLink ? 'Save this link' : 'Save as a jot'}
                </button>
                <button type="button" className="mc-btn is-quiet" onClick={clearSearch}>
                  Clear search
                </button>
              </div>
            ) : searching ? (
              <button type="button" className="mc-btn is-quiet" onClick={clearSearch}>
                Show everything
              </button>
            ) : undefined
          }
        />
      );
    } else if (view === 'table') {
      body = (
        <div className="mc-table-wrap">
          <LibraryTable
            items={filteredItems}
            shown={rowsShown}
            onShowAtLeast={showRows}
            columns={columns}
            sort={sort}
            onSort={sortBy}
            spacesOf={tableSpacesOf}
            selectionMode={selectionMode}
            selectedKeys={selectedKeySet}
            onToggleSelect={handleTableToggleSelect}
            onSelectAll={handleTableSelectAll}
            onClearSelection={handleTableClearSelection}
            expandedLinkId={null}
            renderExpanded={() => null}
            onOpenLinkDetails={handleOpenLinkDetails}
            onOpenUrl={handleOpenLink}
            onOpenNote={handleOpenNote}
            onToggleTaskDone={handleToggleTaskDone}
            onDelete={handleTableDelete}
            brokenPreviews={brokenPreviews}
            onPreviewError={markPreviewBroken}
          />
          <div ref={rowsEndRef} aria-hidden="true" />
        </div>
      );
    } else if (view === 'list') {
      let left = rowsShown;
      body = (
        <div className="memex-list mc-list">
          {listGroups.map((group) => {
            const rows = group.items.slice(0, left);
            left -= rows.length;
            return rows.length === 0 ? null : (
              <section key={group.label} className="memex-list-group" aria-label={group.label}>
                <h2 className="memex-list-label">
                  {group.label}
                  <span className="memex-list-count">{group.items.length}</span>
                </h2>
                <div className="memex-list-rows">{rows.map(renderRow)}</div>
              </section>
            );
          })}
          <div ref={rowsEndRef} aria-hidden="true" />
        </div>
      );
    } else {
      body = (
        <MasonryLayout
          className="mc-grid"
          items={mcMasonryItems}
          renderItem={renderMemoryCard}
          estimateHeight={mcEstimate}
          sizeToken={mcSizeToken}
          isPending={isCardPending}
          subscribeEstimates={subscribeEstimates}
          onPrefetch={prefetchCards}
          scrollKey={`mc|${gridQueryKey}`}
          restoreOnKeyChange={navigationType === 'POP'}
          onLayout={onGridLayout}
          minColumnWidth={gridMinColumn(density, phone)}
          measureScope={density === 'compact' ? 'compact' : 'cozy'}
        />
      );
    }

    return (
      <div ref={pageRef} className={`mc-page mc-cards-page mc-ev-page is-${openNoteItem ? 'note' : view} mc-density-${density}${workMode ? ' is-work' : ''}${selectionMode ? ' has-selection-bar' : ''}${builderOpen ? ' has-builder' : ''}${readShown ? ' is-reading' : ''}`}>
        {openNoteItem ? (
          <NoteEditor
            note={openNoteItem}
            backLabel={mcHeroName}
            onBack={closeNote}
            onSave={updateNote}
            onDelete={handleDeleteNote}
          />
        ) : (
          <>
            <h1 className="mc-sr-only" tabIndex={-1}>
              {mcHeroName}
            </h1>
            <EverythingBar
              load={linkLoadShown}
              fieldRef={fieldRef}
              value={searchQuery}
              onChange={setSearchQuery}
              onKeyDown={onFieldKeyDown}
              onSubmit={() => captureRef.current?.open(searchQuery)}
              onPasteSave={saveClipboard}
              count={readShown ? (loadState === 'ready' ? readCount : undefined) : view === 'timeline' ? timelineCount : loadState === 'ready' && !arriving ? mcShownCount : undefined}
              noun={readShown ? ['to read', 'to read'] : view === 'timeline' ? ['entry', 'entries'] : ['card', 'cards']}
              sort={sort}
              onSort={setSort}
              fixedOrder={view === 'timeline' || readShown}
              chips={chips}
              onRemoveChip={removeQueryChip}
              onClear={clearSearch}
              query={shownChipQuery}
              onQuery={setChipQuery}
              sites={facetSites}
              decks={facetDecks}
              saveDeckRef={saveDeckButtonRef}
              onSaveAsDeck={openSaveAsDeck}
              canSaveDeck={searching || selectedLinks.length > 0}
              builderOpen={builderOpen}
              onToggleBuilder={toggleBuilder}
              justSaved={justSaved}
              tools={
                <>
                  <DensityButton density={density} onChange={setDeviceDensity} />
                  <button
                    ref={viewButtonRef}
                    type="button"
                    className="mc-rb"
                    aria-label="View options"
                    aria-haspopup="dialog"
                    aria-expanded={viewPanelOpen}
                    onClick={() => setViewPanelOpen((open) => !open)}
                  >
                    <MoreHorizontal aria-hidden="true" />
                    {mcViewCustomised && <span className="mc-dot-badge" aria-hidden="true" />}
                  </button>
                </>
              }
            />
            <ViewPanel
              open={viewPanelOpen}
              onClose={() => setViewPanelOpen(false)}
              anchor={viewButtonRef.current}
              layout={view}
              onLayout={(next) => {
                // Dense is the List: choosing the grid again brings the cards back
                if (next === 'grid' && density === 'dense') setDeviceDensity('compact');
                setView(next);
              }}
              sort={sort}
              onSort={setSort}
              tabs={viewTabs}
              activeViewId={activeView?.id ?? null}
              onOpenView={handleOpenView}
              canSave={!activeView}
              suggestedName={suggestedViewName}
              onSave={handleSaveView}
              canUpdate={canUpdateView}
              onUpdate={handleUpdateView}
              onRename={handleRenameView}
              onDelete={handleDeleteView}
              onReset={resetView}
              canReset={mcViewCustomised}
              density={density}
              onDensity={setDeviceDensity}
              hideTable={phone}
              footer={
                <>
                  {searching && shownLinks.length > 0 && view !== 'timeline' && (
                    <button
                      type="button"
                      className="mc-btn is-small"
                      onClick={() => {
                        setViewPanelOpen(false);
                        openLinks(shownLinks, mcHeroName);
                      }}
                    >
                      Open all {shownLinks.length}
                    </button>
                  )}
                  {view !== 'timeline' && (
                    <button
                      type="button"
                      className="mc-btn is-small"
                      onClick={() => {
                        setViewPanelOpen(false);
                        if (selectionMode) exitSelection();
                        else handleToggleSelectionMode();
                      }}
                    >
                      {selectionMode ? 'Stop selecting' : 'Select cards'}
                    </button>
                  )}
                </>
              }
            />

            {view !== 'timeline' && !readShown &&
              (mcLayoutNote ? (
                <p className="mc-lab mc-layout-note">{mcLayoutNote}.</p>
              ) : (
                // Its room, until the counts are in (two lines on a phone)
                (arriving && view !== 'grid' && layoutNotePossible && (
                  <p className="mc-lab mc-layout-note is-arriving" aria-hidden="true">
                    00 jots show in Grid · 00 done tasks are listed here.
                  </p>
                )) ||
                (heldLayoutNote && (
                  <p className="mc-lab mc-layout-note is-arriving" aria-hidden="true">
                    {heldLayoutNote}.
                  </p>
                ))
              ))}
            <div className={`mc-ev-workspace${builderOpen && !phone ? ' has-builder' : ''}`}>
              {readShown ? (
                <div className="memex-stream-body mc-stream hg-read-canvas">
                  {loadState === 'loading' ? (
                    <ToReadSkeleton density={density} />
                  ) : (
                    <ToReadView
                      links={filteredLinks}
                      allCount={toRead.count}
                      searching={searching}
                      density={density}
                      onDetails={handleOpenLinkDetails}
                      flash={flash}
                      dismiss={dismissToast}
                    />
                  )}
                </div>
              ) : (
                <div key={view} ref={streamBodyRef} className={`memex-stream-body mc-stream hg-eink is-${view}`}>
                  {body}
                </div>
              )}
              {builderOpen && !phone && (
                <DeckBuilderPanel
                  phone={false}
                  decks={decks}
                  activeDeck={activeBuilderDeck}
                  contents={activeBuilderContents}
                  rows={deckRows}
                  colorOf={deckColor}
                  onSelectDeck={selectBuilderDeck}
                  onClose={toggleBuilder}
                  onOpenLink={handleOpenLinkDetails}
                  flash={flash}
                  dismiss={dismissToast}
                />
              )}
            </div>
            {builderOpen && phone && (
              <DeckBuilderPanel
                phone
                decks={decks}
                activeDeck={activeBuilderDeck}
                contents={activeBuilderContents}
                rows={deckRows}
                colorOf={deckColor}
                onSelectDeck={selectBuilderDeck}
                onClose={toggleBuilder}
                onOpenLink={handleOpenLinkDetails}
                flash={flash}
                dismiss={dismissToast}
              />
            )}
          </>
        )}

        <CaptureSheet
          ref={captureRef}
          onClose={closeCapture}
          onSaved={afterCapture}
          spaces={profiles ?? NO_SPACES}
          hideSpaces
          defaultSpaceId={null}
          onFeedback={flash}
        />
        <OpenCardSheet
          link={openLink}
          onClose={() => setExpandedLinkId(null)}
          isPinned={expandedIsPinned}
          onTogglePin={handleTogglePin}
          onOpen={() => openLink && handleOpenLink(openLink)}
          onRescrape={handleRescrape}
          onDelete={() => openLink && handleDeleteLink(openLink)}
          decks={openLinkDecks}
          decksReady={decksSettled}
          onFeedback={flash}
          onAddToDeck={() => openLink && setPickFor({ linkIds: [openLink.id], anchor: null })}
        />
        <SaveAsDeck
          open={saveDeck !== null}
          onClose={() => setSaveDeck(null)}
          anchor={saveDeck === 'selection' ? selectionNewDeckRef.current : saveDeckButtonRef.current}
          mode={saveDeck ?? 'search'}
          query={liveQuery}
          count={saveDeck === 'selection' ? selectedLinks.length : filteredItems.length}
          links={saveDeckLinks}
          suggestedName={saveDeckName}
          flash={flash}
          dismiss={dismissToast}
          onMade={saveDeck === 'selection' ? exitSelection : undefined}
        />
        <DeckPicker
          open={pickFor !== null}
          onClose={() => setPickFor(null)}
          anchor={pickFor?.anchor ?? null}
          linkIds={pickFor?.linkIds ?? []}
          flash={flash}
          dismiss={dismissToast}
          onAdded={selectionMode ? exitSelection : undefined}
        />

        {selectionMode && (
          <CardsSelectionBar
            count={selectedItemKeys.length}
            hiddenCount={hiddenSelectedCount}
            linkCount={selectedLinks.length}
            newDeckRef={selectionNewDeckRef}
            addRef={selectionAddRef}
            onNewDeck={openSaveAsDeck}
            onAddToDeck={() => openDeckPicker(selectionAddRef.current)}
            onOpenAll={() => openLinks(selectedLinks, `${selectedLinks.length} selected`)}
            onToRead={() => {
              // Only the ones not on it yet, so Undo takes off just what this added
              const added = selectedLinks.filter((link) => !isOnToRead(link)).map((link) => ({ id: link.id, before: toReadSnapshot(link) }));
              exitSelection();
              if (!added.length) {
                flash('Already on To-Read.');
                return;
              }
              added.forEach(({ id }) => addToRead(id));
              cue('confirm');
              flash(`Added ${added.length} to To-Read.`, {
                label: 'Undo',
                onClick: () => {
                  added.forEach(({ id, before }) => restoreToRead(id, before));
                  dismissToast();
                },
              });
            }}
            onCopy={copySelected}
            onShare={phone ? shareSelected : undefined}
            onDelete={handleBulkDelete}
            onExit={exitSelection}
          />
        )}

        {toast !== null && (
          <FeedbackToast message={toast.message} phase={toast.phase} action={toast.action} onAnimationEnd={handleAnimationEnd} />
        )}
      </div>
    );
  };

  return renderCardsPage();
};

export default StreamPage;
