import { Easing } from 'react-native-reanimated';

/*
 * Motion, in one place: a strong ease-out for everything that enters or
 * settles (never ease-in: it delays the moment you're watching), quick
 * presses, exits shorter than entrances.
 */

/** The look's curve (core MC_MOTION.ease). */
export const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);
/** The iOS drawer curve, for sheets. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

export const MOTION = { press: 120, release: 160, toastIn: 200, toastOut: 140, sheetIn: 320, sheetOut: 200 } as const;
