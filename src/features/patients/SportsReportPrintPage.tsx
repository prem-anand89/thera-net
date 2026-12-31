// The ACL phase report: one clinical page (athlete, surgeon, referrer and file all read the same report),
// built from a completed note and the notes before it. Nothing is stored; see `domain/sports/report.ts`.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { athleteLine } from '@/domain/athleteProfile';
import { clinicTimezone } from '@/domain/clinicRegion';
import { isCompletedNote, phaseReportOfNote } from '@/domain/sports/noteReport';
import { clearedEarly, clearedWithGoalsOpen } from '@/domain/sports/clearance';
import { clearanceLevelLabel, clearanceOutcomeLabel, MILESTONE_LABELS, reportDate, type PhaseReport, type ReportTestRow } from '@/domain/sports/report';
import type { TestPrintRow } from '@/domain/sports/printRows';
import { ACL_RSI, TSK11_WARN_ABOVE } from '@/domain/sports/aclTemplate';
import { PatientStrip } from './assessment/print/PatientStrip';
import { resolveReferredBy } from './NotePrintPage';
import { SportsResultsTable } from './assessment/print/SportsResultsTable';
import { publicLogoUrl } from '@/lib/supabase';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { repos } from '@/services';
import type { Clinic, Patient, Therapist } from '@/domain/types';

/** A4, with the patient and "Page n of m" in the bottom margin of every page (Chrome / Edge print). */
const cssText = (t: string) => t.replace(/[\\"\n]/g, ' ');
const pageCss = (name: string, mrno: string) =>
  `@page { size: A4; margin: 14mm 14mm 18mm; @bottom-left { content: "${cssText(name)} · ${cssText(mrno)} · ACL report"; font-size: 8pt; color: #666; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 8pt; color: #666; } }`;

const TH = 'py-0.5 pr-2 text-left text-[11px] font-medium text-[var(--muted)]';
const num = (n: number | undefined) => (n === undefined ? '—' : String(Math.round(n * 10) / 10));
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 10) / 10}%`);
// The mark is part of the text, so a black-and-white print still tells Met from Not met.
const GATE: Record<string, { mark: string; word: string; tone: string }> = {
  met: { mark: '✓', word: 'Met', tone: 'text-[var(--teal-strong)]' },
  not_met: { mark: '✗', word: 'Not met', tone: 'text-[var(--rust)]' },
  not_tested: { mark: '–', word: 'Not tested', tone: 'text-[var(--muted)]' },
};

const words = (r: ReportTestRow, n: number | undefined, i: 0 | 1) => r.ratings?.[i] ?? (n === undefined ? undefined : `${num(n)} ${r.unit}`);

/** One report row in the shape of the note's own table, injured side first; what does not fit a column goes under the name. */
function toPrintRow(r: ReportTestRow, target: number): TestPrintRow {
  const below = r.lsi !== null && r.lsi < target;
  const first = r.sides === 'bilateral' ? words(r, r.involved, 0) : undefined;
  const second = r.sides === 'bilateral' ? words(r, r.uninvolved, 1) : undefined;
  const value = r.value !== undefined && r.unit !== 'grade' ? `${num(r.value)} ${r.unit}` : undefined;
  const note = [
    r.method?.replace(/^hhd\b/, 'hand-held dynamometer'),
    r.fatigued ? r.protocol : null,
    r.landing ? `${r.ratings ? 'control' : 'landing'} ${r.landing}` : null,
    r.trend.length >= 2 ? `symmetry over time ${r.trend.map((n) => Math.round(n)).join(' → ')}` : null,
    r.vsBaseline !== null ? `${pct(r.vsBaseline)} of the healthy baseline` : null,
    reportDate(r.date),
  ].filter(Boolean).join(' · ');
  return {
    measureId: r.measureId, test: `${r.name}${r.fatigued ? ' (fatigued)' : ''}`, note,
    ...(first || second ? { right: first ?? '—', left: second ?? '—' } : { single: value ?? r.grade ?? '—' }),
    ...(r.lsi !== null
      ? { difference: pct(r.lsi), wide: below, target: `${target}% or more`, result: below ? 'Below target' : 'Meets target', poor: below }
      : value && r.grade ? { result: r.grade, poor: /^fail/i.test(r.grade) } : {}),
  };
}

function TestsTable({ rows, target, side, nonOperative }: { rows: ReportTestRow[]; target: number; side: 'R' | 'L'; nonOperative?: boolean }) {
  const word = nonOperative ? 'Injured' : 'Operated';
  const other = side === 'R' ? 'L' : 'R';
  return (
    <>
      <SportsResultsTable testId="report-tests" rows={rows.map((r) => toPrintRow(r, target))} heads={{ right: `${word} (${side})`, left: `Other (${other})` }} />
      <p className="mt-1 text-[10.5px] text-[var(--muted)]" data-testid="report-basis">
        {word} and other are the values compared: the best trial for strength, the mean of the trials for everything else. Symmetry is {word.toLowerCase()} ÷ other.
      </p>
    </>
  );
}

const HEAD_BAND = 'text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--teal)]';

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="ap-sec mt-4" data-testid={testId}>
      <h3 className={`mb-1.5 flex break-after-avoid items-center gap-2.5 ${HEAD_BAND}`}>
        <span className="shrink-0">{title}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-[var(--border)]" />
      </h3>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, string | null | undefined][] }) {
  return (
    <dl className="text-[11px] leading-[1.45]">
      {rows.filter(([, v]) => v).map(([k, v], i) => (
        <div key={k} className={`grid break-inside-avoid grid-cols-[144px_minmax(0,1fr)] py-1.5 ${i ? 'border-t border-[var(--border)]/70' : ''}`}>
          <dt className="pr-3 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">{k}</dt>
          <dd className="text-[var(--ink)]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const SCALE: Record<string, { measureId: string; name: string; target: string; poor: (n: number) => boolean }> = {
  'ACL-RSI': { measureId: 'acl.rsi', name: 'Confidence to return (ACL-RSI)', target: `Above ${ACL_RSI.greenAbove}`, poor: (n) => n <= ACL_RSI.greenAbove },
  'TSK-11': { measureId: 'tsk11', name: 'Fear of movement (TSK-11)', target: `${TSK11_WARN_ABOVE} or less`, poor: (n) => n > TSK11_WARN_ABOVE },
};
const up = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** What a surgeon or a coach reads: the tests with a target or a verdict, by plain name, and a landing fault where there is one. */
function mainRows(report: PhaseReport): TestPrintRow[] {
  const tests = report.tests
    .filter((r) => r.lsi !== null || /^(speed|fitness)\./.test(r.measureId))
    .map((r): TestPrintRow => {
      const { note: _all, ...row } = toPrintRow(r, report.header.lsiTarget);
      void _all;
      return { ...row, test: `${r.name.replace(' for distance', '')}${r.fatigued ? ', when tired' : ''}`, ...(r.landing?.includes('(') ? { note: up(`landing: ${r.landing}`) } : {}) };
    });
  const scores = report.questionnaires.flatMap((q): TestPrintRow[] => {
    const s = SCALE[q.name];
    return s ? [{ measureId: s.measureId, test: s.name, single: `${num(q.score)} / ${q.max}`, target: s.target, result: q.band ? up(q.band) : '', poor: s.poor(q.score) }] : [];
  });
  return [...tests, ...scores];
}

/** Everything behind the report, for the file: every criterion, every test with its day, scores, milestones, older tests. */
function Details({ report }: { report: PhaseReport }) {
  const h = report.header;
  return (
    <div className="break-before-page pt-2" data-testid="report-details">
      {report.gates.length > 0 && (
        <Section title={`Criteria for phase ${report.phase}: ${report.phaseName}`} testId="report-gates">
          <table className="w-full text-[11px]">
            <thead><tr><th className={TH}>Criterion</th><th className={TH}>Result</th><th className={TH}>Status</th></tr></thead>
            <tbody>
              {report.gates.map((g) => {
                const st = GATE[g.status];
                return (
                  <tr key={g.label} className="border-t border-[var(--border)]/70">
                    <td className="py-1 pr-2">{g.label}</td>
                    <td className="pr-2 tabular-nums">{g.value ?? '—'}</td>
                    <td className={`${g.status === 'not_tested' ? 'font-semibold' : 'font-medium'} ${st.tone}`}>{st.mark} {st.word}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {report.gates.some((g) => g.status === 'not_tested') && <p className="mt-1 text-[10px] text-[var(--muted)]">A criterion that has not been tested counts as not yet met.</p>}
        </Section>
      )}
      {report.tests.length > 0 && (
        <Section title="All tests" testId="report-test-section">
          <TestsTable rows={report.tests} target={h.lsiTarget} side={h.sideCode} nonOperative={h.nonOperative} />
          {report.earlier.length > 0 && <p className="mt-2 text-[11px] text-[var(--muted)]" data-testid="report-earlier">Earlier: {report.earlier.join('; ')}</p>}
        </Section>
      )}
      {report.questionnaires.length > 0 && (
        <Section title="Questionnaires" testId="report-questionnaires">
          <Rows rows={report.questionnaires.map((q) => [q.name, [`${num(q.score)} / ${q.max}`, q.band, q.last !== undefined ? `last ${num(q.last)}` : null, q.change !== undefined ? `change ${q.change > 0 ? '+' : ''}${num(q.change)}` : null, q.reference].filter(Boolean).join(' · ')])} />
        </Section>
      )}
      {report.milestones.length > 0 && (
        <Section title="Milestones" testId="report-milestones">
          <Rows rows={report.milestones.map((m) => [MILESTONE_LABELS[m.kind], `${reportDate(m.date)}${m.week !== null ? ` (week ${m.week})` : ''}${m.note ? ` · ${m.note}` : ''}`])} />
        </Section>
      )}
    </div>
  );
}

/** The report itself, on the same sheet as the assessment print. */
export function SportsReportDocument({ report, clinic, patient, sport, targetEvent, referredBy, therapist, logoUrl, partnerLogoUrl, details = false }: {
  report: PhaseReport;
  clinic: Clinic;
  patient: Patient;
  /** "Football · State · Winger". */
  sport?: string;
  /** "State league, 5 Dec 2026". */
  targetEvent?: string;
  referredBy?: string | null;
  therapist: Therapist | undefined;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
  /** Print toolbar "Include all test details" (default off). */
  details?: boolean;
}) {
  const signer = printedSignature(clinic, therapist, 'clinical');
  const signatureUrl = publicLogoUrl(signer.imagePath);
  const h = report.header;
  const c = report.clearance;
  const word = h.nonOperative ? 'Injured' : 'Operated';
  const met = report.gates.filter((g) => g.status === 'met').length;
  const open = report.gates.filter((g) => g.status !== 'met');
  const why = c ? [clearedWithGoalsOpen(c), clearedEarly(c)].filter(Boolean).join(', ') : '';
  const rows = mainRows(report);
  const imp = report.impression;
  // The open criteria have their own lines, and the phase is said above.
  const next = report.next.filter((n) => !n.startsWith('Still to meet:') && !n.startsWith('Moved on to phase'));
  return (
    <article className="doc-paper mx-auto max-w-[210mm] overflow-hidden bg-[var(--surface)] text-[var(--ink)] shadow-sm print:max-w-none print:overflow-visible print:shadow-none" data-testid="sports-report-page">
      <div aria-hidden="true" className="h-[6px] w-full" style={{ background: 'linear-gradient(90deg, var(--teal-deep), var(--teal) 70%, var(--teal-mid))' }} />
      <div className="px-7 pb-7 pt-6 print:px-0 print:pb-0 print:pt-4">
        <PrintLetterhead clinic={clinic} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} registrationNo={printedRegistrationNo(clinic, null).letterhead} hideGst />
        <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--teal)]">{c ? 'ACL return-to-sport report' : 'ACL rehabilitation report'}</h1>
          <span className="text-[10.5px] text-[var(--muted)]">{reportDate(h.noteDate)}</span>
        </div>
        <PatientStrip patient={patient} referredBy={referredBy} therapistName={therapist?.name} />

        <div className="mt-3.5 break-inside-avoid rounded-r-md border border-l-[3px] border-[var(--teal-light)] border-l-[var(--teal)] bg-[var(--teal-mist)] px-3.5 py-2.5" data-testid="report-clearance">
          <div className="text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--teal)]">{c ? 'Return to sport' : 'Where things stand'}</div>
          <p className="mt-1 text-[12.5px] leading-snug">
            <strong className="font-bold text-[var(--teal-deep)]">{c ? clearanceOutcomeLabel(c.outcome) : `Phase ${report.phase} of ${h.steps.length}: ${report.phaseName}`}</strong>
            {c?.level ? <span className="text-[11px] text-[var(--muted)]"> · {clearanceLevelLabel(c.level).toLowerCase()}</span> : null}
          </p>
          {report.reinjury && <p className="mt-1 text-[11px] font-semibold leading-[1.45]" data-testid="report-reinjury">{report.reinjury}</p>}
          {report.limits && <p className="mt-1 text-[11px] leading-[1.45]"><strong className="font-semibold">Limits: </strong>{report.limits}</p>}
          {report.gates.length > 0 && <p className="mt-1 text-[11px] leading-[1.45]"><strong className="font-semibold">Criteria: </strong>{met} of {report.gates.length} met{why ? `, ${why}` : ''}</p>}
          {c && <p className="mt-1 text-[10.5px] text-[var(--muted)]">Confirmed by {c.by}, {reportDate(c.date)}{!report.gates.length && why ? ` · ${why}` : ''}</p>}
        </div>

        <Section title="Injury and surgery" testId="report-header">
          <Rows rows={[
            ['Diagnosis', `${h.kindLabel}, ${h.side.toLowerCase()} knee${h.graft ? `, ${h.graft.toLowerCase()} graft` : ''}`],
            [h.nonOperative ? 'Treatment' : 'Surgery', h.nonOperative ? 'No surgery' : [h.surgeryDate ? `${h.surgeryApproximate ? 'About ' : ''}${reportDate(h.surgeryDate)}` : 'Date not recorded', h.weeks !== null ? `${h.weeks} weeks ago` : null, h.surgeon ?? null].filter(Boolean).join(' · ')],
            ['Injury', [h.injuryDate ? reportDate(h.injuryDate) : null, h.mechanism ?? null].filter(Boolean).join(' · ')],
            ['Sport', [sport, targetEvent ? `target: ${targetEvent}` : null].filter(Boolean).join(' · ')],
            ['Rehabilitation', c ? `Phase ${report.phase} of ${h.steps.length}, ${report.phaseName.toLowerCase()}${report.movedTo ? ', completed' : ''}` : null],
          ]} />
        </Section>

        {rows.length > 0 && (
          <Section title="Test results" testId="report-main">
            <SportsResultsTable testId="report-results" rows={rows} heads={{ right: `${word} (${h.sideCode})`, left: `Other (${h.sideCode === 'R' ? 'L' : 'R'})` }} />
            <p className="mt-1.5 text-[9.5px] text-[var(--muted)]">Symmetry is the {word.toLowerCase()} leg as a percent of the other. Targets are for return to sport.</p>
          </Section>
        )}

        {imp && (imp.workingDiagnosis || imp.prognosis || imp.irritability || imp.reasoning) && (
          <Section title="Physiotherapist’s opinion" testId="report-impression">
            {imp.reasoning && <p className="text-[11.5px] leading-[1.5]">{imp.reasoning}</p>}
            {!imp.reasoning && imp.workingDiagnosis && <p className="text-[11.5px] leading-[1.5]">{imp.workingDiagnosis}</p>}
            {(imp.prognosis || imp.irritability) && <p className="mt-1 text-[11px] text-[var(--muted)]">{[imp.prognosis ? `Prognosis: ${imp.prognosis.toLowerCase()}` : null, imp.irritability ? `Irritability: ${imp.irritability.toLowerCase()}` : null].filter(Boolean).join(' · ')}</p>}
          </Section>
        )}

        {(open.length > 0 || next.length > 0) && (
          <Section title="Plan" testId="report-next">
            <ul className="list-disc space-y-0.5 pl-4 text-[11.5px] leading-[1.5]">
              {open.map((g) => <li key={g.label}>{g.status === 'not_tested' ? 'Still to test' : 'Still to meet'}: {g.label}{g.value ? ` (now ${g.value})` : ''}</li>)}
              {next.map((n) => <li key={n}>{n}</li>)}
            </ul>
          </Section>
        )}

        <footer className="mt-7 flex break-inside-avoid flex-wrap items-end justify-between gap-4 border-t border-[var(--border)] pt-4 text-[11px]">
          <div className="space-y-0.5">
            {signer.name && <div className="font-bold">{signer.name}</div>}
            {signer.detail && <div className="text-[var(--muted)]">{signer.detail}</div>}
            <div className="text-[10px] text-[var(--muted)]">Dated {reportDate(h.noteDate)}</div>
          </div>
          <div className="flex flex-col items-center">
            {signatureUrl ? <img src={signatureUrl} alt="" className="mb-1 h-11 max-w-[165px] object-contain" /> : <div aria-hidden="true" className="h-9" />}
            <div className="w-[165px] border-t border-[var(--ink)] pt-1 text-center text-[9.5px] text-[var(--muted)]">Signature</div>
            {therapist && !signer.imagePath && <NoSignatureHint name={therapist.name} />}
          </div>
        </footer>

        {details && <Details report={report} />}
      </div>
    </article>
  );
}

export function SportsReportPrintPage() {
  const clinic = useClinic();
  const { canPrintNotes, entitlementsLoading } = usePermissions();
  const [details, setDetails] = useState(false);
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

  const referringSources = useLiveQuery(() => repos.referringSourceCatalog.list(clinic.id), [clinic.id]);

  const completed = isCompletedNote(note);
  const report = useMemo(() => phaseReportOfNote({ note, notes: patientNotes, visits, timezone: clinicTimezone(clinic) }), [note, patientNotes, visits, clinic]);

  useEffect(() => {
    if (!patient) return;
    const previous = document.title;
    document.title = `ACL report ${patient.name}`;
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
    return <div className={`${PRINT_EARLY_RETURN_SAFE} space-y-3 text-sm text-[var(--muted)]`} data-testid="report-no-pathway"><p>This note has no ACL pathway, so there is no ACL report.</p>{back}</div>;
  }

  const therapist = therapists?.find((t) => t.id === note.therapistId);
  const target = patient.athleteProfile?.targetEvent;
  const targetEvent = target ? `${target.name}${target.date ? `, ${reportDate(target.date)}` : ''}` : undefined;
  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{pageCss(patient.name, patient.mrno)}</style>
      <div className={`no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        {back}
        <label className="ml-auto inline-flex items-center gap-2 text-sm text-[var(--ink)]">
          <input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} className="h-4 w-4 accent-[var(--teal)]" />
          Include all test details
        </label>
        <button type="button" className={btnPrimary} onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <SportsReportDocument report={report} clinic={clinic} patient={patient} details={details} sport={patient.athleteProfile ? athleteLine(patient.athleteProfile) : undefined} targetEvent={targetEvent} referredBy={resolveReferredBy(patient, referringSources)} therapist={therapist} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
    </div>
  );
}
