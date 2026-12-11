import { useSyncExternalStore } from 'react';
import { PHONE_QUERY } from '../utils/phone';

const subscribe = (changed: () => void) => {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

/** Whether the window is phone-width, for what only a phone renders (CSS does the rest). */
export const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_QUERY).matches);
