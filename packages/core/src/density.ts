/*
 * Density (Milestone 1, docs/decks.md → Density): how much fits on screen.
 *
 *   cozy     today's Memory Cards: big cards, the full label strip
 *   compact  a smaller grid: a small picture or favicon block, a two-line
 *            title, the host, a thin space-colour edge
 *   dense    the List layout tightened to ~34px rows
 *
 * Compact and Dense are "work mode": the whimsy recedes (no drop animation,
 * no cue sounds, no hover lift or press travel, smaller radius and type).
 * Cozy is the look as it was.
 *
 * Stored per device (the app's localStorage), with an optional override in a
 * saved view's definition and a deck's layout; both read forgivingly here.
 */

export type Density = 'cozy' | 'compact' | 'dense';
export const DENSITIES: readonly Density[] = ['cozy', 'compact', 'dense'];

export const DENSITY_LABELS: Record<Density, string> = { cozy: 'Cozy', compact: 'Compact', dense: 'Dense' };

export const isDensity = (value: unknown): value is Density =>
  typeof value === 'string' && (DENSITIES as readonly string[]).includes(value);

/** A stored value, or `fallback` when it isn't one. */
export const parseDensity = (value: unknown, fallback: Density): Density => (isDensity(value) ? value : fallback);

/** Work mode: the calm, information-first look of Compact and Dense. */
export const isWorkMode = (density: Density): boolean => density !== 'cozy';

/**
 * The default on a device with no choice stored: Compact, on a phone and on
 * anything wider (Milestone A; a phone used to start at Cozy). A deck with
 * no density of its own starts Dense on a desktop, Compact on a phone.
 */
export const defaultDensity = (): Density => 'compact';
export const defaultDeckDensity = (phone: boolean): Density => (phone ? 'compact' : 'dense');

/** The next density, for the keyboard shortcut (cozy → compact → dense → cozy). */
export const nextDensity = (density: Density): Density => DENSITIES[(DENSITIES.indexOf(density) + 1) % DENSITIES.length];

/** Grid column widths: Compact fits two columns on a phone and more on a desktop. */
export const GRID_MIN_COLUMN: Record<Exclude<Density, 'dense'>, { phone: number; wide: number }> = {
  cozy: { phone: 340, wide: 340 },
  compact: { phone: 150, wide: 220 },
};

/**
 * The grid's minimum column width for a density on this device: the one
 * number Everything's grid and its loading placeholder both use, so the
 * placeholder has the columns the cards arrive in. Compact has its own;
 * anything else lays out as Cozy.
 */
export const gridMinColumn = (density: Density, phone: boolean): number =>
  density === 'compact' ? GRID_MIN_COLUMN.compact[phone ? 'phone' : 'wide'] : GRID_MIN_COLUMN.cozy.wide;
