import { createContext, useContext, useState } from 'react';

/** On in the assessment editor: rarely used parts wait behind a "+" in their own place. "Expand all" turns it off. */
export const QuickViewContext = createContext(false);

/**
 * True while a part should be folded: folding is on, the part holds nothing, and nobody opened it.
 * Once a part has been opened or filled it stays, so clearing a value never takes the row away.
 */
export function useQuickFold(filled: boolean): { folded: boolean; open: () => void } {
  const quick = useContext(QuickViewContext);
  const [shown, setShown] = useState(filled);
  if (filled && !shown) setShown(true);
  return { folded: quick && !shown && !filled, open: () => setShown(true) };
}
