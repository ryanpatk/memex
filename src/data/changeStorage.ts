import { filingKey, getUrlTitle, type Change, type ChangeStorage } from '@memex/core';
import { QUERY_CACHE_KEY } from './queryClient';

/*
 * Where changes wait in this browser until the server has them: one storage
 * entry each, marked with the tab that made it. A tab sends its own, and takes
 * in what another left behind once that one is gone. (Two tabs sending the
 * same edit could land it after a newer one.) Each tab holds a Web Lock while
 * it lives, so the others can tell, and are told when it goes: closing it,
 * or reloading, which leaves the old page's lock a moment after the new one starts.
 */

const PREFIX = 'memex.change:';
/** Before 2026-12-11's second release, only links were kept here. */
const OLD_LINK_PREFIX = 'memex.link-save:';
const TAB_LOCK = 'memex.tab:';

const inBrowser = typeof window !== 'undefined';
const tab = inBrowser ? crypto.randomUUID() : '';

// Held while this tab lives, so others can tell
if (inBrowser && navigator.locks) void navigator.locks.request(TAB_LOCK + tab, () => new Promise(() => {})).catch(() => {});

/** The other tabs open now; empty where the browser can't say. */
const otherTabs = async (): Promise<Set<string>> => {
  if (!navigator.locks) return new Set();
  const { held } = await navigator.locks.query();
  return new Set((held ?? []).flatMap(({ name }) => (name?.startsWith(TAB_LOCK) ? [name.slice(TAB_LOCK.length)] : [])).filter((id) => id !== tab));
};

/** Called when another tab that had changes waiting has gone. */
export const onAbandoned: { run: () => void } = { run: () => {} };

const waitingFor = new Set<string>();
const tellWhenGone = (other: string) => {
  if (waitingFor.has(other)) return;
  waitingFor.add(other);
  void navigator.locks
    .request(TAB_LOCK + other, () => {})
    .then(() => {
      waitingFor.delete(other);
      onAbandoned.run();
    })
    .catch(() => {});
};

export const keysWith = (prefix: string) => {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
};

export const parse = <T>(value: string | null): T | null => {
  try {
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
};

/** A change matters more than anything else in localStorage: if it's full, the old cached lists go (localCache.ts keeps them in IndexedDB now). */
export const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    try {
      localStorage.removeItem(QUERY_CACHE_KEY);
      localStorage.setItem(key, value);
    } catch (error) {
      console.error('Couldn’t keep a change on this device:', error);
    }
  }
};

interface OldLinkSave {
  id: string;
  owner: string | null;
  queuedAt: string;
  draft: { kind: string; url: string; spaces: { id: string }[] };
}

/** Links saved by the release before, not sent yet. */
const oldLinks = (): Change[] =>
  keysWith(OLD_LINK_PREFIX).flatMap((key) => {
    const old = parse<OldLinkSave>(localStorage.getItem(key));
    localStorage.removeItem(key);
    if (!old?.id || old.draft?.kind !== 'link') return [];
    const made = { owner: old.owner, attempts: 0, status: 'waiting' as const, nextAttemptAt: 0, lastError: null, kind: 'create' as const };
    const at = (ms: number) => new Date(Date.parse(old.queuedAt) + ms).toISOString();
    const row = { id: old.id, url: old.draft.url, title: getUrlTitle(old.draft.url), captured_by: 'app', captured_client: 'memex-web', created_at: old.queuedAt, updated_at: old.queuedAt, user_id: '', project_id: '', order_index: 0 };
    const all: Change[] = [
      { ...made, id: crypto.randomUUID(), table: 'links', key: old.id, fields: row, at: at(0) },
      ...old.draft.spaces.map((space, i) => ({
        ...made,
        id: crypto.randomUUID(),
        table: 'spaceLinks' as const,
        key: filingKey(space.id, old.id),
        fields: { profile_id: space.id, link_id: old.id },
        at: at(i + 1),
      })),
    ];
    all.forEach((change) => changeStorage.put(change));
    return all;
  });

export const changeStorage: ChangeStorage = {
  async load() {
    if (!inBrowser) return [];
    const others = await otherTabs();
    const old = oldLinks();
    return keysWith(PREFIX)
      .flatMap((key) => {
        const entry = parse<{ tab: string; change: Change }>(localStorage.getItem(key));
        if (!entry?.change?.id) return [];
        if (!others.has(entry.tab)) return [entry.change];
        tellWhenGone(entry.tab);
        return [];
      })
      .filter((change) => !old.some((o) => o.id === change.id))
      .concat(old);
  },
  put(change) {
    if (inBrowser) keep(PREFIX + change.id, JSON.stringify({ tab, change }));
  },
  remove(id) {
    if (inBrowser) localStorage.removeItem(PREFIX + id);
  },
};
