/**
 * FM "treat 2°" banner (redesign 2026-12-04, §G): on a session note with an earlier treated FM visit in the episode,
 * shows the last treatment summary and asks how the patient has been since. With `session` (the session note's own
 * "Since last session": Improved / Unchanged / Worse / Flare-up) it reads and writes that one field, so the note never
 * holds two answers; `fm.sinceLast` is only the fallback for an older note or a caller without one.
 */
import { dmy } from '@/domain/assessment/sentences/secondary';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { setSinceLast } from '@/domain/fm/fmMoVe';
import { readFm, withFm, type FmOutcome } from '@/domain/fm/fmPayload';
import { SESSION_SINCE_LAST_OPTIONS, type SessionSinceLast } from '@/domain/sessionNote';
import { lastTreatmentSummary } from '@/domain/fm/fmPrint';
import { SegmentedChoice } from '../AssessmentControls';

const OUTCOMES = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same' },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
];

const SINCE_OPTIONS = SESSION_SINCE_LAST_OPTIONS.map((o) => ({
  key: o.value,
  label: o.label,
  ...(o.value === 'improved' ? { tone: 'clear' as const } : o.value === 'worse' || o.value === 'flare' ? { tone: 'concern' as const } : {}),
}));
const FROM_OUTCOME: Readonly<Record<FmOutcome, SessionSinceLast>> = { Better: 'improved', Same: 'unchanged', Worse: 'worse' };

export function FmLastTreatment({
  payload,
  onChange,
  readOnly,
  earlier = [],
  visitKind,
  session,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  earlier?: readonly EarlierVisit[];
  visitKind?: 'assessment' | 'session';
  /** The session note's own "Since last session" answer. */
  session?: { value?: SessionSinceLast | null; onChange: (v: SessionSinceLast | null) => void };
}) {
  if (visitKind !== 'session') return null;
  const summary = lastTreatmentSummary(earlier);
  if (!summary) return null;

  const sinceLast = readFm(payload)?.sinceLast;
  const bits = [
    summary.hypothesis,
    summary.treated.length ? `Treated: ${summary.treated.join(', ')}` : '',
    summary.moVe.length ? summary.moVe.join(' · ') : '',
  ].filter(Boolean);

  return (
    <section
      data-testid="fm-last-treatment"
      aria-label="Last FM treatment"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--teal-mist)] px-3.5 py-2.5"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="text-label font-semibold text-[var(--teal-strong)]">
          Last FM treatment · {dmy(summary.date)}
        </div>
        {bits.length > 0 && (
          <p className="text-xs text-[var(--muted)]">{bits.join(' — ')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[var(--ink)]">Since that treatment</span>
        {session ? (
          <SegmentedChoice
            ariaLabel="Since that treatment"
            disabled={readOnly}
            value={session.value ?? (sinceLast ? FROM_OUTCOME[sinceLast] : undefined)}
            options={SINCE_OPTIONS}
            onChange={(v) => {
              session.onChange((v ?? null) as SessionSinceLast | null);
              // An older answer kept in FM would otherwise linger beside the note's own.
              if (sinceLast) onChange((prev) => withFm(prev, setSinceLast(readFm(prev), null)));
            }}
          />
        ) : (
          <SegmentedChoice
            ariaLabel="Since that treatment"
            disabled={readOnly}
            value={sinceLast}
            options={OUTCOMES}
            onChange={(v) =>
              onChange((prev) => withFm(prev, setSinceLast(readFm(prev), (v ?? null) as FmOutcome | null)))
            }
          />
        )}
      </div>
    </section>
  );
}
