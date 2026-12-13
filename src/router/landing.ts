import { landingTarget } from './redirects';

/**
 * Where signing in lands when nothing asked for a page: Everything, on a
 * phone and a desktop alike (Milestone A; before it a desktop opened on
 * Decks and a phone on the Journal). Which layout it shows is the device's
 * (a phone starts in the Timeline, a desktop in the Compact grid).
 */
export const landingPath = (requested: string): string => landingTarget(requested);
