// The ACL phase report: one clinical page (athlete, surgeon, referrer and file all read the same report),
// built from a completed note and the notes before it. Nothing is stored; see `domain/sports/report.ts`.
import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PatientProfileBackTarget } from '@/app/router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { LockedPrintScreen } from '@/features/settings/settingsShared';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { NoSignatureHint } from '@/components/NoSignatureHint';
import { printedRegistrationNo, printedSignature } from '@/domain/documentIdentity';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import { ageFromDateOfBirth, athleteLine } from '@/domain/athleteProfile';
import { clinicTimezone } from '@/domain/clinicRegion';
import { loadEpisodeNotes } from '@/domain/sports/episode';
import { latestPathwayNote } from '@/domain/assessment/freshAssessment';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { reportPayloadOf } from '@/domain/sports/sessionPathway';
import { noteClinicalDate } from '@/domain/sports/readMeasure';
import { clearedEarly, clearedWithGoalsOpen } from '@/domain/sports/clearance';
import { buildPhaseReport, clearanceLevelLabel, clearanceOutcomeLabel, MILESTONE_LABELS, reportDate, type PhaseReport, type ReportTestRow } from '@/domain/sports/report';
import { publicLogoUrl } from '@/lib/supabase';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { repos } from '@/services';
import type { Clinic, Patient, Therapist } from '@/domain/types';

/** A4, with the patient and "Page n of m" in the bottom margin of every page (Chrome / Edge print). */
const cssText = (t: string) => t.replace(/[\\"\n]/g, ' ');
const pageCss = (name: string, mrno: string) =>
  `@page { size: A4; margin: 14mm 14mm 18mm; @bottom-left { content: "${cssText(name)} · ${cssText(mrno)} · ACL phase report"; font-size: 8pt; color: #666; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 8pt; color: #666; } }`;

const H2 = 'border-b border-[var(--doc-rule)] pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]';
const SECTION = 'mt-4 break-inside-avoid';
const TH = 'py-0.5 pr-2 text-left text-[11px] font-medium text-[var(--muted)]';
const num = (n: number | undefined) => (n === undefined ? '—' : String(Math.round(n * 10) / 10));
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 10) / 10}%`);
// The mark is part of the text, so a black-and-white print still tells Met from Not met.
const GATE: Record<string, { mark: string; word: string; tone: string }> = {
  met: { mark: '✓', word: 'Met', tone: 'text-[var(--teal-strong)]' },
  not_met: { mark: '✗', word: 'Not met', tone: 'text-[var(--rust)]' },
  not_tested: { mark: '–', word: 'Not tested', tone: 'text-[var(--muted)]' },
};

function Stepper({ report }: { report: PhaseReport }) {
  return (
    <ol className="mt-2 flex flex-wrap items-center gap-1 text-xs" aria-label="Rehab phases" data-testid="report-stepper">
      {report.header.steps.map((s, i) => (
        <li key={s.phase} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden="true" className="text-[var(--border)]">—</span>}
          <span
            aria-current={s.state === 'current' ? 'step' : undefined}
            className={s.state === 'current' ? 'rounded-full bg-[var(--teal)] px-2.5 py-0.5 font-semibold text-white' : s.state === 'done' ? 'px-1 font-medium text-[var(--teal-strong)]' : 'px-1 text-[var(--muted)]'}
          >
            {s.state === 'done' ? `${s.phase} ✓` : s.state === 'unseen' ? `${s.phase} –` : s.state === 'current' ? `${s.phase} ${s.name}` : s.phase}
          </span>
        </li>
      ))}
      {report.header.steps.some((s) => s.state === 'unseen') && <li className="pl-2 text-[var(--muted)]">– not seen at this clinic</li>}
    </ol>
  );
}

function TestsTable({ rows, target, side, nonOperative }: { rows: ReportTestRow[]; target: number; side: 'R' | 'L'; nonOperative?: boolean }) {
  const word = nonOperative ? 'Injured' : 'Operated';
  const other = side === 'R' ? 'L' : 'R';
  return (
    <>
      <table className="mt-1 w-full text-[12px]" data-testid="report-tests">
        <thead>
          <tr>
            <th className={TH}>Test</th>
            <th className={TH}>{word} ({side})</th>
            <th className={TH}>Other ({other})</th>
            <th className={TH}>Symmetry</th>
            <th className={TH}>vs healthy baseline</th>
            <th className={TH}>Date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const below = r.lsi !== null && r.lsi < target;
            return (
              <tr key={`${r.measureId}-${r.fatigued}`} className="break-inside-avoid border-t border-[var(--border)] align-top">
                <td className="py-0.5 pr-2">
                  {r.name}{r.fatigued ? ` (fatigued${r.protocol ? `: ${r.protocol}` : ''})` : ''}
                  {r.method ? <span className="block text-[10.5px] text-[var(--muted)]">{r.method}</span> : null}
                </td>
                <td className="pr-2 tabular-nums">
                  {r.sides === 'bilateral' ? (r.involved === undefined ? '—' : `${num(r.involved)} ${r.unit}`) : r.grade ?? (r.value === undefined ? '—' : `${num(r.value)} ${r.unit}`)}
                </td>
                <td className="pr-2 tabular-nums">{r.sides === 'bilateral' && r.uninvolved !== undefined ? `${num(r.uninvolved)} ${r.unit}` : '—'}</td>
                <td className={`pr-2 tabular-nums ${below ? 'font-semibold text-[var(--amber-strong)]' : ''}`}>
                  {pct(r.lsi)}{below ? ' ▼' : ''}
                  {r.trend.length >= 2 ? <span className="block text-[10.5px] font-normal text-[var(--muted)]" data-testid="report-trend">{r.trend.map((n) => Math.round(n)).join(' → ')}</span> : null}
                </td>
                <td className="pr-2 tabular-nums">{pct(r.vsBaseline)}</td>
                <td className="tabular-nums">{reportDate(r.date)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-[10.5px] text-[var(--muted)]" data-testid="report-basis">
        {word} and other are the values compared: the best trial for strength, the mean of the trials for everything else. Symmetry is {word.toLowerCase()} ÷ other; ▼ is below the {target}% target; the line under it is the last readings, oldest first.
      </p>
    </>
  );
}

/** The page itself. */
export function SportsReportDocument({ report, clinic, patient, patientLine, targetLine, therapist, logoUrl, partnerLogoUrl }: {
  report: PhaseReport;
  clinic: Clinic;
  patient: Patient;
  /** Age, sex, sport and level in one line. */
  patientLine?: string;
  /** The athlete's target event, e.g. "Target: State league, 15 Mar 2027". */
  targetLine?: string;
  therapist: Therapist | undefined;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
}) {
  const signer = printedSignature(clinic, therapist, 'clinical');
  const signatureUrl = publicLogoUrl(signer.imagePath);
  const h = report.header;
  return (
    <div className="doc-paper mx-auto max-w-[210mm] bg-[var(--surface)] p-8 text-[13px] print:max-w-none print:p-0" data-testid="sports-report-page">
      <PrintLetterhead clinic={clinic} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} registrationNo={printedRegistrationNo(clinic, null).letterhead} hideGst />
      <section className="mt-3 flex justify-between text-sm">
        <div>
          <p className="font-display font-semibold text-[var(--ink)]">{patient.name}</p>
          <p className="text-[var(--muted)]">Patient ID: {patient.mrno}</p>
          {patientLine ? <p className="text-[var(--muted)]" data-testid="report-patient-line">{patientLine}</p> : null}
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-[var(--ink)]">{report.title}</p>
          <p className="text-[var(--muted)]">{reportDate(h.noteDate)}</p>
        </div>
      </section>

      <section className="mt-3 rounded border border-[var(--border)] px-3 py-2 text-sm" data-testid="report-header">
        <p className="font-semibold text-[var(--ink)]">
          {h.side} knee ({h.sideCode}) · {h.kindLabel}
          {h.graft ? ` · ${h.graft} graft` : ''}
        </p>
        <p className="text-[var(--ink)]">
          {h.surgeryDate ? `Surgery ${h.surgeryApproximate ? '~' : ''}${reportDate(h.surgeryDate)}` : h.nonOperative ? 'No surgery' : 'No surgery date'}
          {h.weeks !== null ? ` · ${h.weeks} weeks since surgery` : ''}
          {h.surgeon ? ` · Surgeon: ${h.surgeon}` : ''}
        </p>
        {(h.injuryDate || h.mechanism) && (
          <p className="text-[var(--ink)]" data-testid="report-injury">
            {h.injuryDate ? `Injury ${reportDate(h.injuryDate)}` : 'Injury'}
            {h.mechanism ? ` · ${h.mechanism}` : ''}
          </p>
        )}
        {targetLine ? <p className="text-[var(--ink)]" data-testid="report-target">{targetLine}</p> : null}
        <Stepper report={report} />
      </section>

      <p className="mt-2 rounded bg-[var(--teal-mist)] px-3 py-1.5 text-sm font-semibold text-[var(--ink)]" data-testid="report-summary-line">{report.summaryLine}</p>

      {report.reinjury && <p className="mt-2 text-sm font-semibold text-[var(--ink)]" data-testid="report-reinjury">{report.reinjury}</p>}

      {(report.clearance || report.limits) && (
        <section className={`${SECTION} rounded bg-[var(--amber-light)] px-3 py-2`} data-testid="report-clearance">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--amber-strong)]">Limits and clearance</h2>
          <div className="mt-1 space-y-0.5 text-sm text-[var(--ink)]">
            {report.clearance && (
              <p>
                <span className="font-semibold">Return to sport: {clearanceOutcomeLabel(report.clearance.outcome)}</span>
                {report.clearance.level ? ` · ${clearanceLevelLabel(report.clearance.level).toLowerCase()}` : ''}
                {clearedWithGoalsOpen(report.clearance) ? ` · ${clearedWithGoalsOpen(report.clearance)}` : ''}
                {clearedEarly(report.clearance) ? ` · ${clearedEarly(report.clearance)}` : ''}
                {` · confirmed by ${report.clearance.by}, ${reportDate(report.clearance.date)}`}
              </p>
            )}
            {report.limits && <p>Limits: {report.limits}</p>}
          </div>
        </section>
      )}

      {report.impression && (
        <section className={SECTION} data-testid="report-impression">
          <h2 className={H2}>Physiotherapist&rsquo;s summary</h2>
          <div className="mt-1 space-y-0.5 text-sm text-[var(--ink)]">
            {(report.impression.workingDiagnosis || report.impression.prognosis || report.impression.irritability) && (
              <p>
                {[
                  report.impression.workingDiagnosis ? `Working diagnosis: ${report.impression.workingDiagnosis}` : null,
                  report.impression.prognosis ? `Prognosis: ${report.impression.prognosis}` : null,
                  report.impression.irritability ? `Irritability: ${report.impression.irritability}` : null,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
            {report.impression.reasoning && <p>{report.impression.reasoning}</p>}
          </div>
        </section>
      )}

      {report.gates.length > 0 && (
        <section className={SECTION} data-testid="report-gates">
          <h2 className={H2}>Criteria for phase {report.phase}: {report.phaseName}</h2>
          <table className="mt-1 w-full text-[12px]">
            <thead>
              <tr><th className={TH}>Criterion</th><th className={TH}>Result</th><th className={TH}>Status</th></tr>
            </thead>
            <tbody>
              {report.gates.map((g) => {
                const st = GATE[g.status];
                return (
                  <tr key={g.label} className="border-t border-[var(--border)]">
                    <td className="py-0.5 pr-2">{g.label}</td>
                    <td className="pr-2 tabular-nums">{g.value ?? '—'}</td>
                    <td className={`${g.status === 'not_tested' ? 'font-semibold' : 'font-medium'} ${st.tone}`}>{st.mark} {st.word}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {report.gates.some((g) => g.status === 'not_tested') && <p className="mt-1 text-[10.5px] text-[var(--muted)]">A criterion that has not been tested counts as not yet met.</p>}
        </section>
      )}

      {report.tests.length > 0 && (
        <section className="mt-4" data-testid="report-test-section">
          <h2 className={H2}>Test results</h2>
          <TestsTable rows={report.tests} target={h.lsiTarget} side={h.sideCode} nonOperative={h.nonOperative} />
        </section>
      )}

      {report.questionnaires.length > 0 && (
        <section className={SECTION} data-testid="report-questionnaires">
          <h2 className={H2}>Questionnaires</h2>
          <table className="mt-1 w-full text-[12px]">
            <thead>
              <tr><th className={TH}>Scale</th><th className={TH}>Score</th><th className={TH}>Reading</th><th className={TH}>Last</th><th className={TH}>Change</th></tr>
            </thead>
            <tbody>
              {report.questionnaires.map((q) => (
                <tr key={q.name} className="break-inside-avoid border-t border-[var(--border)] align-top">
                  <td className="py-0.5 pr-2">{q.name}</td>
                  <td className="pr-2 tabular-nums font-semibold">{num(q.score)} / {q.max}</td>
                  <td className="pr-2">
                    {q.band ?? '—'}
                    {q.reference ? <span className="block text-[10.5px] text-[var(--muted)]">{q.reference}</span> : null}
                  </td>
                  <td className="pr-2 tabular-nums">{q.last !== undefined ? num(q.last) : '—'}</td>
                  <td className="tabular-nums">{q.change !== undefined ? `${q.change > 0 ? '+' : ''}${num(q.change)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {report.milestones.length > 0 && (
        <section className={SECTION} data-testid="report-milestones">
          <h2 className={H2}>Milestones</h2>
          <ul className="mt-1 space-y-0.5 text-sm">
            {report.milestones.map((m) => <li key={m.kind}>{MILESTONE_LABELS[m.kind]} · {reportDate(m.date)}{m.week !== null ? ` (week ${m.week})` : ''}{m.note ? ` · ${m.note}` : ''}</li>)}
          </ul>
        </section>
      )}

      {report.next.length > 0 && (
        <section className={SECTION} data-testid="report-next">
          <h2 className={H2}>Next steps</h2>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{report.next.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}

      <footer className="mt-6 flex break-inside-avoid items-end justify-between gap-6 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
        <p className="max-w-[60%]">Criteria as saved at the physiotherapist’s confirmation; test values are the latest completed readings.</p>
        <div className="text-center">
          {signatureUrl ? <img src={signatureUrl} alt="" className="mb-1 h-9 w-40 object-contain object-bottom" /> : <div className="mb-1 h-9 w-40 border-b border-[var(--border)]" />}
          <p>Signature</p>
          {therapist && !signer.imagePath && <NoSignatureHint name={therapist.name} />}
          {signer.name && <p className="font-semibold text-[var(--ink)]">{signer.name}</p>}
          {signer.detail && <p>{signer.detail}</p>}
        </div>
      </footer>
    </div>
  );
}

export function SportsReportPrintPage() {
  const clinic = useClinic();
  const { canPrintNotes, entitlementsLoading } = usePermissions();
  const { noteId } = useParams({ strict: false }) as { noteId: string };
  const { from: backTo } = useSearch({ strict: false }) as { from?: PatientProfileBackTarget };
  const note = useLiveQuery(() => repos.consultationNotes.get(noteId), [noteId]);
  const patient = useLiveQuery(() => (note ? repos.patients.get(note.patientId) : undefined), [note?.patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const patientNotes = useLiveQuery(
    () => (note && repos.consultationNotes.listByPatient ? repos.consultationNotes.listByPatient(clinic.id, note.patientId) : Promise.resolve([])),
    [clinic.id, note?.patientId],
  );
  const visits = useLiveQuery(
    () => (note && repos.visits.list ? repos.visits.list({ clinicId: clinic.id, patientId: note.patientId }) : Promise.resolve([])),
    [clinic.id, note?.patientId],
  );
  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);

  const completed = Boolean(note && note.status === 'completed' && !note.reopenedAt);
  const report = useMemo(() => {
    if (!note || !completed || !note.enrollmentId || (note.noteMode !== 'session' && note.assessmentPayload?.version !== PAYLOAD_VERSION_V14)) return null;
    const visitDates = new Map<string, string>();
    for (const v of visits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
    const timezone = clinicTimezone(clinic);
    const own = note.assessmentPayload?.pathway as PathwayRecord | undefined;
    const pathway = own ?? (note.noteMode === 'session' ? (latestPathwayNote(patientNotes ?? [], note.enrollmentId)?.assessmentPayload?.pathway as PathwayRecord | undefined) : undefined);
    const all = loadEpisodeNotes(patientNotes ?? [], note.enrollmentId, { visitDates, timezone, pathway });
    const upTo = all.slice(0, all.findIndex((e) => e.note.id === note.id) + 1 || all.length);
    const payload = reportPayloadOf(note, upTo);
    if (!payload) return null;
    return buildPhaseReport({
      payload, episode: upTo, noteId: note.id,
      noteDate: noteClinicalDate(note, visitDates, timezone),
    });
  }, [note, completed, patientNotes, visits, clinic]);

  useEffect(() => {
    if (!patient) return;
    const previous = document.title;
    document.title = `ACL phase report ${patient.name}`;
    return () => { document.title = previous; };
  }, [patient]);

  if (!canPrintNotes) {
    return entitlementsLoading ? null : (
      <LockedPrintScreen feature="notePrinting" sectionLabel="Printing and PDF export of notes" />
    );
  }
  if (!note || patient === undefined) return <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Note not found (or not yet synced).</div>;

  const back = (
    <Link to="/patients/$patientId/notes/$noteId" params={{ patientId: patient.id, noteId: note.id }} search={backTo ? { from: backTo } : undefined} className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>
      ← Back to note
    </Link>
  );
  if (!completed) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} space-y-3 text-sm text-[var(--muted)]`} data-testid="report-needs-completed"><p>Reports are built from completed notes. Complete this note first.</p>{back}</div>;
  }
  if (!report) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} space-y-3 text-sm text-[var(--muted)]`} data-testid="report-no-pathway"><p>This note has no ACL pathway, so there is no phase report.</p>{back}</div>;
  }

  const therapist = therapists?.find((t) => t.id === note.therapistId);
  const age = ageFromDateOfBirth(patient.dateOfBirth, report.header.noteDate) ?? patient.age;
  const patientLine = [
    age !== null && age !== undefined ? `${age} yrs` : null,
    patient.sex === 'M' ? 'Male' : patient.sex === 'F' ? 'Female' : patient.sex === 'Other' ? 'Other' : null,
    patient.athleteProfile ? athleteLine(patient.athleteProfile) : null,
  ].filter(Boolean).join(' · ');
  const target = patient.athleteProfile?.targetEvent;
  const targetLine = target ? `Target: ${target.name}${target.date ? `, ${reportDate(target.date)}` : ''}` : undefined;
  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{pageCss(patient.name, patient.mrno)}</style>
      <div className={`no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        {back}
        <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <SportsReportDocument report={report} clinic={clinic} patient={patient} patientLine={patientLine} targetLine={targetLine} therapist={therapist} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
    </div>
  );
}
