import { DECKS_PATH, JOURNAL_PATH } from '../constants/modules';
import { isPhone } from '../utils/phone';

/**
 * Where signing in lands when nothing asked for a page (decision 2,
 * docs/decks.md): a phone keeps the Journal as home; a desktop opens on the
 * Decks (the space last chosen there, DecksPage).
 */
export const landingPath = (requested: string): string =>
  requested === JOURNAL_PATH && !isPhone() ? DECKS_PATH : requested;
