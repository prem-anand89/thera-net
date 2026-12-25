/**
 * Fascial Manipulation on a session note (owner, 2026-12-03): one "+ FM" / "Continue FM" button that opens the whole FM
 * module as a pop-up (full screen on phone and tablet), then a dated log of which segments were treated. No grades on
 * the note: the therapist re-palpates and re-tests movement and judges the change; grades live in the FM grid.
 * Cards 1 and 2 (the Chief complaint and History) are read from the episode's latest assessment and not edited here.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { dmy } from '@/domain/assessment/sentences/secondary';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { fmLog, treatedSegments } from '@/domain/fm/fmLog';
import { painReference, RESPONSE_TO_SESSION, responseFromSession } from '@/domain/fm/fmMoVe';
import { readFm, withFm, type FmModuleV1 } from '@/domain/fm/fmPayload';
import type { SessionResponse, SessionSinceLast } from '@/domain/sessionNote';
import type { FmSessionRecheck } from './assessment/fm/FmMoVeCard';
import { AssessmentUndoProvider } from './assessment/AssessmentRefinements';
import { FmWorkspace } from './assessment/fm/FmWorkspace';
import type { PvDensity } from './assessment/fm/FmPvGrid';

export function SessionFmPanel({
  earlier,
  assessment,
  fm,
  onFmChange,
  readOnly: noteReadOnly,
  locked = false,
  density,
  today,
  sessionResponse,
  onSessionResponse,
  painToday,
  lastPain,
  sinceLast,
  onSinceLast,
  assessmentDate,
  assessmentDraft,
}: {
  /** Clinical date of the assessment the read-only facts come from. */
  assessmentDate?: string;
  /** An assessment of this episode is still a draft, so it is not read. */
  assessmentDraft?: boolean;
  earlier: readonly EarlierVisit[];
  /** The episode's latest assessment (its complaint and history feed the FM module); null when there is none. */
  assessment: AssessmentPayloadV14 | null;
  /** This session note's own FM data. */
  fm: FmModuleV1 | undefined;
  onFmChange: (next: FmModuleV1 | undefined) => void;
  readOnly: boolean;
  /** `usePermissions().fmLocked`: earlier FM can be read, and FM already on this note finished, but none started. */
  locked?: boolean;
  density: PvDensity;
  /** The note's clinical date (YYYY-MM-DD), for the "today" row of the log. */
  today: string;
  /** This session note's own response (Re-check's Better / Same / Worse writes here, never to the assessment). */
  sessionResponse?: SessionResponse | null;
  onSessionResponse?: (r: SessionResponse | null) => void;
  /** This session note's pain today, and the last score recorded earlier in the episode (Re-check's "pain before"). */
  painToday?: number | null;
  lastPain?: { value: number; date: string };
  /** This session note's own "Since last session" (the FM last-treatment banner asks the same question). */
  sinceLast?: SessionSinceLast | null;
  onSinceLast?: (v: SessionSinceLast | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const log = useMemo(() => fmLog([...earlier, { date: today, kind: 'session', fm: fm ?? { version: '1.0' } }]), [earlier, fm, today]);
  const hasFm = Boolean(fm) || earlier.length > 0;
  const readOnly = noteReadOnly || (locked && !fm);
  // A read-only note with no FM stays quiet.
  if (readOnly && !hasFm) return null;

  // Int rows and the head choice (CP1–3) are the assessment's Card 1 facts: shown here, never saved into the session.
  const cardOne = assessment ? readFm(assessment)?.segments : undefined;
  const adapter: AssessmentPayloadV14 = withFm(
    assessment ?? emptyPayloadV14(),
    cardOne ? { ...(fm ?? { version: '1.0' }), segments: cardOne } : fm
  );
  const sessionRecheck: FmSessionRecheck = {
    response: responseFromSession(sessionResponse),
    onResponse: (r) => onSessionResponse?.(r ? RESPONSE_TO_SESSION[r] : null),
    painBefore: painReference(painToday, lastPain),
    ...(onSinceLast ? { sinceLast, onSinceLast } : {}),
  };
  const treatedToday = treatedSegments(fm);

  return (
    <section data-testid="session-fm-panel" aria-label="Fascial Manipulation" className="space-y-2 rounded-xl border border-[var(--teal)]/50 bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-display text-[15px] font-semibold text-[var(--teal-strong)]">Fascial Manipulation</h3>
        {treatedToday.length > 0 && <span className="text-xs text-[var(--muted)]">today: {treatedToday.join(' · ')}</span>}
        <Button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="ml-auto min-h-9 rounded-lg bg-[var(--teal)] px-3.5 text-sm font-semibold text-white"
        >
          {hasFm ? (readOnly ? 'View FM' : 'Continue FM') : '+ FM'}
        </Button>
      </div>
      {log.length > 0 && (
        <ul aria-label="FM treatment log" className="divide-y divide-[var(--border)]/60 text-[13px]">
          {log.map((r) => (
            <li key={`${r.date}-${r.kind}`} data-testid="fm-log-row" className="flex gap-3 py-1.5">
              <span className="w-20 shrink-0 font-semibold">{r.date === today && r.kind === 'session' ? 'Today' : dmy(r.date)}</span>
              <span className="font-num">{r.segments.join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <FmPopup
          payload={adapter}
          earlier={earlier}
          readOnly={readOnly}
          density={density}
          today={today}
          sessionRecheck={sessionRecheck}
          source={sourceLine(assessment ? assessmentDate : undefined, Boolean(assessment), Boolean(assessmentDraft))}
          assessmentDate={assessment ? assessmentDate : undefined}
          onClose={() => setOpen(false)}
          onChange={(next) => {
            const read = readFm(next);
            let f: FmModuleV1 | undefined = read;
            if (read) {
              const { segments: _shown, ...own } = read;
              void _shown;
              f = fm?.segments ? { ...own, segments: fm.segments } : own;
            }
            onFmChange(f && Object.keys(f).length > 1 ? f : undefined);
          }}
        />
      )}
    </section>
  );
}

function sourceLine(date: string | undefined, has: boolean, draft: boolean): string {
  if (!has) {
    return draft
      ? 'The assessment is still a draft — complete it to see Segments and History here'
      : 'No completed assessment yet — Segments and History are empty';
  }
  const from = `Segments, History and exam findings are from the assessment${date ? ` of ${dmy(date)}` : ''}`;
  return draft ? `${from}; the newer draft is not included until it is completed` : `${from} — edit them there`;
}

function FmPopup({
  payload,
  earlier,
  readOnly,
  density,
  today,
  sessionRecheck,
  source,
  assessmentDate,
  onChange,
  onClose,
}: {
  source: string;
  assessmentDate?: string;
  payload: AssessmentPayloadV14;
  earlier: readonly EarlierVisit[];
  readOnly: boolean;
  density: PvDensity;
  today: string;
  sessionRecheck: FmSessionRecheck;
  onChange: (next: AssessmentPayloadV14) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  // Edits arrive one at a time from the cards; each is applied to the latest data held here, not to a stale render.
  const [live, setLive] = useState(payload);
  const liveRef = useRef(payload);
  const apply = (u: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
    const next = u(liveRef.current);
    liveRef.current = next;
    setLive(next);
    onChange(next);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 desktop:items-center desktop:p-6">
      <AssessmentUndoProvider>
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="flex w-full flex-col bg-[var(--paper)] desktop:max-h-full desktop:max-w-5xl desktop:rounded-2xl desktop:shadow-xl"
        >
          <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 desktop:rounded-t-2xl">
            <h2 id={titleId} className="font-display text-base font-semibold text-[var(--teal-strong)]">Fascial Manipulation</h2>
            <span className="text-xs text-[var(--muted)]">saved into this session note · {source}</span>
            <Button type="button" onClick={onClose} className="ml-auto min-h-9 rounded-lg bg-[var(--teal)] px-4 text-sm font-semibold text-white">Done</Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <FmWorkspace payload={live} onChange={apply} readOnly={readOnly} earlier={earlier} density={density} visitDate={today} visitKind="session" coreReadOnly sessionRecheck={sessionRecheck} objectiveDate={assessmentDate} />
          </div>
        </div>
      </AssessmentUndoProvider>
    </div>
  );
}
