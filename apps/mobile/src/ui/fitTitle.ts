/*
 * The size a title is set at so a long name fits two lines: a space named
 * with a sentence would otherwise fill the screen or lose most of itself to
 * “…”. Short names keep the size they had. Worked out from the letters
 * rather than measured, so a title is right from its first frame (and
 * adjustsFontSizeToFit keeps the big size's line height).
 */

const STEPS = [40, 36, 32, 28, 24];
/** A typical Nunito Black letter, as a share of the font size (a space or two is slack). */
const LETTER = 0.57;
/** Space names in these scripts run about a full square per letter. */
const WIDE = /[ᄀ-ᇿ⺀-鿿가-힯＀-￯]/g;

const lengthOf = (text: string) => text.length + (text.match(WIDE)?.length ?? 0) * (1 / LETTER - 1);

/** Lines `text` takes at `size` in `width`; Infinity when a word doesn't fit on one. */
const linesAt = (text: string, size: number, width: number): number => {
  const perLine = width / (size * LETTER);
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/)) {
    const length = lengthOf(word);
    if (length > perLine) return Infinity;
    if (used && used + 1 + length > perLine) {
      lines += 1;
      used = length;
    } else used += (used ? 1 : 0) + length;
  }
  return lines;
};

export const fitTitle = (text: string, width: number, own: number): { fontSize: number; lineHeight: number; letterSpacing: number } => {
  const sizes = [own, ...STEPS.filter((size) => size < own)];
  const fontSize = sizes.find((size) => linesAt(text.trim(), size, width) <= 2) ?? sizes[sizes.length - 1];
  return { fontSize, lineHeight: Math.round(fontSize * 1.1), letterSpacing: -0.015 * fontSize };
};
