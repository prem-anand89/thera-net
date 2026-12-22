import { useCallback, useRef, useState } from 'react';

/**
 * Guards a server write against a double tap: `run(fn)` does nothing while an earlier call is still in flight, and
 * `busy` disables the button meanwhile. A ref, not only state, so two taps inside one render are caught too.
 */
export function useInFlight() {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
