import { useEffect, useState } from 'react';

/**
 * `value`, once it has stopped changing for a moment and the browser is idle:
 * for work that's worth doing but must never make someone wait (the Inbox
 * count while you save links). Until `ready` it follows `value` at once, so
 * the first answer isn't late. `value` must keep its identity between renders.
 */
export const useSettled = <T,>(value: T, ready: boolean, quietMs = 800): T => {
  const [shown, setShown] = useState({ value, ready });
  const current = shown.ready ? shown : { value, ready };
  if (current.value !== shown.value || current.ready !== shown.ready) setShown(current);

  useEffect(() => {
    if (!shown.ready || shown.value === value) return;
    let idle = 0;
    const apply = () => setShown({ value, ready: true });
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(apply, { timeout: 2000 });
      else apply(); // Safari
    }, quietMs);
    return () => {
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [quietMs, shown, value]);

  return current.value;
};
