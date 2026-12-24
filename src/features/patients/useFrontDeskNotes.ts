import { useCallback, useEffect, useState } from 'react';

/** Loads front-desk notes from the server; `load` null = not a front-desk login, nothing is asked for. */
export function useFrontDeskNotes<T>(load: (() => Promise<T[]>) | null, key: string) {
  const [state, setState] = useState<{ key: string; notes?: T[]; error?: string }>({ key });
  const [attempt, setAttempt] = useState(0);
  const enabled = load !== null;
  useEffect(() => {
    if (!load) return;
    let live = true;
    setState({ key });
    load().then(
      (notes) => live && setState({ key, notes }),
      (e: unknown) => live && setState({ key, error: e instanceof Error ? e.message : 'Could not load the notes. Try again.' })
    );
    return () => {
      live = false;
    };
    // `load` is a new function every render; `key` says what it loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // Never show one patient's notes under another while the next answer is on its way.
  return state.key === key ? { notes: state.notes, error: state.error, retry } : { notes: undefined, error: undefined, retry };
}
