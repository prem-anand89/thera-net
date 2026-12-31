import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PatientProfileBackTarget } from '@/app/router';
import { repos } from '@/services';
import { frontDeskNotes } from '@/services/frontDeskNotes';
import { useFrontDeskNotes } from './useFrontDeskNotes';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { LockedPrintScreen } from '@/features/settings/settingsShared';
import { formatDateDMY } from '@/domain/fiscalYear';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { publicLogoUrl } from '@/lib/supabase';
import { NoSignatureHint } from '@/components/NoSignatureHint';
import { printedRegistrationNo, printedSignature } from '@/domain/documentIdentity';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { clinicTimezone } from '@/domain/clinicRegion';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import { notePrintTitle, savedLine } from '@/domain/notePrintTitle';
import { clinicalDateFor } from '@/domain/assessment/clinicalPicture';
import { printablePayload } from '@/domain/assessment/printModel';
import { noteCriteriaLine } from '@/domain/sports/noteReport';
import { upcastToV14 } from '@/domain/assessment/upcast';
import { AssessmentPrintDocument } from './assessment/print/AssessmentPrintDocument';
import { hasPrintableBodyMarks } from './assessment/print/PrintBodyMap';
import { btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import {
  REFERRING_SOURCE_LABELS,
  type Clinic,
  type ConsultationNote,
  type Patient,
  type Therapist,
} from '@/domain/types';
import {
  upcastPayload,
  outcomeInstrumentDef,
  frequencyLabel,
  outcomeTrend,
  RED_FLAG_ITEMS,
  YELLOW_FLAG_ITEMS,
  type CoreAssessmentPayload,
} from '@/domain/coreAssessment';
import { patientAge } from '@/domain/athleteProfile';

/** One label/value row; omitted entirely when value is empty — printed
 *  documents shouldn't carry blank placeholders for fields nobody filled. */
function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <p className="text-sm">
      <span className="text-[var(--muted)]">{label}: </span>
      <span className="text-[var(--ink)]">{value}</span>
    </p>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5 break-inside-avoid">
      <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        {title}
      </h2>
      <div className="mt-2 space-y-1">{children}</div>
    </section>
  );
}

/**
 * The heavy note's letterhead-through-footer content, with no toolbar/back
 * link of its own — extracted so InsurerPacketPage.tsx can compose it
 * alongside the session log and invoice sections in one print job, without
 * duplicating this ~300-line render. NotePrintPage wraps this with its own
 * print toolbar; this component only ever receives a heavy (non-session)
 * note — callers are responsible for that check (NotePrintPage's own
 * session guard above; InsurerPacketPage only ever fetches completed
 * initial/follow-up notes).
 */
export function NoteContent({
  note,
  patient,
  therapist,
  clinic,
  logoUrl,
  partnerLogoUrl,
  referredBy,
  includePageRules = false,
  includeBodyMap = true,
  includePsychosocial = false,
  condenseNormal = true,
  audience = 'clinical',
  visitDate,
  criteriaLine,
}: {
  note: ConsultationNote;
  patient: Patient;
  therapist: Therapist | undefined;
  clinic: Clinic;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
  referredBy?: string | null;
  /** True on standalone NotePrintPage; false when embedded inside InsurerPacketPage. */
  includePageRules?: boolean;
  /** v1.4 Assessment only: print toolbar "Include body map". */
  includeBodyMap?: boolean;
  /** v1.4 Assessment only: print toolbar "Include psychosocial notes" (default off). */
  includePsychosocial?: boolean;
  /** v1.4 Assessment only: print toolbar "Condense normal findings" (default on). */
  condenseNormal?: boolean;
  /** v1.4 Assessment only: `insurer` inside the insurer packet. */
  audience?: 'clinical' | 'insurer';
  /** The linked visit's date (YYYY-MM-DD), when known: the date the note prints. */
  visitDate?: string;
  /** ACL: how many criteria are met, counted from every test day. */
  criteriaLine?: string;
}) {
  // A clinical record is signed by the treating therapist: their own signature, or a blank line — never the clinic's
  // (documentIdentity.ts, owner 2026-11-26).
  const signer = printedSignature(clinic, therapist, 'clinical');
  const signatureUrl = publicLogoUrl(signer.imagePath);
  // A v1.4 Assessment prints through its own A4 AssessmentPrintDocument layout; the legacy layout below reads
  // v1.3 fields (screening.yellowFlags, history.anticoagulant …) that a v1.4 note does not have.
  const v14 =
    note.assessmentPayload?.version === PAYLOAD_VERSION_V14
      ? upcastToV14(note.assessmentPayload)
      : null;

  if (v14) {
    return (
      <AssessmentPrintDocument
        clinic={clinic}
        patient={patient}
        note={note}
        payload={v14}
        therapist={therapist}
        referredBy={referredBy}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        includePageRules={includePageRules}
        includeBodyMap={includeBodyMap}
        includePsychosocial={includePsychosocial}
        condenseNormal={condenseNormal}
        audience={audience}
        visitDate={visitDate}
        criteriaLine={criteriaLine}
      />
    );
  }

  const payload: CoreAssessmentPayload | null = note.assessmentPayload
    ? upcastPayload(note.assessmentPayload)
    : null;
  const cc = payload?.chiefComplaint;
  const h = payload?.history;
  const redFlagsPresent = payload
    ? RED_FLAG_ITEMS.filter((f) => payload.screening.redFlags[f] === 'yes')
    : [];
  const yellowFlagsPresent = payload
    ? YELLOW_FLAG_ITEMS.filter(
        (f) =>
          payload.screening.yellowFlags[f] === 'some-concern' ||
          payload.screening.yellowFlags[f] === 'significant-concern'
      )
    : [];
  const noteDate = visitDate || clinicalDateFor(note, undefined, clinicTimezone(clinic));
  const editedLine = savedLine(note, noteDate, clinicTimezone(clinic));

  return (
    <div className="doc-paper mx-auto max-w-3xl bg-[var(--surface)] p-8 print:max-w-none print:p-0">
      <PrintLetterhead
        clinic={clinic}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        registrationNo={printedRegistrationNo(clinic, null).letterhead}
        hideGst
      />

      {/* Note meta + patient */}
      <section className="mt-4 flex justify-between text-sm">
        <div>
          <p className="font-display font-semibold text-[var(--ink)]">{patient.name}</p>
          <p className="text-[var(--muted)]">Patient ID: {patient.mrno}</p>
          {(patientAge(patient) != null || patient.sex) && (
            <p className="text-[var(--muted)]">
              {[patientAge(patient) != null ? `${patientAge(patient)}y` : null, patient.sex]
                .filter(Boolean)
                .join(' / ')}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-[var(--ink)]">CLINICAL NOTE</p>
          <p className="text-[var(--muted)]">{formatDateDMY(noteDate)}</p>
          {note.noteMode && (
            <p className="text-[var(--muted)]">
              {note.noteMode === 'initial' ? 'Initial Evaluation' : 'Follow-up'}
            </p>
          )}
          <p
            className="mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
            style={
              note.status === 'completed'
                ? { background: 'var(--moss-light)', color: 'var(--moss-strong)' }
                : { background: 'var(--amber-light)', color: 'var(--amber)' }
            }
          >
            {note.status === 'completed' ? 'COMPLETED' : note.status.toUpperCase()}
          </p>
          {editedLine && (
            <p
              data-testid="note-edited-after-completion"
              className="mt-1 text-[11px] text-[var(--muted)]"
            >
              {editedLine}
            </p>
          )}
        </div>
      </section>

      {payload?.referral && (payload.referral.referringPhysician || payload.referral.diagnosis) && (
        <Section title="Referral & Diagnosis">
          <Row label="Referring physician" value={payload.referral.referringPhysician} />
          <Row label="Physician reg. no." value={payload.referral.physicianRegistrationNo} />
          <Row
            label="Referral date"
            value={
              payload.referral.referralDate ? formatDateDMY(payload.referral.referralDate) : null
            }
          />
          <Row label="Diagnosis" value={payload.referral.diagnosis} />
          <Row label="ICD-10 code" value={payload.referral.diagnosisIcdCode} />
        </Section>
      )}

      {!payload && note.notesText && (
        <Section title="Note">
          <p className="whitespace-pre-wrap text-sm text-[var(--ink)]">{note.notesText}</p>
        </Section>
      )}

      {payload && cc && h && (
        <>
          <Section title="Chief Complaint">
            <Row label="Region" value={cc.anatomicalRegion || null} />
            <Row label="Presenting problem" value={cc.presentingProblem} />
            <Row label="Primary complaint" value={cc.primaryComplaint.join(', ')} />
            <Row
              label="Onset"
              value={
                cc.onset === 'post-surgical' && cc.postSurgical
                  ? `Post-surgical — ${cc.postSurgical.surgeryType || 'surgery'}${cc.postSurgical.surgeryDate ? ` on ${dmy(cc.postSurgical.surgeryDate)}` : ''}${cc.postSurgical.postOpWeek != null && /^\d{4}-\d{2}-\d{2}$/.test(cc.postSurgical.surgeryDate ?? '') ? ` (post-op week ${cc.postSurgical.postOpWeek})` : ''}`
                  : cc.onset || null
              }
            />
            <Row label="Occupation" value={cc.occupation} />
            <Row label="Activity" value={cc.activity} />
            <Row label="Trend" value={cc.trend || null} />
          </Section>

          <Section title="History">
            <Row label="Medical conditions" value={h.medicalConditions.join(', ')} />
            <Row label="Medications" value={h.medications} />
            <Row label="Allergies" value={h.allergies} />
            <Row
              label="On blood thinner"
              value={h.anticoagulant.onBloodThinner ? h.anticoagulant.details || 'Yes' : null}
            />
            <Row
              label="Implants"
              value={
                h.implants.present
                  ? `${h.implants.type ?? 'Present'}${h.implants.details ? ` — ${h.implants.details}` : ''}`
                  : null
              }
            />
            {h.surgeries.length > 0 && (
              <Row
                label="Prior surgeries"
                value={h.surgeries
                  .map((s) => `${s.procedure} (${s.date || 'date unknown'})`)
                  .join('; ')}
              />
            )}
          </Section>

          {(redFlagsPresent.length > 0 || yellowFlagsPresent.length > 0) && (
            <Section title="Screening">
              {redFlagsPresent.length > 0 && (
                <p className="text-sm">
                  <span className="font-semibold text-[var(--rust)]">Red flags: </span>
                  <span className="text-[var(--ink)]">{redFlagsPresent.join(', ')}</span>
                </p>
              )}
              {yellowFlagsPresent.length > 0 && (
                <p className="text-sm">
                  <span className="font-semibold text-[var(--amber-strong)]">Yellow flags: </span>
                  <span className="text-[var(--ink)]">{yellowFlagsPresent.join(', ')}</span>
                </p>
              )}
            </Section>
          )}

          {(payload.painProfile.nrs.current != null || payload.painProfile.pattern) && (
            <Section title="Pain Profile">
              <Row
                label="NRS"
                value={
                  payload.painProfile.nrs.current != null
                    ? `${payload.painProfile.nrs.current}/10${payload.painProfile.nrs.best != null ? ` (best ${payload.painProfile.nrs.best}` : ''}${payload.painProfile.nrs.worst != null ? `${payload.painProfile.nrs.best != null ? ', ' : ' ('}worst ${payload.painProfile.nrs.worst})` : payload.painProfile.nrs.best != null ? ')' : ''}`
                    : null
                }
              />
              <Row label="Pattern" value={payload.painProfile.pattern || null} />
              <Row label="Aggravating" value={payload.painProfile.aggravating} />
              <Row label="Easing" value={payload.painProfile.easing} />
            </Section>
          )}

          {payload.functionalStatus.activities.length > 0 && (
            <Section title="Functional Status (PSFS)">
              {payload.functionalStatus.activities.map((a, i) => (
                <Row key={i} label={a.label} value={`${a.baseline} → ${a.current} / 10`} />
              ))}
            </Section>
          )}

          {(payload.objective.rom.length > 0 ||
            payload.objective.strength.length > 0 ||
            payload.objective.specialTests.length > 0) && (
            <Section title="Objective">
              {payload.objective.rom.map((r, i) => (
                <Row
                  key={`rom-${i}`}
                  label={`ROM — ${r.movement}${r.side ? ` (${r.side})` : ''}`}
                  value={`Active ${r.active ?? '—'}${r.unit}, Passive ${r.passive ?? '—'}${r.unit}`}
                />
              ))}
              {payload.objective.strength.map((s, i) => (
                <Row
                  key={`str-${i}`}
                  label={`Strength — ${s.movement}${s.side ? ` (${s.side})` : ''}`}
                  value={s.grade}
                />
              ))}
              {payload.objective.specialTests.map((t, i) => (
                <Row key={`test-${i}`} label={t.testId} value={t.result} />
              ))}
            </Section>
          )}

          <Section title="Treatment">
            <Row
              label="Manual therapy"
              value={payload.treatment.session.manualTherapy.join(', ')}
            />
            <Row
              label="Therapeutic exercise"
              value={payload.treatment.session.therapeuticExercise.join(', ')}
            />
            <Row label="Modalities" value={payload.treatment.session.modalities.join(', ')} />
            <Row
              label="Duration"
              value={payload.treatment.session.duration || payload.treatment.session.timeSpent}
            />
            <Row label="Response" value={payload.treatment.session.response || null} />
            <Row
              label="Weight-bearing"
              value={
                payload.treatment.session.weightBearing
                  ? `${payload.treatment.session.weightBearing.toUpperCase()}${payload.treatment.session.pwbPercentage != null ? ` (${payload.treatment.session.pwbPercentage}%)` : ''}`
                  : null
              }
            />
            <Row
              label="Brace"
              value={
                payload.treatment.session.brace && payload.treatment.session.brace !== 'none'
                  ? `${payload.treatment.session.brace}${payload.treatment.session.lockedDegrees ? ` at ${payload.treatment.session.lockedDegrees}` : ''}`
                  : null
              }
            />
            <Row label="Wound status" value={payload.treatment.session.woundStatus ?? null} />
            <Row
              label="Suture status"
              value={
                payload.treatment.session.sutureStatus &&
                payload.treatment.session.sutureStatus !== 'na'
                  ? payload.treatment.session.sutureStatus
                  : null
              }
            />
            <Row label="Notes" value={payload.treatment.notes} />
          </Section>

          {payload.hep.compliance && (
            <Section title="Home Exercise Program">
              <Row label="Compliance" value={payload.hep.compliance} />
            </Section>
          )}

          <Section title="Plan">
            <Row label="Phase" value={payload.plan.phase || null} />
            <Row
              label="Frequency"
              value={frequencyLabel(payload.plan.frequencyPerWeek, payload.plan.durationWeeks)}
            />
            <Row label="Estimated sessions" value={payload.plan.estimatedSessions} />
            {payload.plan.goals.length > 0 && (
              <Row
                label="Goals"
                value={payload.plan.goals
                  .map((g) => g.text)
                  .filter(Boolean)
                  .join('; ')}
              />
            )}
            <Row label="Patient education" value={payload.plan.patientEducation.join(', ')} />
          </Section>

          {payload.outcomeTracking && payload.outcomeTracking.instruments.length > 0 && (
            <Section title="Outcome Tracking">
              {payload.outcomeTracking.instruments.map((entry, i) => {
                const def = outcomeInstrumentDef(entry.instrumentId);
                const trend =
                  entry.previousScore != null
                    ? outcomeTrend(entry.direction, entry.previousScore, entry.latestScore)
                    : entry.trend;
                return (
                  <Row
                    key={i}
                    label={def?.label ?? entry.instrumentId}
                    value={`${entry.previousScore != null ? `${entry.previousScore} → ` : ''}${entry.latestScore}${trend ? ` (${trend})` : ''}`}
                  />
                );
              })}
            </Section>
          )}

          {payload.freeNotes && (
            <Section title="Additional Notes">
              <p className="whitespace-pre-wrap text-sm text-[var(--ink)]">{payload.freeNotes}</p>
            </Section>
          )}
        </>
      )}

      {/* Footer */}
      <footer className="mt-12 flex items-end justify-between border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
        <div>
          <p>Dated {formatDateDMY(noteDate)}</p>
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
          <p>Signature</p>
          {therapist && !signer.imagePath && <NoSignatureHint name={therapist.name} />}
          {signer.name && <p className="font-semibold text-[var(--ink)]">{signer.name}</p>}
          {signer.detail && <p>{signer.detail}</p>}
        </div>
      </footer>
    </div>
  );
}

export function NotePrintPage() {
  const clinic = useClinic();
  const { canPrintNotes, entitlementsLoading, role } = usePermissions();
  const { noteId } = useParams({ strict: false }) as { noteId: string };
  const { from: backTo, returnToNote } = useSearch({ strict: false }) as {
    from?: PatientProfileBackTarget;
    returnToNote?: '1';
  };
  const localNote = useLiveQuery(() => repos.consultationNotes.get(noteId), [noteId]);
  // Front desk holds no notes on the device: the server hands over this one, and only while it is completed.
  const isFrontDesk = role === 'front_desk';
  const desk = useFrontDeskNotes(isFrontDesk && canPrintNotes ? () => frontDeskNotes.forPrint(noteId) : null, noteId);
  const note = isFrontDesk ? desk.notes?.[0] : localNote;
  const patient = useLiveQuery(
    () => (note ? repos.patients.get(note.patientId) : undefined),
    [note?.patientId]
  );
  const visit = useLiveQuery(
    () => (note?.visitId ? repos.visits.get(note.visitId) : undefined),
    [note?.visitId]
  );
  const noteDate = note ? visit?.visitDate || clinicalDateFor(note, undefined, clinicTimezone(clinic)) : '';
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  // Only an ACL note needs the other visits: its criteria are counted from every test day.
  const aclNote = Boolean(note?.assessmentPayload?.pathway);
  const aclNotes = useLiveQuery(
    () => (aclNote && note && repos.consultationNotes.listByPatient ? repos.consultationNotes.listByPatient(clinic.id, note.patientId) : Promise.resolve([])),
    [aclNote, clinic.id, note?.patientId]
  );
  const aclVisits = useLiveQuery(
    () => (aclNote && note ? repos.visits.list({ clinicId: clinic.id, patientId: note.patientId }) : Promise.resolve([])),
    [aclNote, clinic.id, note?.patientId]
  );
  const criteriaLine = useMemo(
    () => (aclNote ? noteCriteriaLine({ note: note ?? undefined, notes: aclNotes, visits: aclVisits, timezone: clinicTimezone(clinic) }) : undefined),
    [aclNote, note, aclNotes, aclVisits, clinic]
  );
  const referringSources = useLiveQuery(
    () => repos.referringSourceCatalog.list(clinic.id),
    [clinic.id]
  );
  const [paper, setPaper] = useState<'A4' | 'A5'>('A4');
  // Print-only choice, never stored in the note: a text-only report for a referral letter.
  const [includeBodyMap, setIncludeBodyMap] = useState(true);
  // Print-only, never stored: the therapist decides whether yellow-flag notes go on this copy (owner, 2026-11-27).
  const [includePsychosocial, setIncludePsychosocial] = useState(false);
  // Print-only, never stored: fold runs of normal range-of-motion and 5/5 strength rows into one line (default on).
  const [condenseNormal, setCondenseNormal] = useState(true);

  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(
    () => publicLogoUrl(clinic.partnerHospitalLogoPath),
    [clinic.partnerHospitalLogoPath]
  );

  useEffect(() => {
    if (!note || !patient) return;
    const previousTitle = document.title;
    // "Save as PDF" file name: patient, MRN, type and date (clinic's zone) so files never overwrite each other.
    document.title = notePrintTitle({
      patientName: patient.name,
      mrno: patient.mrno,
      noteMode: note.noteMode,
      isV14: note.assessmentPayload?.version === PAYLOAD_VERSION_V14,
      phase: (note.assessmentPayload as { plan?: { phase?: string } } | null)?.plan?.phase,
      checkup: Boolean((note.assessmentPayload as { checkup?: boolean } | null)?.checkup),
      date: noteDate,
    });
    return () => {
      document.title = previousTitle;
    };
  }, [note, patient, noteDate]);

  if (!canPrintNotes) {
    // Direct URL visits get the same answer as the missing button; while the plan is still loading, show nothing rather than a false lock.
    return entitlementsLoading ? null : (
      <LockedPrintScreen
          feature="notePrinting"
          sectionLabel="Printing and PDF export of notes"
        />
    );
  }

  if (!note || patient === undefined) {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>
        {!isFrontDesk
          ? 'Note not found (or not yet synced).'
          : (desk.error ?? (desk.notes && !note ? 'This note is not completed yet, so only the therapist can print it.' : 'Loading the note…'))}
      </div>
    );
  }

  if (note.noteMode === 'session') {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>
        Session notes print from the multi-visit session log, not individually.{' '}
        <Link
          to="/patients/$patientId"
          params={{ patientId: patient.id }}
          search={backTo ? { from: backTo } : undefined}
          className="underline"
        >
          ← Back
        </Link>
      </div>
    );
  }

  const therapist = therapists?.find((t) => t.id === note.therapistId);
  const isV14 = note.assessmentPayload?.version === PAYLOAD_VERSION_V14;
  const referredBy = resolveReferredBy(patient, referringSources);
  const hasPsychosocial = Boolean(
    isV14 &&
    ((note.assessmentPayload as { chiefComplaint?: { psychosocial?: unknown[] } } | null)
      ?.chiefComplaint?.psychosocial?.length ?? 0) > 0
  );
  const hasBodyMarks =
    isV14 && note.assessmentPayload
      ? hasPrintableBodyMarks(
          printablePayload(upcastToV14(note.assessmentPayload)),
          noteDate
        )
      : false;

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      {!isV14 && (
        <style>{`@page { size: ${paper}; margin: ${paper === 'A5' ? '10mm' : '16mm'}; }`}</style>
      )}

      <div
        className={`no-print mx-auto flex ${isV14 ? 'max-w-[210mm]' : 'max-w-3xl'} flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}
      >
        {returnToNote === '1' || note.status === 'draft' ? (
          <>
            <Link
              to="/patients/$patientId/notes/$noteId"
              params={{ patientId: patient.id, noteId: note.id }}
              search={backTo ? { from: backTo } : undefined}
              className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
            >
              ← Back to assessment
            </Link>
            <Link
              to="/patients/$patientId"
              params={{ patientId: patient.id }}
              search={backTo ? { from: backTo } : undefined}
              className="px-2 py-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:underline"
            >
              Patient profile
            </Link>
          </>
        ) : (
          <Link
            to="/patients/$patientId"
            params={{ patientId: patient.id }}
            search={backTo ? { from: backTo } : undefined}
            className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
          >
            ← Back
          </Link>
        )}
        <div className="ml-auto flex items-center gap-2">
          {!isV14 && (
            <select
              className={inputCls}
              value={paper}
              onChange={(e) => setPaper(e.target.value as 'A4' | 'A5')}
            >
              <option value="A4">A4</option>
              <option value="A5">A5</option>
            </select>
          )}
          {hasPsychosocial && (
            <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)]">
              <input
                type="checkbox"
                checked={includePsychosocial}
                onChange={(e) => setIncludePsychosocial(e.target.checked)}
                className="h-4 w-4 accent-[var(--teal)]"
              />
              Include psychosocial notes
            </label>
          )}
          {isV14 && (
            <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)]">
              <input
                type="checkbox"
                checked={condenseNormal}
                onChange={(e) => setCondenseNormal(e.target.checked)}
                className="h-4 w-4 accent-[var(--teal)]"
              />
              Condense normal findings
            </label>
          )}
          {hasBodyMarks && (
            <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)]">
              <input
                type="checkbox"
                checked={includeBodyMap}
                onChange={(e) => setIncludeBodyMap(e.target.checked)}
                className="h-4 w-4 accent-[var(--teal)]"
              />
              Include body map
            </label>
          )}
          <button type="button" className={btnPrimary} onClick={() => window.print()}>
            Print / Save PDF
          </button>
        </div>
      </div>

      <NoteContent
        note={note}
        patient={patient}
        therapist={therapist}
        clinic={clinic}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        referredBy={referredBy}
        includePageRules={isV14}
        includeBodyMap={includeBodyMap}
        includePsychosocial={includePsychosocial}
        condenseNormal={condenseNormal}
        visitDate={visit?.visitDate}
        criteriaLine={criteriaLine}
      />
    </div>
  );
}

/** "Referred by" as printed: the clinic's referral source name (or the built-in label) and any detail typed. */
export function resolveReferredBy(
  patient: Pick<Patient, 'referringSourceId' | 'referringSource' | 'referringSourceDetail'>,
  referringSources: readonly { id: string; name: string }[] | undefined
): string | null {
  const matched = patient.referringSourceId
    ? referringSources?.find((s) => s.id === patient.referringSourceId)?.name
    : patient.referringSource
      ? REFERRING_SOURCE_LABELS[patient.referringSource]
      : undefined;
  return [matched, patient.referringSourceDetail?.trim()].filter(Boolean).join(' — ') || null;
}
