/*
 * Memory card heights from their text, for cards the virtualized grid hasn't
 * measured yet (Memory Cards look). Mirrors the card anatomy in
 * styles/cards/kit.css (“Memory card”): a 12px inset, a 26px/1.2 title, the
 * 44px label strip; notes at 28px/1.25, jots at 30px/1.2 with 24px padding.
 * Close enough that a card measuring in barely moves anything; measuring
 * makes it exact (same contract as utils/cardEstimates.ts).
 */

const LABEL = 44;
const TITLE_LINE = 31.2; // 26px × 1.2
const NOTE_LINE = 35; // 28px × 1.25
const JOT_LINE = 36; // 30px × 1.2
const EXCERPT_LINE = 23.2; // 16px × 1.45
/** Average advance of Nunito 800 at 26px, padded for word-wrap slack. */
const TITLE_CHAR = 13.6;
const NOTE_CHAR = 14.6;
const JOT_CHAR = 16;
const EXCERPT_CHAR = 8.2;

export const linesFor = (length: number, textWidth: number, charPx: number, max: number) =>
  Math.min(max, Math.max(1, Math.ceil((length * charPx) / Math.max(60, textWidth))));

/** The tallest a card's picture box gets (height ÷ width): tall pins crop, so one can't fill a column. */
export const MC_MAX_PICTURE_RATIO = 1.25;

/** A picture's box inside the card, clamped like LinkMemoryCard (0.45–1.25). */
export const memoryPictureHeight = (cardWidth: number, ratio: number) =>
  (cardWidth - 24) * Math.min(MC_MAX_PICTURE_RATIO, Math.max(0.45, ratio));

/** A page's first words under its title: 16px/23px, at most three lines (styles/cards/content.css). */
const SAYS_LINE = 23;
const SAYS_CHAR = 8.2;
const saysHeight = (cardWidth: number, saysLength: number) =>
  saysLength > 0 ? 8 + SAYS_LINE * linesFor(saysLength, cardWidth - 48, SAYS_CHAR, 3) : 0;

/** A link's title is at most three lines (four before cards carried the page's words). */
export const pictureCardHeight = (cardWidth: number, ratio: number, titleLength: number, saysLength = 0) =>
  12 + memoryPictureHeight(cardWidth, ratio) + 16 + TITLE_LINE * linesFor(titleLength, cardWidth - 48, TITLE_CHAR, 3) + saysHeight(cardWidth, saysLength) + 24 + LABEL;

/** A link without a picture: the favicon block, then the title. */
export const linkCardHeight = (cardWidth: number, titleLength: number, saysLength = 0) =>
  12 + 12 + 56 + 12 + TITLE_LINE * linesFor(titleLength, cardWidth - 48, TITLE_CHAR, 3) + saysHeight(cardWidth, saysLength) + 24 + LABEL;

/** A card's words without their blank lines (a clamp would spend a line on each). */
export const withoutBlankLines = (text: string) => text.replace(/\n\s*\n+/g, '\n');

/** Lines some words take with their own line breaks kept (`white-space: pre-line`), up to `max`. */
export const textLines = (text: string, textWidth: number, charPx: number, max: number) => {
  const perLine = Math.max(8, Math.floor(Math.max(60, textWidth) / charPx));
  let lines = 0;
  let from = 0;
  while (from <= text.length && lines < max) {
    const next = text.indexOf('\n', from);
    const length = (next === -1 ? text.length : next) - from;
    lines += Math.max(1, Math.ceil(length / perLine));
    if (next === -1) break;
    from = next + 1;
  }
  return Math.min(max, Math.max(1, lines));
};

export interface PostShape {
  /** The post's own picture, as height ÷ width (null: none). */
  pictureRatio?: number | null;
  /** The words of the post it quotes. */
  quoted?: string | null;
}

/*
 * A post (styles/cards/content.css): a 12px inset and 12px body padding, the
 * 24px author line, up to eight 24px lines of words, its picture, the quoted
 * post in a frame (18px who + up to two 20px lines), then the label strip.
 */
const POST_LINE = 24;
const POST_CHAR = 8.7; // Inter 500 at 17px, padded for word-wrap slack
const QUOTE_CHAR = 7.7;

export const postCardHeight = (cardWidth: number, text: string, { pictureRatio = null, quoted = null }: PostShape = {}) =>
  12 +
  12 +
  24 +
  10 +
  POST_LINE * textLines(text, cardWidth - 48, POST_CHAR, 8) +
  (pictureRatio === null ? 0 : 12 + (cardWidth - 48) * Math.min(MC_MAX_PICTURE_RATIO, Math.max(0.45, pictureRatio))) +
  (quoted ? 10 + 23 + 18 + 2 + 20 * textLines(quoted.replace(/\n/g, ' '), cardWidth - 75, QUOTE_CHAR, 2) : 0) +
  22 +
  LABEL;

export const noteCardHeight = (cardWidth: number, titleLength: number, excerptLength: number) =>
  12 +
  16 +
  NOTE_LINE * linesFor(titleLength, cardWidth - 48, NOTE_CHAR, 6) +
  (excerptLength > 0 ? 8 + EXCERPT_LINE * linesFor(excerptLength, cardWidth - 48, EXCERPT_CHAR, 4) : 0) +
  24 +
  LABEL;

export const jotCardHeight = (cardWidth: number, length: number) =>
  24 + JOT_LINE * linesFor(length, cardWidth - 48, JOT_CHAR, 6) + 24 + LABEL;

export const taskCardHeight = (cardWidth: number, titleLength: number, hasDue: boolean) =>
  24 + Math.max(48, TITLE_LINE * linesFor(titleLength, cardWidth - 48 - 64, TITLE_CHAR, 4) + (hasDue ? 48 : 0)) + 24 + LABEL;

/*
 * Compact cards (density, docs/decks.md → Density; styles/cards/decks.css
 * “Compact”): the memory card scaled down. An 8px inset, a 16:10 picture
 * (any ratio), a 15px/20px title of at most two lines with 10px above and
 * 12px below, and a 28px label strip. Every kind is the same shape.
 */
const COMPACT_TITLE_LINE = 20;
const COMPACT_TITLE_CHAR = 7.9;
const COMPACT_LABEL = 28;
export const COMPACT_PICTURE_RATIO = 0.625;

export const compactCardHeight = (cardWidth: number, hasPicture: boolean, titleLength: number, saysLength = 0) =>
  8 +
  (hasPicture ? (cardWidth - 16) * COMPACT_PICTURE_RATIO : 0) +
  10 +
  COMPACT_TITLE_LINE * linesFor(titleLength, cardWidth - 28, COMPACT_TITLE_CHAR, 2) +
  // A page's first words: 13px/18px, at most two lines
  (saysLength > 0 ? 4 + 18 * linesFor(saysLength, cardWidth - 28, 6.9, 2) : 0) +
  12 +
  COMPACT_LABEL;

/**
 * A Compact post: the 20px author line, up to four 20px lines of words, and
 * its picture as a 56px thumbnail (beside the words; a band under them in a
 * phone's two narrow columns), the quoted post in a smaller frame.
 */
export const compactPostHeight = (cardWidth: number, text: string, { hasPicture = false, quoted = null, narrow = false }: { hasPicture?: boolean; quoted?: string | null; narrow?: boolean } = {}) => {
  const beside = hasPicture && !narrow;
  const words = 20 * textLines(text, cardWidth - 28 - (beside ? 64 : 0), 7.3, 4);
  return (
    8 +
    6 +
    20 +
    6 +
    (beside ? Math.max(56, words) : words) +
    (hasPicture && narrow ? 6 + 56 : 0) +
    (quoted ? 6 + 13 + 16 + 18 * textLines(quoted.replace(/\n/g, ' '), cardWidth - 47, 6.9, 2) : 0) +
    10 +
    COMPACT_LABEL
  );
};
