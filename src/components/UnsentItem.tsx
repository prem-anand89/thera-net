import { useEffect, useState } from 'react';
import type { OutboxEntry } from '@/lib/db';
import { btnSecondary } from '@/components/ui';
import { formatDateDM } from '@/domain/fiscalYear';
import { syncRecordLabel } from '@/domain/syncCopy';
import { EDITED_ELSEWHERE, REMOVED_FROM_CLINIC, REMOVED_THEN_CHANGED, whyNotSent } from '@/domain/unsentChange';
import { toFriendlyMessage } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { syncEngine } from '@/sync/engine';
import { putMyVersionBack } from '@/sync/mergeWaiting';
import { isStuckForGood } from '@/sync/status';
import { loadUnsentDetail, type UnsentDetail } from '@/sync/unsentDetail';

/** What this device knows about a refused change. Null while loading, or when it can't be read. */
export function useUnsentDetail(entry: OutboxEntry): UnsentDetail | null {
  const [detail, setDetail] = useState<UnsentDetail | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve()
      .then(() => loadUnsentDetail(entry))
      .then((d) => live && setDetail(d))
      .catch(() => undefined); // the reason and the buttons still show without it
    return () => {
      live = false;
    };
  }, [entry]);
  return detail;
}

export function CopyTextButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <div>
      <button type="button" className={btnSecondary} onClick={() => void copy()}>
        {state === 'copied' ? 'Copied' : 'Copy my text'}
      </button>
      {state === 'failed' && (
        <div className="mt-2 text-xs text-[var(--ink)]">
          Could not copy. Select it and copy by hand:
          <pre className="mt-1 max-h-32 select-all overflow-y-auto whitespace-pre-wrap rounded bg-[var(--surface)] p-2 font-sans">{text}</pre>
        </div>
      )}
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One change the server refused: whose it is, what was changed, why it is here, and what can be done. */
export function UnsentItem({ entry, onDiscard }: { entry: OutboxEntry; onDiscard: () => void }) {
  const detail = useUnsentDetail(entry);
  const [showDetails, setShowDetails] = useState(false);
  const stuck = isStuckForGood(entry);
  // Both kinds hold something the server doesn't have, so the usual "your saved data" lines would be wrong.
  const edited = entry.errorCode === EDITED_ELSEWHERE;
  const removed = edited || entry.errorCode === REMOVED_FROM_CLINIC || entry.errorCode === REMOVED_THEN_CHANGED;
  const what = `${detail?.isNew ? 'New ' : ''}${syncRecordLabel(entry.table)}`;
  const title = capital(what) + (detail?.visitDate ? `, ${formatDateDM(detail.visitDate)}` : '');
  return (
    <li className="space-y-1.5 rounded-lg border border-[var(--rust)] bg-[var(--rust-light)] p-2.5 text-xs">
      <div>
        {detail?.patientName && <p className="text-sm font-medium text-[var(--ink)]">{detail.patientName}</p>}
        <p className="font-medium text-[var(--rust-text)]">
          {title}
          {stuck && !removed && " · won't succeed by retrying"}
        </p>
      </div>
      {entry.settled &&
        entry.conflict?.map((c) => (
          <dl key={c.label} className="space-y-0.5 rounded bg-[var(--surface)] p-2 text-[var(--ink)]">
            <dt className="font-medium">{c.label}</dt>
            <dd className="whitespace-pre-wrap break-words">Saved: {c.theirs}</dd>
            <dd className="whitespace-pre-wrap break-words">Yours: {c.mine}</dd>
          </dl>
        ))}
      {!edited && detail && detail.changed.length > 0 && <p className="text-[var(--ink)]">Changed: {detail.changed.join(', ')}</p>}
      <p className="text-[var(--ink)]">{whyNotSent(entry)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {detail?.text && <CopyTextButton text={detail.text} />}
        {entry.conflictValues && (
          <button type="button" className={btnSecondary} onClick={() => void putMyVersionBack(entry).catch((e) => notify.error(toFriendlyMessage(e)))}>
            Use mine instead
          </button>
        )}
        {!stuck && (
          <button type="button" className={btnSecondary} onClick={() => syncEngine.schedule(0)}>
            Send now
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4">
        <button
          type="button"
          aria-expanded={showDetails}
          className="min-h-11 font-medium text-[var(--teal-strong)] hover:underline"
          onClick={() => setShowDetails((v) => !v)}
        >
          {showDetails ? 'Hide details' : 'See details'}
        </button>
        <button type="button" className="min-h-11 text-[var(--muted)] hover:text-[var(--rust)]" onClick={onDiscard}>
          {stuck ? 'Dismiss notice' : 'Discard this change'}
        </button>
      </div>
      {stuck && !removed && <p className="text-[11px] text-[var(--muted)]">Clears this notice without changing your saved data.</p>}
      {showDetails && (
        <p className="break-words rounded bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]">
          {entry.errorCode ? `${entry.errorCode}: ` : ''}
          {entry.error ?? 'Unknown error'}
        </p>
      )}
    </li>
  );
}
