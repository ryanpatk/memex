import type { Deck, DeckLink } from '../types';
import type { MemoryData } from './repository';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const INVENTED_DECKS: readonly { name: string; color: string | null }[] = [
  { name: 'Editorial typography', color: '#4572d6' },
  { name: 'Swiss grids & posters', color: '#d9534f' },
  { name: 'Warm minimal interiors', color: '#e79c45' },
  { name: 'Ceramic tableware', color: '#4f9a74' },
  { name: 'Hardware interfaces', color: '#8465c9' },
  { name: 'Book cover systems', color: '#c45b8f' },
  { name: 'Industrial lighting', color: '#5897a6' },
  { name: 'Packaging craft', color: '#d47f3f' },
  { name: 'Architectural concrete', color: null },
  { name: 'Micro-interactions', color: '#4572d6' },
  { name: 'Exhibition signage', color: '#d9534f' },
  { name: 'Natural stone surfaces', color: '#e79c45' },
  { name: 'Mono & tabular type', color: '#4f9a74' },
  { name: 'Japanese joinery refs', color: '#8465c9' },
  { name: 'Color theory notes', color: '#c45b8f' },
  { name: 'Print magazines', color: '#5897a6' },
  { name: 'Kitchen hardware', color: '#d47f3f' },
  { name: 'Motion studies', color: '#4572d6' },
  { name: 'Garden pathways', color: '#4f9a74' },
  { name: 'Iconography sets', color: '#8465c9' },
  { name: 'Data visualization', color: '#5897a6' },
  { name: 'Studio desk setups', color: '#e79c45' },
  { name: 'Vintage camera dials', color: '#c45b8f' },
];

/**
 * Pads demo data to `target` decks (default 29: the 6 base decks + 23 invented
 * design-reference decks) for testing and screenshots with many decks.
 */
export function withManyDecks(base: MemoryData, target = 29, now: Date = new Date()): MemoryData {
  const existing = base.decks ?? [];
  const need = Math.max(0, target - existing.length);
  if (need === 0) return base;

  const nowMs = now.getTime();
  const ago = (ms: number) => new Date(nowMs - ms).toISOString();
  const userId = base.user.id;
  const linkIds = base.links.map((l) => l.id);

  const extraDecks: Deck[] = [];
  const extraDeckLinks: DeckLink[] = [];
  for (let i = 0; i < need; i += 1) {
    const spec = INVENTED_DECKS[i % INVENTED_DECKS.length];
    const suffix = i >= INVENTED_DECKS.length ? ` ${Math.floor(i / INVENTED_DECKS.length) + 1}` : '';
    const id = `dk-many-${String(i + 1).padStart(2, '0')}`;
    const created = ago((15 + i) * DAY);
    const opened = i < 18 ? ago((i + 1) * 4 * HOUR) : null;
    extraDecks.push({
      id,
      user_id: userId,
      name: `${spec.name}${suffix}`,
      space_id: null,
      kind: 'manual',
      query: null,
      color: spec.color,
      layout: {},
      position: existing.length + i + 1,
      last_opened_at: opened,
      created_at: created,
      updated_at: created,
    });
    if (linkIds.length > 0) {
      const count = 2 + (i % 4);
      for (let j = 0; j < count; j += 1) {
        const linkId = linkIds[(i * 3 + j) % linkIds.length];
        extraDeckLinks.push({
          id: `dl-${id}-${linkId}`,
          user_id: userId,
          deck_id: id,
          link_id: linkId,
          position: j + 1,
          hidden: false,
          section: null,
          created_at: ago((14 + i) * DAY - j * HOUR),
        });
      }
    }
  }

  return {
    ...base,
    decks: [...existing, ...extraDecks],
    deckLinks: [...(base.deckLinks ?? []), ...extraDeckLinks],
  };
}
