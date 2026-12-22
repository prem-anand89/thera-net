import { useEffect, useState } from 'react';
import { monthName, type FyMonth } from '@/domain/fiscalYear';

const COMPACT_QUERY = '(max-width: 639px)';

function matchesCompact(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(COMPACT_QUERY).matches
    : false;
}

/**
 * True below Tailwind's `sm:` breakpoint (640px) so Numbers month selectors
 * display compact labels ("Dec 2026") on phones and full names ("December 2026")
 * on tablets and desktops.
 */
export function useCompactMonth(): boolean {
  const [compact, setCompact] = useState(matchesCompact);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(COMPACT_QUERY);
    const onChange = () => setCompact(mq.matches);
    setCompact(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return compact;
}

export function formatMonthPickerLabel(m: FyMonth, compact: boolean): string {
  const name = monthName(m.month);
  return `${compact ? name.slice(0, 3) : name} ${m.year}`;
}
