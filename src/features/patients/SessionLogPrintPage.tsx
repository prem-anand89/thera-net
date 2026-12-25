import { latestPathwayNote } from '@/domain/assessment/freshAssessment';
import { sessionSportsLines } from '@/domain/sports/printRows';
import { MORNING_AFTER_PRINT } from '@/domain/sports/postOp';
import type { Side } from '@/domain/sports/types';
import { problemsLine } from '@/domain/problems';
import { useEffect, useMemo, useState } from 'react';
import { fmTreatmentLine } from '@/domain/fm/fmPrint';
import { exercisesPrintLine } from '@/domain/sessionExercises';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PatientProfileBackTarget } from '@/app/router';
import { repos } from '@/services';
import { frontDeskNotes } from '@/services/frontDeskNotes';
import { useFrontDeskNotes } from './useFrontDeskNotes';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { LockedPrintScreen } from '@/features/settings/settingsShared';
import { clinicalDateFor } from '@/domain/assessment/clinicalPicture';
import { outcomeLine } from '@/domain/assessment/outcomes';
import { clinicTimezone } from '@/domain/clinicRegion';
import { editedAfterCompletionLine } from '@/domain/notePrintTitle';
import { formatDateDMY } from '@/domain/fiscalYear';
import { publicLogoUrl } from '@/lib/supabase';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { printedRegistrationNo } from '@/domain/documentIdentity';
import { entryText, hasSides } from '@/domain/sports/sessionMeasures';
import { btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import {
  ALL_SESSION_ASSESSMENT_OPTIONS,
  isProgressReviewPayload,
  PROGRESS_PLAN_OPTIONS,
  SESSION_HEP_ADHERENCE_OPTIONS,
  SESSION_PLAN_OPTIONS,
  SESSION_PROGRESSION_OPTIONS,
  SESSION_RESPONSE_OPTIONS,
  SESSION_SINCE_LAST_OPTIONS,
  upcastSessionPayload,
  type SessionNotePayload,
} from '@/domain/sessionNote';
import type { Clinic, ConsultationNote, Patient, Therapist } from '@/domain/types';

const ASSESSMENT_LABEL = new Map(ALL_SESSION_ASSESSMENT_OPTIONS.map((o) => [o.value, o.label]));
const PLAN_LABEL = new Map([...SESSION_PLAN_OPTIONS, ...PROGRESS_PLAN_OPTIONS].map((o) => [o.value, o.label]));
const SINCE_LAST_LABEL = new Map(SESSION_SINCE_LAST_OPTIONS.map((o) => [o.value, o.label]));
const HEP_LABEL = new Map(SESSION_HEP_ADHERENCE_OPTIONS.map((o) => [o.value, o.label]));
const PROGRESSION_LABEL = new Map(SESSION_PROGRESSION_OPTIONS.map((o) => [o.value, o.label]));
const RESPONSE_LABEL = new Map(SESSION_RESPONSE_OPTIONS.map((o) => [o.value, o.label]));
const MOBILITY_AID_LABEL: Record<string, string> = { frame: 'frame', crutches: 'crutches', stick: 'stick', none: 'no aid' };
const STAIRS_LABEL: Record<string, string> = {
  unable: 'unable',
  rail: 'with rail',
  step_to: 'step-to',
  reciprocal: 'reciprocal',
};

/** True for a periodic progress review (a session note with the review on). */
function isReviewSession(payload: SessionNotePayload): boolean {
  return (
    isProgressReviewPayload(payload) &&
    Boolean(
      payload.measures?.length ||
        payload.goalCheckins?.length ||
        payload.outcomes?.length ||
        payload.planOfCare ||
        payload.assessment
    )
  );
}

/** One compact line of the daily charting: safety, daily measures, response, HEP, memo, home block. '' when none. */
export function sessionDetailLine(payload: SessionNotePayload, side: Side | null = null, onDate?: string): string {
  const parts: string[] = [];
  const safety = payload.safety;
  if (safety && !safety.ok) {
    const flags = safety.flags.join(', ');
    parts.push(
      `Safety: ${flags || 'concern noted'}${safety.action ? ` → ${safety.action}` : ''}${safety.note ? ` (${safety.note})` : ''}`
    );
  }
  if (payload.morningAfter) parts.push(`After previous session: ${MORNING_AFTER_PRINT[payload.morningAfter]}`);
  const measures = (payload.measures ?? []).filter((m) => m.value || m.afterValue || hasSides(m));
  if (measures.length > 0) {
    parts.push(
      `Measures: ${measures
        .map((m) => `${m.name} ${entryText(m)}${m.painful ? ' (painful)' : ''}`)
        .join('; ')}`
    );
  }
  parts.push(...sessionSportsLines(payload, side, onDate));
  const tracked = (payload.trackedSymptoms ?? []).filter(
    (t) => t.label?.trim() && typeof t.value === 'number'
  );
  if (tracked.length > 0) {
    parts.push(
      `Symptoms: ${tracked
        .map((t) => {
          const unit = t.measure === 'per-week' ? '/wk' : '(0–10)';
          return `${t.label} ${typeof t.previousValue === 'number' ? `${t.previousValue} → ` : ''}${t.value} ${unit}`;
        })
        .join('; ')}`
    );
  }
  if (payload.sessionResponse) parts.push(`Response: ${RESPONSE_LABEL.get(payload.sessionResponse)}`);
  if (payload.intervention.progression) parts.push(`Progression: ${PROGRESSION_LABEL.get(payload.intervention.progression)}`);
  if (payload.hepAdherence) parts.push(`HEP: ${HEP_LABEL.get(payload.hepAdherence)}`);
  const home = payload.home;
  if (home) {
    const h: string[] = [];
    if (home.mobilityAid) h.push(`aid ${MOBILITY_AID_LABEL[home.mobilityAid] ?? home.mobilityAid}`);
    if (home.stairs) h.push(`stairs ${STAIRS_LABEL[home.stairs] ?? home.stairs}`);
    if (home.caregiverEducation?.length) h.push(`caregiver education: ${home.caregiverEducation.join(', ')}`);
    if (home.caregiverNote?.trim()) h.push(home.caregiverNote.trim());
    if (h.length > 0) parts.push(`Home visit: ${h.join('; ')}`);
  }
  const memo = payload.nextVisitMemo?.trim();
  if (memo) parts.push(`Next visit: ${memo}`);
  return parts.join(' · ');
}

function formatTreatmentsWithParams(payload: SessionNotePayload): string {
  const params = payload.intervention.params ?? {};
  const list = payload.intervention.treatments.map((tx) =>
    params[tx]?.trim() ? `${tx} (${params[tx].trim()})` : tx
  );
  const exercises = exercisesPrintLine(payload.intervention.exercises);
  if (exercises) list.push(exercises);
  const fm = fmTreatmentLine(payload.fm);
  if (fm) list.push(fm);
  const note = payload.intervention.note?.trim();
  if (note) list.push(note);
  return list.join(', ');
}

export interface SessionLogSession {
  note: ConsultationNote;
  payload: SessionNotePayload;
  /** Clinical visit date (YYYY-MM-DD) if linked to a visit, else note.updatedAt date. */
  clinicalDate: string;
  /** Last-edited date (YYYY-MM-DD) from note.updatedAt. */
  editedDate: string;
  /** The injured knee of the ACL pathway, for the symmetry of tests done at a session. */
  side: Side | null;
}

/** Shared derivation for both this page and InsurerPacketPage.tsx — one
 *  enrollment's completed session notes plus the deduped list of every
 *  therapist who treated across them. */
export function buildSessionLog(
  enrollmentNotes: readonly ConsultationNote[],
  therapists: readonly Therapist[],
  visitDates?: ReadonlyMap<string, string>,
  /** The clinic's time zone: a note's dates are read there, not in UTC or the device's zone. */
  timeZone?: string
): {
  sessions: SessionLogSession[];
  therapistById: Map<string, Therapist>;
  treatingTherapists: Therapist[];
} {
  const side = (latestPathwayNote(enrollmentNotes, enrollmentNotes[0]?.enrollmentId)?.assessmentPayload?.pathway as { side?: Side } | undefined)?.side ?? null;
  const sessions = enrollmentNotes
    .filter((n) => n.noteMode === 'session' && n.status === 'completed')
    .map((n) => ({
      note: n,
      payload: upcastSessionPayload(n.assessmentPayload ?? {}),
      clinicalDate: clinicalDateFor(n, visitDates, timeZone),
      editedDate: clinicalDateFor({ visitId: null, updatedAt: n.updatedAt }, undefined, timeZone),
      side,
    }))
    .sort(
      (a, b) =>
        a.clinicalDate.localeCompare(b.clinicalDate) ||
        a.note.updatedAt.localeCompare(b.note.updatedAt)
    );
  const therapistById = new Map(therapists.map((t) => [t.id, t]));
  const seen = new Map<string, Therapist>();
  for (const { note } of sessions) {
    const t = therapistById.get(note.therapistId);
    if (t && !seen.has(t.id)) seen.set(t.id, t);
  }
  return { sessions, therapistById, treatingTherapists: [...seen.values()] };
}

/**
 * The session log's letterhead-through-attestation content, with no
 * toolbar/back link of its own — extracted so InsurerPacketPage.tsx can
 * compose it alongside the heavy note and invoice sections in one print
 * job. SessionLogPrintPage wraps this with its own print toolbar.
 */
export function SessionLogContent({
  patient,
  clinic,
  sessions,
  therapistById,
  treatingTherapists,
  logoUrl,
  partnerLogoUrl,
  signatureUrl,
}: {
  patient: Patient;
  clinic: Clinic;
  sessions: SessionLogSession[];
  therapistById: Map<string, Therapist>;
  treatingTherapists: Therapist[];
  logoUrl: string | null;
  partnerLogoUrl: string | null;
  signatureUrl: string | null;
}) {
  const zone = clinicTimezone(clinic);
  return (
    <div className="doc-paper mx-auto max-w-3xl bg-[var(--surface)] p-8 print:max-w-none print:p-0">
      <PrintLetterhead
        clinic={clinic}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        registrationNo={printedRegistrationNo(clinic, null).letterhead}
      />

      <section className="mt-4 flex justify-between text-sm">
        <div>
          <p className="font-display font-semibold text-[var(--ink)]">{patient.name}</p>
          <p className="text-[var(--muted)]">Patient ID: {patient.mrno}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-[var(--ink)]">SESSION LOG</p>
          <p className="text-[var(--muted)]">
            {sessions.length} session{sessions.length === 1 ? '' : 's'}
          </p>
        </div>
      </section>

      {sessions.length === 0 ? (
        <p className="mt-6 text-sm text-[var(--muted)]">No completed session notes yet.</p>
      ) : (
        <>
          {/* Trend grid — structured columns only, so it stays a real
              matrix regardless of session count. */}
          <section className="mt-5 break-inside-avoid">
            <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Trend
            </h2>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--muted)]">
                    <th className="py-1 pr-2 font-semibold">Date</th>
                    <th className="py-1 pr-2 font-semibold">Therapist</th>
                    <th className="py-1 pr-2 font-semibold">Pain</th>
                    <th className="py-1 pr-2 font-semibold">Assessment</th>
                    <th className="py-1 pr-2 font-semibold">Plan</th>
                    <th className="py-1 font-semibold">Treatments</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map(({ note, payload, clinicalDate, editedDate }) => (
                    <tr key={note.id} className="border-t border-[var(--border)]">
                      <td className="py-1 pr-2 text-[var(--ink)]">
                        {formatDateDMY(clinicalDate)}
                        {editedDate !== clinicalDate && (
                          <span className="ml-1 text-[10px] text-[var(--muted)]">
                            (edited {formatDateDMY(editedDate)})
                          </span>
                        )}
                        {(() => {
                          const editedLine = editedAfterCompletionLine(note.editedAfterCompletionAt, zone);
                          return editedLine ? (
                            <span
                              data-testid="session-log-edited-after-completion"
                              className="block text-[10px] text-[var(--muted)]"
                            >
                              {editedLine}
                            </span>
                          ) : null;
                        })()}
                      </td>
                      <td className="py-1 pr-2 text-[var(--ink)]">
                        {therapistById.get(note.therapistId)?.name ?? '—'}
                      </td>
                      <td className="py-1 pr-2 text-[var(--ink)]">
                        {problemsLine(payload.problems) ||
                          (payload.subjective.painNrs != null ? `${payload.subjective.painNrs}/10` : '—')}
                      </td>
                      <td className="py-1 pr-2 text-[var(--ink)]">
                        {(payload.assessment && ASSESSMENT_LABEL.get(payload.assessment)) ||
                          (payload.sinceLast && SINCE_LAST_LABEL.get(payload.sinceLast)) ||
                          '—'}
                      </td>
                      <td className="py-1 pr-2 text-[var(--ink)]">
                        {payload.plan ? PLAN_LABEL.get(payload.plan) : '—'}
                      </td>
                      <td className="py-1 text-[var(--ink)]">
                        {formatTreatmentsWithParams(payload) || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Highlighted Progress Reviews (v1.1 noteDepth === 'progress' with review fields) */}
          {sessions.some(({ payload }) => isReviewSession(payload)) && (
            <section className="mt-5">
              <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Progress reviews
              </h2>
              <div className="mt-2 space-y-3">
                {sessions
                  .filter(({ payload }) => isReviewSession(payload))
                  .map(({ note, payload, clinicalDate, editedDate }) => (
                    <div
                      key={`rev-${note.id}`}
                      className="break-inside-avoid rounded-lg border border-[var(--teal)]/30 bg-[var(--teal-mist)]/50 p-3 text-xs"
                    >
                      <p className="font-semibold text-[var(--teal-strong)]">
                        {formatDateDMY(clinicalDate)}
                        {editedDate !== clinicalDate ? ` (edited ${formatDateDMY(editedDate)})` : ''} ·{' '}
                        {therapistById.get(note.therapistId)?.name ?? '—'}
                      </p>
                      {payload.measures?.some((m) => m.value || m.afterValue || hasSides(m)) && (
                        <p className="mt-1 text-[var(--ink)]">
                          <strong>Measures:</strong>{' '}
                          {payload.measures
                            .filter((m) => m.value || m.afterValue || hasSides(m))
                            .map((m) => `${m.name}: ${entryText(m)}`)
                            .join(' · ')}
                        </p>
                      )}
                      {payload.outcomes && payload.outcomes.length > 0 && (
                        <p className="mt-1 text-[var(--ink)]">
                          <strong>Outcomes:</strong>{' '}
                          {payload.outcomes
                            .map(outcomeLine)
                            .filter((l): l is NonNullable<typeof l> => l !== null)
                            .map((l) => (l.tail ? `${l.head} (${l.tail})` : l.head))
                            .join(' · ')}
                        </p>
                      )}
                      {payload.goalCheckins && payload.goalCheckins.length > 0 && (
                        <p className="mt-1 text-[var(--ink)]">
                          <strong>Goals:</strong>{' '}
                          {payload.goalCheckins
                            .map(
                              (g) =>
                                `${g.description ?? g.goalId}: ${
                                  g.status === 'on_track' ? 'on track' : g.status === 'achieved' ? 'achieved' : 'behind'
                                }`
                            )
                            .join(' · ')}
                        </p>
                      )}
                      {payload.assessment && (
                        <p className="mt-1 text-[var(--ink)]">
                          <strong>Impression:</strong> {ASSESSMENT_LABEL.get(payload.assessment) ?? payload.assessment}
                        </p>
                      )}
                      {payload.plan && (
                        <p className="mt-1 text-[var(--ink)]">
                          <strong>Plan of care:</strong> {PLAN_LABEL.get(payload.plan) ?? payload.plan}
                          {payload.planOfCare?.frequencyPerWeek ? ` (${payload.planOfCare.frequencyPerWeek}×/wk)` : ''}
                          {payload.planOfCare?.dischargeReason ? ` — ${payload.planOfCare.dischargeReason}` : ''}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* Daily charting beyond the trend grid — one compact line per session. */}
          {sessions.some(({ payload, side, clinicalDate }) => sessionDetailLine(payload, side, clinicalDate)) && (
            <section className="mt-5">
              <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Session details
              </h2>
              <div className="mt-2 space-y-1.5">
                {sessions
                  .filter(({ payload, side, clinicalDate }) => sessionDetailLine(payload, side, clinicalDate))
                  .map(({ note, payload, clinicalDate, side }) => (
                    <p key={`det-${note.id}`} className="break-inside-avoid text-xs text-[var(--ink)]">
                      <span className="font-semibold">{formatDateDMY(clinicalDate)}</span> — {sessionDetailLine(payload, side, clinicalDate)}
                    </p>
                  ))}
              </div>
            </section>
          )}

          {/* Narrative blocks — only sessions with a one-liner produce a
              block; a session documented purely by taps produces none. */}
          {sessions.some(({ payload }) => payload.subjective.oneLiner) && (
            <section className="mt-5">
              <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Notes
              </h2>
              <div className="mt-2 space-y-3">
                {sessions
                  .filter(({ payload }) => payload.subjective.oneLiner)
                  .map(({ note, payload, clinicalDate, editedDate }) => (
                    <div key={note.id} className="break-inside-avoid text-sm">
                      <p className="text-xs text-[var(--muted)]">
                        {formatDateDMY(clinicalDate)}
                        {editedDate !== clinicalDate ? ` (edited ${formatDateDMY(editedDate)})` : ''} ·{' '}
                        {therapistById.get(note.therapistId)?.name ?? '—'}
                      </p>
                      <p className="text-[var(--ink)]">{payload.subjective.oneLiner}</p>
                      {payload.plan && (
                        <p className="text-xs text-[var(--muted)]">
                          Plan: {PLAN_LABEL.get(payload.plan)}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* One certifying attestation signed by the clinic's authorised signatory — not a signature per row (a log can
              span several therapists; owner 2026-11-26: session logs keep the clinic signatory). */}
          <footer className="mt-12 border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
            <p className="text-[var(--ink)]">
              I certify the {sessions.length} session{sessions.length === 1 ? '' : 's'} above were
              delivered as recorded.
            </p>
            <div className="mt-3 flex items-end justify-between">
              <div>
                {treatingTherapists.map((t) => (
                  <p key={t.id}>
                    {t.name}
                    {printedRegistrationNo(clinic, t).signature && ` · Reg. No. ${printedRegistrationNo(clinic, t).signature}`}
                  </p>
                ))}
                <p>Generated {formatDateDMY(new Date().toISOString())}</p>
              </div>
              <div className="text-center">
                {signatureUrl ? (
                  <img
                    src={signatureUrl}
                    alt=""
                    className="mb-1 h-10 w-40 object-contain object-bottom"
                  />
                ) : (
                  <div className="mb-1 h-10 w-40 border-b border-[var(--border)]" />
                )}
                <p>Authorised signature</p>
                {clinic.signatoryName && <p className="font-semibold text-[var(--ink)]">{clinic.signatoryName}</p>}
              </div>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

/**
 * Multi-visit session log (C6) — one enrollment's completed session notes,
 * printed as a compact trend grid, narrative blocks for the sessions that
 * have anything to say, and a single certifying attestation. Not a
 * per-session print view (see the print guard in NotePrintPage.tsx) — this
 * page is the only print surface for session-note content.
 */
export function SessionLogPrintPage() {
  const clinic = useClinic();
  const { canPrintNotes, entitlementsLoading, role } = usePermissions();
  const { patientId, enrollmentId } = useParams({ strict: false }) as {
    patientId: string;
    enrollmentId: string;
  };
  const { from: backTo } = useSearch({ strict: false }) as { from?: PatientProfileBackTarget };
  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const localNotes = useLiveQuery(
    () => repos.consultationNotes.listByEnrollment(enrollmentId),
    [enrollmentId]
  );
  // Front desk holds no notes on the device: the server hands over the completed ones.
  const isFrontDesk = role === 'front_desk';
  const desk = useFrontDeskNotes(isFrontDesk && canPrintNotes ? () => frontDeskNotes.sessionLog(enrollmentId) : null, enrollmentId);
  const enrollmentNotes = isFrontDesk ? desk.notes : localNotes;
  const patientVisits = useLiveQuery(
    () => (repos.visits?.list ? repos.visits.list({ clinicId: clinic.id, patientId }) : Promise.resolve([])),
    [clinic.id, patientId]
  );
  const visitDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of patientVisits ?? []) {
      if (v.id && v.visitDate) map.set(v.id, v.visitDate);
    }
    return map;
  }, [patientVisits]);
  const [paper, setPaper] = useState<'A4' | 'A5'>('A4');

  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);
  const signatureUrl = useMemo(() => publicLogoUrl(clinic.signaturePath), [clinic.signaturePath]);

  useEffect(() => {
    if (!patient) return;
    const previousTitle = document.title;
    document.title = `${patient.name} - Session log`;
    return () => {
      document.title = previousTitle;
    };
  }, [patient]);

  const { sessions, therapistById, treatingTherapists } = useMemo(
    () => buildSessionLog(enrollmentNotes ?? [], therapists ?? [], visitDates, clinicTimezone(clinic)),
    [enrollmentNotes, therapists, visitDates, clinic]
  );

  if (!canPrintNotes) {
    // Direct URL visits get the same answer as the missing button; while the plan is still loading, show nothing rather than a false lock.
    return entitlementsLoading ? null : (
      <LockedPrintScreen feature="notePrinting" sectionLabel="Printing and PDF export of notes" />
    );
  }

  if (patient === undefined) {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Patient not found (or not yet synced).</div>
    );
  }

  // The log certifies its session count, so it must not show (or print) before the notes are in.
  if (isFrontDesk && !desk.notes) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>{desk.error ?? 'Loading the session log…'}</div>;
  }

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: ${paper}; margin: ${paper === 'A5' ? '10mm' : '16mm'}; }`}</style>

      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link
          to="/patients/$patientId"
          params={{ patientId: patient.id }}
          search={backTo ? { from: backTo } : undefined}
          className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
        >
          ← Back
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <select
            className={inputCls}
            value={paper}
            onChange={(e) => setPaper(e.target.value as 'A4' | 'A5')}
          >
            <option value="A4">A4</option>
            <option value="A5">A5</option>
          </select>
          <button type="button" className={btnPrimary} onClick={() => window.print()}>
            Print / Save PDF
          </button>
        </div>
      </div>

      <SessionLogContent
        patient={patient}
        clinic={clinic}
        sessions={sessions}
        therapistById={therapistById}
        treatingTherapists={treatingTherapists}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        signatureUrl={signatureUrl}
      />
    </div>
  );
}
