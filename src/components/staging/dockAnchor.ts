/**
 * Keeping your place while the Staging Tray docks (docs/staging-tray.md):
 * the grid narrows (or widens) by the tray's width and lays out other columns,
 * so the card at the top of the screen would land somewhere else. Before the
 * change we note that card and how far below the screen's top it sat; after
 * the new layout we scroll by whatever brings it back there.
 */

export interface DockAnchor {
  key: string;
  /** The card's top less the screen's top, in the grid's coordinates. */
  delta: number;
}

/**
 * The card to keep in place: the first one whose top is at or below the top
 * of the screen (`viewTop`, in the grid's coordinates), else the lowest one.
 * None when the grid is scrolled to its top: it stays at the top.
 */
export const pickDockAnchor = (keys: readonly string[], ys: ArrayLike<number>, viewTop: number): DockAnchor | null => {
  if (viewTop <= 0 || keys.length === 0) return null;
  let best = -1;
  let lowest = -1;
  for (let index = 0; index < keys.length; index += 1) {
    const y = ys[index];
    if (lowest < 0 || y > ys[lowest]) lowest = index;
    if (y >= viewTop - 0.5 && (best < 0 || y < ys[best])) best = index;
  }
  const at = best >= 0 ? best : lowest;
  return { key: keys[at], delta: ys[at] - viewTop };
};

/** How far to scroll so the anchored card sits where it was (0 when it's gone or already there). */
export const dockAnchorShift = (anchor: DockAnchor, keys: readonly string[], ys: ArrayLike<number>, viewTop: number): number => {
  const index = keys.indexOf(anchor.key);
  if (index < 0) return 0;
  const shift = ys[index] - viewTop - anchor.delta;
  return Math.abs(shift) < 1 ? 0 : shift;
};
