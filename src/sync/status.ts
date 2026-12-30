/**
 * Sync status store and error classification.
 *
 * Determines which server errors are permanent (won't retry) vs temporary (retryable).
 */

export interface SyncStatus {
  online?: boolean;
  syncing?: boolean;
  pending?: number;
  /** In-memory only: set once a push+pull cycle completes in THIS session. Shell
   *  uses it as the "first sync has settled" gate, so it must never be restored
   *  from a previous session. */
  lastSyncAt?: number;
  /** Time of the last successful sync, persisted across sessions in db.meta —
   *  purely for display ("Last synced 14:32"). */
  lastSuccessAt?: number;
  error?: string | null;
}

// Simple in-memory store without external dependencies. Module-lifetime, not
// per-session — on a shared device where a second account signs in without a
// full page reload, an unreset `lastSyncAt` from the PREVIOUS account would
// still read as "this account's sync has settled," since Shell.tsx uses it
// as exactly that signal (see the zero-clinics gate) to decide whether it's
// safe to show CreateClinicForm instead of the new account's real clinics
// still being pulled — reintroducing the duplicate-clinic race a prior fix
// was meant to close. `reset()` (called from Shell.tsx's sign-out cleanup,
// alongside the Dexie clears) puts it back to first-launch state so the next
// account starts from "not yet synced," not the last account's stale answer.
const INITIAL_STATUS: SyncStatus = { online: true, pending: 0 };
let currentStatus: SyncStatus = { ...INITIAL_STATUS };
const subscribers = new Set<(status: SyncStatus) => void>();

export const syncStatus = {
  subscribe(callback: (status: SyncStatus) => void) {
    subscribers.add(callback);
    callback(currentStatus);
    return () => subscribers.delete(callback);
  },
  set(newStatus: Partial<SyncStatus>) {
    currentStatus = { ...currentStatus, ...newStatus };
    subscribers.forEach((cb) => cb(currentStatus));
  },
  get() {
    return currentStatus;
  },
  reset() {
    currentStatus = { ...INITIAL_STATUS, online: navigator.onLine };
    subscribers.forEach((cb) => cb(currentStatus));
  },
};

/** A queued change that trying again can't save: refused for good, or already put back to the server's version. */
export function isStuckForGood(entry: { settled?: boolean; error?: string; errorCode?: string }): boolean {
  return Boolean(entry.settled) || isPermanentFailure(entry.errorCode ?? null, entry.error ?? '');
}

/**
 * Determines if an error is permanent (won't succeed by retrying).
 *
 * Permanent failures:
 * - 42501: RLS policy violation — row ownership won't change on retry
 * - 42703: Column not found — schema mismatch, needs migration
 * - 23514: Check constraint violation — data violates business rules
 *
 * Temporary failures (will retry):
 * - Network errors: fetch failures, timeouts
 * - 503: Service unavailable
 * - Transaction conflicts
 */
export function isPermanentFailure(code: string | null, message: string): boolean {
  if (!code) return false;

  const permanentCodes = new Set([
    '42501', // RLS policy violation
    '42703', // Column not found (schema mismatch)
    '23514', // Check constraint violation
    '23505', // Unique constraint violation
    '23502', // Not null constraint violation
  ]);

  return permanentCodes.has(code) || message.toLowerCase().includes('forbidden');
}

/** Shown (and matched by toFriendlyMessage) when the server can't be reached. */
export const NETWORK_UNREACHABLE = 'Network unreachable';

/** fetch() failures across browsers: Chrome "Failed to fetch", Safari "Load failed", Firefox "NetworkError…". */
export function isFetchFailure(message: string): boolean {
  return /failed to fetch|load failed|networkerror|network request failed|network unreachable/i.test(message);
}
