import { useEffect, useState } from 'react';
import { toLocalDateStr } from '@/domain/schedule';

/**
 * Today (YYYY-MM-DD, the device's day like the rest of the calendar UI) for a page that may be left open overnight: it
 * changes at midnight, and when a sleeping device or a hidden tab comes back. Use it instead of
 * `toLocalDateStr(new Date())` wherever a query or a form keeps the day it was opened on.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => toLocalDateStr(new Date()));
  useEffect(() => {
    const check = () => setToday(toLocalDateStr(new Date()));
    check();
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}
