import { fmTreatmentLine } from '@/domain/fm/fmPrint';
import { exerciseNames } from '@/domain/sessionExercises';
import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { chipSelect, chipSelectChevron, linkChip } from '@/components/ui';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { limitLine, openLimits } from '@/domain/sports/limits';
import type { PathwayRecord } from '@/domain/sports/pathway';
import type { Problem } from '@/domain/problems';
import { SESSION_SINCE_LAST_OPTIONS, type SessionNotePayload } from '@/domain/sessionNote';
import type { ConsultationNote, EpisodeCareSetting, ProgressReviewCadence } from '@/domain/types';
import { HomeProgramNoteLine } from '@/features/hep/HomeProgramNoteLine';

export const CADENCE_OPTIONS: { value: string; label: string; cadence: ProgressReviewCadence }[] = [
  { value: '6:14', label: 'Every 6 sessions / 2 weeks', cadence: { visits: 6, days: 14 } },
  { value: '4:null', label: 'Every 4 sessions', cadence: { visits: 4, days: null } },
  { value: '8:null', label: 'Every 8 sessions', cadence: { visits: 8, days: null } },
  { value: 'null:7', label: 'Weekly', cadence: { visits: null, days: 7 } },
  { value: 'null:14', label: 'Every 2 weeks', cadence: { visits: null, days: 14 } },
  { value: 'off', label: 'Off', cadence: 'off' },
];

export function cadenceKey(c: ProgressReviewCadence): string {
  if (c === 'off') return 'off';
  return `${c.visits ?? 'null'}:${c.days ?? 'null'}`;
}

export function SessionContextCard({
  patientId,
  backTo,
  picture,
  visitId,
  painTrend = [],
  problems = [],
  assessmentStarted = false,
  safetyAssessment,
  pathway,
  onDate,
  previousSession,
  careSetting,
  progressEvery,
  visitDate,
  readOnly,
  onChangeCareSetting,
  onChangeProgressEvery,
}: {
  patientId: string;
  backTo?: PatientProfileBackTarget;
  picture: ClinicalPicture | null;
  /** The visit this note documents: an assessment started from here is linked to it. */
  visitId?: string | null;
  /** Pain scores before this note, oldest first; shown with or without an assessment. */
  painTrend?: number[];
  /** The patient's problems before this note; two or more replace the single pain trend. */
  problems?: readonly Problem[];
  /** An assessment draft is open for this patient. */
  assessmentStarted?: boolean;
  /** The patient's latest completed assessment, of any episode: what must not be missed follows the person. */
  safetyAssessment: AssessmentPayloadV14 | null;
  /** The ACL pathway as it stands at this visit. */
  pathway?: PathwayRecord | null;
  /** Clinic date of this note, for limits past their end date. */
  onDate?: string;
  previousSession: { note: ConsultationNote; payload: SessionNotePayload; clinicalDate?: string } | null;
  careSetting: EpisodeCareSetting;
  progressEvery: ProgressReviewCadence;
  visitDate: string | null;
  readOnly: boolean;
  onChangeCareSetting: (next: EpisodeCareSetting) => void;
  onChangeProgressEvery: (next: ProgressReviewCadence) => void;
}) {
  // The latest assessment may hold an older copy of the pathway, or none: its limits are read from the pathway as it stands.
  const alerts = safetyAssessment
    ? safetyAlerts({ ...safetyAssessment, pathway: pathway ?? undefined }, { onDate })
    : openLimits(pathway).map((l) => ({ label: 'Limit' as const, text: limitLine(l, onDate) }));
  const backSearch = backTo ? { from: backTo } : undefined;
  const sinceLastLabel = previousSession?.payload.sinceLast
    ? SESSION_SINCE_LAST_OPTIONS.find((o) => o.value === previousSession.payload.sinceLast)?.label
    : null;

  return (
    <aside
      aria-label="Clinical context"
      data-testid="session-context-card"
      className="space-y-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 text-xs"
    >
      {picture ? (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Clinical picture</p>
          <p className="mt-0.5 text-sm font-semibold text-[var(--ink)]">
            {picture.impression || 'Active episode'}
            {picture.region ? ` · ${picture.region}` : ''}
          </p>
          <p className="mt-0.5 text-[var(--muted)]">
            {[picture.phase, `Assessed ${formatDateDMOrYear(picture.asOf)}`].filter(Boolean).join(' · ')}
          </p>
          {picture.reassessDue && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)] px-2.5 py-1.5 text-[var(--amber-strong)]">
              <span className="font-semibold">Re-assessment due</span>
              <Link
                to="/patients/$patientId/notes/new"
                params={{ patientId }}
                search={backSearch}
                className={`${linkChip} pointer-coarse:min-h-11`}
              >
                Start re-assessment →
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[var(--muted)]">No completed assessment on file yet.</p>
          <Link
            to="/patients/$patientId/notes/new"
            params={{ patientId }}
            search={{ ...(visitId ? { visitId } : {}), ...backSearch }}
            className={`${linkChip} pointer-coarse:min-h-11`}
          >
            {assessmentStarted ? 'Continue assessment →' : 'Start assessment →'}
          </Link>
        </div>
      )}

      {picture?.loadStatus && (
        <div
          data-testid="session-load-status"
          className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/70 p-2.5 text-[var(--ink)]"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Load status</p>
          <p className="mt-0.5 font-medium">
            {picture.loadStatus.text}{' '}
            <span className="font-normal text-[var(--muted)]">
              ({formatDateDMOrYear(picture.loadStatus.date)})
            </span>
          </p>
        </div>
      )}

      {alerts.length > 0 && (
        <div className="rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)]/70 p-2.5 text-[var(--amber-strong)]">
          <p className="text-[10px] font-bold uppercase tracking-wider">Precautions &amp; alerts</p>
          <ul className="mt-1 space-y-0.5">
            {alerts.map((a, i) => (
              <li key={i}>
                <strong>{a.label}:</strong> {a.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {problems.length > 1 && (
        <div data-testid="session-context-problems">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Problems</p>
          <ul className="mt-0.5 space-y-0.5 text-[var(--ink)]">
            {problems.map((p) => (
              <li key={p.key}>
                {p.label}
                <span className="font-num text-[var(--muted)]">
                  {p.pain.length > 0 ? ` · pain ${p.pain.slice(-3).map((s) => s.value).join(' → ')}` : ''}
                  {p.status === 'settled' ? ' · settled' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {problems.length < 2 && painTrend.length >= 2 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Pain trend (last 5)</p>
          <p className="font-num mt-0.5 font-semibold text-[var(--ink)]">{painTrend.join(' → ')}</p>
        </div>
      )}

      {previousSession && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Last visit ({formatDateDMOrYear(previousSession.clinicalDate ?? previousSession.note.updatedAt.slice(0, 10))})
          </p>
          <p className="mt-0.5 text-[var(--ink)]">
            {[
              typeof previousSession.payload.subjective.painNrs === 'number'
                ? `Pain ${previousSession.payload.subjective.painNrs}/10`
                : null,
              sinceLastLabel,
            ]
              .filter(Boolean)
              .join(' · ') || 'Recorded'}
          </p>
          {(previousSession.payload.intervention.treatments.length > 0 ||
            Boolean(previousSession.payload.intervention.exercises?.length) ||
            fmTreatmentLine(previousSession.payload.fm)) && (
            <p className="mt-0.5 text-[var(--muted)]">
              {[...previousSession.payload.intervention.treatments, ...exerciseNames(previousSession.payload.intervention.exercises), fmTreatmentLine(previousSession.payload.fm)]
                .filter(Boolean)
                .join(', ')}
            </p>
          )}
        </div>
      )}

      {picture && picture.goals.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Active goals</p>
          <ul className="mt-1 space-y-1 text-[var(--ink)]">
            {picture.goals.map((g, i) => (
              <li key={`${g.description}-${i}`}>
                • {g.description}
                {g.targetDate ? <span className="text-[var(--muted)]"> ({formatDateDMOrYear(g.targetDate)})</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">Home exercise program</p>
        <HomeProgramNoteLine patientId={patientId} startDate={visitDate} />
      </div>

      <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">Care setting</span>
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--paper)] p-0.5">
            {(
              [
                ['clinic', 'Clinic'],
                ['home', 'Home visit'],
              ] as [EpisodeCareSetting, string][]
            ).map(([val, label]) => (
              <Button
                key={val}
                type="button"
                disabled={readOnly}
                aria-pressed={careSetting === val}
                onClick={() => onChangeCareSetting(val)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  careSetting === val
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs ring-1 ring-[var(--border)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">Progress review</span>
          <select
            aria-label="Progress review cadence"
            disabled={readOnly}
            className={chipSelect}
            style={chipSelectChevron}
            value={cadenceKey(progressEvery)}
            onChange={(e) => {
              const found = CADENCE_OPTIONS.find((o) => o.value === e.target.value);
              if (found) onChangeProgressEvery(found.cadence);
            }}
          >
            {CADENCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        {picture?.progressReviewDue && (
          <p className="text-[11px] text-[var(--muted)]">
            {picture.progressReviewDue.noneYet
              ? `${picture.progressReviewDue.visitsSince} visits, no review yet`
              : `${picture.progressReviewDue.visitsSince} visits · ${picture.progressReviewDue.daysSince}d since last review`}
          </p>
        )}
      </div>

      {picture && (
        <Link
          to="/patients/$patientId/notes/$noteId"
          params={{ patientId, noteId: picture.noteId }}
          search={backSearch}
          className={linkChip}
        >
          Open latest assessment →
        </Link>
      )}
    </aside>
  );
}
