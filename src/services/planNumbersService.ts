import { readPlanNumbers, setPlanNumbers } from '@/domain/planNumbers';
import { getSupabase } from '@/lib/supabase';

const KEY = 'theranet:plan-numbers';
const REFRESH_MS = 6 * 60 * 60 * 1000;

async function refresh(): Promise<void> {
  try {
    const { data, error } = await getSupabase()!.rpc('plan_numbers');
    const numbers = error ? null : readPlanNumbers(data);
    // Offline, or an answer that is not whole: the last good list stays.
    if (!numbers) return;
    setPlanNumbers(numbers);
    localStorage.setItem(KEY, JSON.stringify(numbers));
  } catch {
    // Same: tried again on the next start, when back online, and every few hours.
  }
}

/** Call once, before the first page is shown: the last list is there at once, and a fresh one follows. It is public, so it stays after sign-out. */
export function startPlanNumbers(): void {
  try {
    setPlanNumbers(readPlanNumbers(JSON.parse(localStorage.getItem(KEY) ?? 'null')));
  } catch {
    // Storage is blocked or damaged: wait for the server.
  }
  if (!getSupabase()) return;
  void refresh();
  window.addEventListener('online', () => void refresh());
  setInterval(() => void refresh(), REFRESH_MS);
}
