/**
 * Core | FM tabs (FM plan rev 3.1, §2). "+ FM" adds the module by hand; a note that already holds FM data always
 * shows the tab. Removing FM that holds data asks first and can be undone.
 */
import { fmSegmentRows } from '@/domain/fm/fmBridge';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { useUndoRemove } from '../AssessmentRefinements';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { hasFmData, readFm, withFm } from '@/domain/fm/fmPayload';
import { fmCounts } from '@/domain/fm/fmRemaining';

export type EditorView = 'core' | 'fm';

export function FmTabs({
  payload,
  view,
  onView,
  fmAdded,
  onAdded,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  view: EditorView;
  onView: (v: EditorView) => void;
  /** FM was added by hand this session (before it holds any data). */
  fmAdded: boolean;
  onAdded: (added: boolean) => void;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const [confirming, setConfirming] = useState(false);
  const withData = hasFmData(payload);
  const shown = fmAdded || withData;
  if (!shown && readOnly) return null;
  const badge = fmCounts(readFm(payload)).graded;
  const complaintSegments = fmSegmentRows(payload).length;

  function remove() {
    const before = readFm(payload);
    onChange((prev) => withFm(prev, undefined));
    onAdded(false);
    onView('core');
    setConfirming(false);
    if (before) {
      notifyRemove('Fascial Manipulation', () => {
        onChange((prev) => withFm(prev, before));
        onAdded(true);
      });
    }
  }

  const tabCls = (on: boolean) =>
    `inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 text-label font-semibold transition-colors ${
      on
        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
    }`;

  return (
    <div data-testid="fm-tabs" className="mb-2.5 flex flex-wrap items-center gap-1.5">
      {shown ? (
        <div role="tablist" aria-label="Note parts" className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            role="tab"
            aria-selected={view === 'core'}
            onClick={() => onView('core')}
            className={tabCls(view === 'core')}
          >
            Core
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={view === 'fm'}
            onClick={() => onView('fm')}
            className={tabCls(view === 'fm')}
          >
            FM
            {badge > 0 && (
              <span className="font-num rounded-full bg-[var(--teal-light)] px-1.5 text-hint tabular-nums text-[var(--teal-strong)]">
                {badge}
              </span>
            )}
          </Button>
        </div>
      ) : null}
      {shown && (
        <>
          {!readOnly && !confirming && (
            <Button
              type="button"
              aria-label="Remove FM"
              onClick={() => (withData ? setConfirming(true) : remove())}
              className="min-h-8 min-w-8 rounded-md px-2 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
            >
              ✕
            </Button>
          )}
          {confirming && (
            <span
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--amber-light)] px-2.5 py-1 text-xs text-[var(--amber-strong)]"
            >
              {badge > 0
                ? `Remove FM and its ${badge} graded point${badge === 1 ? '' : 's'}?`
                : 'Remove FM and what you entered in it?'}
              <Button type="button" onClick={remove} className="font-semibold underline">
                Remove
              </Button>
              <Button type="button" onClick={() => setConfirming(false)} className="underline">
                Keep
              </Button>
            </span>
          )}
        </>
      )}
      {!shown && (
        <Button
          type="button"
          onClick={() => {
            onAdded(true);
            onView('fm');
          }}
          title="Fascial Manipulation: segments, palpation grid and sequence"
          className="inline-flex min-h-8 items-center rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
        >
          + FM
        </Button>
      )}
      {!shown && !readOnly && complaintSegments >= 2 && (
        <span className="text-xs text-[var(--muted)]">
          suggested — the complaint spans {complaintSegments} segments
        </span>
      )}
    </div>
  );
}
