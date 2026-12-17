import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type OutboxEntry } from '@/lib/db';
import { syncStatus, isPermanentFailure } from '@/sync/status';
import { syncEngine, NETWORK_UNREACHABLE } from '@/sync/engine';
import { toFriendlyMessage } from '@/lib/errors';
import {
  formatLastSynced,
  isSyncStale,
  syncFailureHeadline,
  syncRecordLabel,
} from '@/domain/syncCopy';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { isMrnoCollision } from '@/domain/walkInMrno';

// When this page loaded: a device that has not completed ONE sync within a couple of
// minutes must not read as "Synced" just because there is nothing to compare against.
const APP_STARTED_AT = Date.now();
const NEVER_SYNCED_AFTER_MS = 2 * 60 * 1000;

/** Re-renders every minute so "N min ago" and the stale check keep moving. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function SyncStatusBanners() {
  const status = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const failed = useLiveQuery(() => db.outbox.filter((e) => !!e.error).toArray(), []) ?? [];
  const headline = failed.length > 0 ? syncFailureHeadline(failed.map((e) => e.table)) : null;
  const allFailedPermanent =
    failed.length > 0 && failed.every((e) => isPermanentFailure(e.errorCode ?? null, e.error ?? ''));

  if (status.online && !headline) return null;

  return (
    <div className="space-y-1 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2">
      {!status.online && (
        <p className="text-sm text-[var(--ink)]">
          You're offline. Your changes save on this device and sync when you're back online.
        </p>
      )}
      {headline && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-[var(--rust)]">{headline}</p>
          {!allFailedPermanent && (
            <button
              type="button"
              className="min-h-11 text-sm font-medium text-[var(--teal)] hover:underline"
              onClick={() => syncEngine.schedule(0)}
            >
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SyncBadge() {
  const status = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const pending = status.pending ?? 0;
  const [open, setOpen] = useState(false);
  const [discarding, setDiscarding] = useState<OutboxEntry | null>(null);
  const [expandedSeqs, setExpandedSeqs] = useState<Set<number>>(() => new Set());
  const failed = useLiveQuery(() => db.outbox.filter((e) => !!e.error).toArray(), []) ?? [];
  const allFailedPermanent =
    failed.length > 0 && failed.every((e) => isPermanentFailure(e.errorCode ?? null, e.error ?? ''));
  const showTryAgain = !(allFailedPermanent && !status.error);
  const now = useMinuteClock();
  const neverSynced =
    status.online &&
    !status.syncing &&
    status.lastSuccessAt === undefined &&
    now - APP_STARTED_AT > NEVER_SYNCED_AFTER_MS;
  const stale =
    status.online && !status.error && (isSyncStale(status.lastSuccessAt, now) || neverSynced);
  const cantReach = status.error === NETWORK_UNREACHABLE;
  const lastSynced = formatLastSynced(status.lastSuccessAt, now);

  const dot = !status.online
    ? 'bg-[var(--rust)]'
    : failed.length > 0 || status.error
      ? 'bg-[var(--rust)]'
      : pending > 0 || status.syncing
        ? 'bg-[var(--teal)] animate-pulse'
        : stale
          ? 'bg-[var(--amber)]'
          : 'bg-[var(--moss)]';

  const label = !status.online
    ? `Offline${pending ? ` · ${pending} pending` : ''}`
    : status.syncing
      ? 'Syncing…'
      : failed.length > 0
        ? syncFailureHeadline(failed.map((e) => e.table))
        : status.error
          ? cantReach
            ? "Can't reach the server"
            : 'Sync issue'
          : pending > 0
            ? `${pending} pending`
            : neverSynced
              ? 'Not synced yet'
              : stale
                ? 'Not synced recently'
                : 'Synced';

  // "Quiet" = the boring, common case (online, nothing queued, nothing
  // failed) — the one state where collapsing to just the dot costs
  // nothing, since there's genuinely nothing to say. Anything else
  // (offline, syncing, pending, failed) is the badge's whole reason to
  // exist, so it stays expanded everywhere, phone included, rather than
  // making someone tap a dot to discover their changes aren't syncing.
  const quiet =
    status.online &&
    !status.syncing &&
    failed.length === 0 &&
    pending === 0 &&
    !status.error &&
    !stale;
  // Whenever the badge has something to say (including a routine "Syncing…") it widens. Below desktop: it overlays
  // the bell slot (see `data-sync-expanded` in Shell) so the account avatar stays put; desktop grows in the row.
  const expanded = !quiet;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={status.error ? `${status.error}. ${lastSynced}` : lastSynced}
        aria-label={`Sync: ${label}`}
        data-sync-expanded={expanded}
        className={`flex min-h-11 items-center gap-2 rounded-full text-xs text-[var(--muted)] hover:bg-[var(--paper)] ${quiet ? 'min-w-9 justify-center px-1.5' : 'z-10 border border-[var(--border)] bg-[var(--surface)] px-3 py-1 max-desktop:absolute max-desktop:right-0 max-desktop:top-1/2 max-desktop:max-w-[9.5rem] max-desktop:-translate-y-1/2 max-desktop:gap-1.5 max-desktop:px-2.5 desktop:static desktop:max-w-none desktop:translate-none'}`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        {/* Quiet: text shows tab:-and-up only, same room-sharing as the
            nav's own labels — collapses to just the dot on phone, where
            the color alone ("all good") is enough. Anything else: text
            shows at every width, phone included, since it's the one
            thing this badge exists to surface. */}
        {/* Quiet (synced): just the green dot at every width — the label is in
            the tooltip / aria-label. Anything else expands with text so it's
            impossible to miss. */}
        <span className={quiet ? 'sr-only' : 'truncate'}>{label}</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          {/* Phones: pinned under the header across the screen width (an
              absolute w-80 box hanging off a right-edge button ran off the
              left side). sm: and up: a normal dropdown. */}
          <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-30 max-h-[70vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--ink)]">Sync</span>
              {showTryAgain && (
                <button
                  type="button"
                  className="text-xs text-[var(--teal)] hover:underline"
                  onClick={() => syncEngine.schedule(0)}
                >
                  Try again
                </button>
              )}
            </div>

            <p className="mt-1 text-xs text-[var(--muted)]">{lastSynced}</p>

            {status.error && (
              <p className="mt-2 rounded-lg border border-[var(--rust)] bg-[var(--rust-light)] px-2 py-1 text-xs text-[var(--rust)]">
                {toFriendlyMessage(new Error(status.error))}
              </p>
            )}

            {failed.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--muted)]">
                {pending > 0
                  ? `${pending} change${pending > 1 ? 's' : ''} queued — this clears automatically.`
                  : 'Everything on this device has been saved.'}
              </p>
            ) : (
              <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                {failed.map((e) => {
                  const permanent = isPermanentFailure(e.errorCode ?? null, e.error ?? '');
                  const seqKey = e.seq ?? 0;
                  const isExpanded = expandedSeqs.has(seqKey);
                  return (
                    <li
                      key={e.seq}
                      className="rounded-lg border border-[var(--rust)] bg-[var(--rust-light)] p-2"
                    >
                      <div className="text-xs font-medium text-[var(--rust)]">
                        {syncRecordLabel(e.table)}
                        {permanent && " · won't succeed by retrying"}
                      </div>
                      <div className="mt-1 text-xs text-[var(--rust)]">
                        {toFriendlyMessage({
                          message: e.error ?? 'Unknown error',
                          code: e.errorCode,
                        })}
                      </div>
                      {permanent ? (
                        <div className="mt-2 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              className="text-xs font-medium text-[var(--teal-strong)] hover:underline"
                              onClick={() =>
                                setExpandedSeqs((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(seqKey)) next.delete(seqKey);
                                  else next.add(seqKey);
                                  return next;
                                })
                              }
                            >
                              {isExpanded ? 'Hide details' : 'See details'}
                            </button>
                            <button
                              type="button"
                              className="min-h-8 text-xs font-medium text-[var(--muted)] hover:text-[var(--rust)]"
                              onClick={() => setDiscarding(e)}
                            >
                              Dismiss notice
                            </button>
                          </div>
                          <p className="text-[11px] text-[var(--muted)]">
                            Clears this notice without changing your saved data.
                          </p>
                          {isExpanded && (
                            <p className="rounded bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]">
                              {e.errorCode ? `${e.errorCode}: ` : ''}
                              {e.error ?? 'Unknown error'}
                            </p>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mt-2 min-h-11 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                          onClick={() => setDiscarding(e)}
                        >
                          Discard this change
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {discarding && <DiscardChangeDialog entry={discarding} onClose={() => setDiscarding(null)} />}
    </div>
  );
}

function DiscardChangeDialog({ entry, onClose }: { entry: OutboxEntry; onClose: () => void }) {
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose);
  const permanent = isPermanentFailure(entry.errorCode ?? null, entry.error ?? '');
  const label = syncRecordLabel(entry.table);

  async function confirmDiscard() {
    await syncEngine.discard(entry.table, entry.rowId);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--ink)]/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="discard-change-title"
        className="dialog-panel w-full max-w-sm space-y-3 rounded-2xl bg-[var(--surface)] p-5"
      >
        <h2 id="discard-change-title" className="text-sm font-semibold text-[var(--ink)]">
          {permanent ? `Dismiss this ${label}?` : `Discard this ${label}?`}
        </h2>
        <p className="text-sm text-[var(--muted)]">
          {entry.table === 'patients' &&
          isMrnoCollision({ code: entry.errorCode, message: entry.error })
            ? "This patient's ID is already used by another record, so it has not synced. Edit the patient's ID and it will sync. Dismissing keeps the patient on this device only."
            : permanent
              ? "The server rejected this change, so this device was restored to the server's version of the record. Dismissing just clears the notice — it does not change any data."
              : 'This device will stop trying to save this change. Your local copy stays as it is, but other devices will not receive it unless you edit that record again.'}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Keep trying
          </button>
          <button type="button" className={btnPrimary} onClick={() => void confirmDiscard()}>
            {permanent ? 'Dismiss notice' : 'Discard change'}
          </button>
        </div>
      </div>
    </div>
  );
}
