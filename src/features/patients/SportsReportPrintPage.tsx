// The ACL phase report: one page for the athlete (plain words) or a clinical one (the surgeon, the referrer, the file),
// built from a completed note and the notes before it. Nothing is stored; see `domain/sports/report.ts`.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PatientProfileBackTarget } from '@/app/router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { LockedSectionNotice } from '@/features/settings/settingsShared';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { printedRegistrationNo, printedSignature } from '@/domain/documentIdentity';
import { upcastToV14 } from '@/domain/assessment/upcast';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import { ageFromDateOfBirth, athleteLine } from '@/domain/athleteProfile';
import { clinicTimezone } from '@/domain/clinicRegion';
import { loadEpisodeNotes } from '@/domain/sports/episode';
import { noteClinicalDate } from '@/domain/sports/readMeasure';
import {
  buildPhaseReport, clearanceLevelLabel, clearanceOutcomeLabel, episodeUpTo, MILESTONE_LABELS, plainTestLine, plainTestName, reportDate, symmetryTag,
  type PhaseReport, type ReportAudience, type ReportTestRow,
} from '@/domain/sports/report';
import { publicLogoUrl } from '@/lib/supabase';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { repos } from '@/services';
import type { Clinic, Patient, Therapist } from '@/domain/types';

const H2 = 'border-b border-[var(--doc-rule)] pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]';
const SECTION = 'mt-4 break-inside-avoid';
const num = (n: number | undefined) => (n === undefined ? '—' : String(Math.round(n * 10) / 10));
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 10) / 10}%`);
const whole = (n: number) => `${Math.round(n)}%`;
const GATE_TONE: Record<string, string> = { met: 'text-[var(--teal-strong)]', not_met: 'text-[var(--rust)]', not_tested: 'text-[var(--muted)]' };
const GATE_WORD: Record<string, string> = { met: 'Met', not_met: 'Not met', not_tested: 'Not tested' };

function Stepper({ report }: { report: PhaseReport }) {
  return (
    <ol className="mt-2 flex items-center gap-1 text-xs" aria-label="Rehab phases" data-testid="report-stepper">
      {report.header.steps.map((s, i) => (
        <li key={s.phase} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden="true" className="text-[var(--border)]">—</span>}
          <span
            aria-current={s.state === 'current' ? 'step' : undefined}
            className={s.state === 'current' ? 'rounded-full bg-[var(--teal)] px-2.5 py-0.5 font-semibold text-white' : s.state === 'done' ? 'px-1 font-medium text-[var(--teal-strong)]' : 'px-1 text-[var(--muted)]'}
          >
            {s.state === 'done' ? `${s.phase} ✓` : s.state === 'current' ? `${s.phase} ${s.name}` : s.phase}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Bar({ row, target }: { row: ReportTestRow; target: number }) {
  const lsi = row.lsi as number;
  const tag = symmetryTag(lsi, target);
  const delta = row.previousLsi !== null && row.previousLsi !== undefined ? Math.round(lsi) - Math.round(row.previousLsi) : null;
  const width = Math.max(0, Math.min(100, lsi));
  return (
    <li className="break-inside-avoid text-sm" data-testid="report-bar">
      <div className="flex items-baseline justify-between gap-2">
        <span>{plainTestName(row)}</span>
        <span className="tabular-nums">
          <span className="font-semibold">{whole(lsi)}</span>
          {delta !== null && delta !== 0 ? <span className="text-[var(--muted)]"> ({delta > 0 ? '+' : ''}{delta} since last)</span> : null}
          <span className={`ml-2 text-xs font-semibold ${tag === 'On target' ? 'text-[var(--teal-strong)]' : 'text-[var(--amber-strong)]'}`}>{tag}</span>
        </span>
      </div>
      <div className="relative mt-1 h-2 rounded bg-[var(--paper)] ring-1 ring-[var(--border)]" role="img" aria-label={`${whole(lsi)} of the other leg, target ${target}%`}>
        <div className={`h-2 rounded ${tag === 'On target' ? 'bg-[var(--teal)]' : 'bg-[var(--amber)]'}`} style={{ width: `${width}%` }} />
        <div className="absolute -top-0.5 h-3 w-0.5 bg-[var(--ink)]" style={{ left: `${target}%` }} aria-hidden="true" />
      </div>
    </li>
  );
}

function TestsTable({ rows, target }: { rows: ReportTestRow[]; target: number }) {
  return (
    <>
      <table className="mt-1 w-full text-[13px]" data-testid="report-tests">
        <thead>
          <tr className="text-left text-[11px] text-[var(--muted)]">
            <th className="py-0.5 pr-2 font-medium">Test</th>
            <th className="px-2 font-medium">Operated</th>
            <th className="px-2 font-medium">Other</th>
            <th className="px-2 font-medium">Symmetry</th>
            <th className="px-2 font-medium">vs healthy baseline</th>
            <th className="pl-2 font-medium">Date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.measureId}-${r.fatigued}`} className="break-inside-avoid border-t border-[var(--border)]">
              <td className="py-0.5 pr-2">
                {r.name}{r.fatigued ? ` (fatigued${r.protocol ? `: ${r.protocol}` : ''})` : ''}
                {r.method ? <span className="block text-[11px] text-[var(--muted)]">{r.method}</span> : null}
              </td>
              <td className="px-2 tabular-nums">
                {r.sides === 'bilateral' ? (r.involved === undefined ? '—' : `${num(r.involved)} ${r.unit}`) : r.grade ?? (r.value === undefined ? '—' : `${num(r.value)} ${r.unit}`)}
              </td>
              <td className="px-2 tabular-nums">{r.sides === 'bilateral' && r.uninvolved !== undefined ? `${num(r.uninvolved)} ${r.unit}` : '—'}</td>
              <td className={`px-2 tabular-nums ${r.lsi !== null && r.lsi < target ? 'font-semibold text-[var(--amber-strong)]' : ''}`}>{pct(r.lsi)}</td>
              <td className="px-2 tabular-nums">{pct(r.vsBaseline)}</td>
              <td className="pl-2 tabular-nums">{reportDate(r.date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-[var(--muted)]" data-testid="report-basis">
        Operated and other are the numbers compared: the best trial for strength, the mean of the trials for everything else. Symmetry is operated ÷ other; amber is below the {target}% target.
      </p>
    </>
  );
}

/** The page itself. */
export function SportsReportDocument({ report, clinic, patient, patientLine, therapist, logoUrl, partnerLogoUrl }: {
  report: PhaseReport;
  clinic: Clinic;
  patient: Patient;
  /** Age, sex, sport and level in one line (the surgeon's first question). */
  patientLine?: string;
  therapist: Therapist | undefined;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
}) {
  const athlete = report.audience === 'athlete';
  const signer = printedSignature(clinic, therapist, 'clinical');
  const signatureUrl = publicLogoUrl(signer.imagePath);
  const h = report.header;
  const met = report.gates.filter((g) => g.status === 'met');
  const open = report.gates.filter((g) => g.status !== 'met');
  const bars = report.tests.filter((t) => t.lsi !== null);
  const lines = report.tests.filter((t) => t.lsi === null);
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
          {h.side} knee · {h.kindLabel}
          {h.graft ? ` · ${h.graft} graft` : ''}
        </p>
        <p className="text-[var(--ink)]">
          {h.surgeryDate ? `Surgery ${h.surgeryApproximate ? '~' : ''}${reportDate(h.surgeryDate)}` : 'No surgery date'}
          {h.weeks !== null ? ` · ${h.weeks} weeks since surgery` : ''}
          {` · Phase ${report.phase}: ${report.phaseName}`}
          {h.surgeon && !athlete ? ` · Surgeon: ${h.surgeon}` : ''}
        </p>
        <Stepper report={report} />
      </section>

      {report.gates.length > 0 && (
        <section className={SECTION} data-testid="report-gates">
          <h2 className={H2}>{athlete ? 'Where you are' : 'Criteria for this phase'}</h2>
          {athlete ? (
            <div className="mt-1 grid grid-cols-2 gap-6 text-sm">
              <div>
                <p className="font-semibold text-[var(--ink)]">Done</p>
                <ul className="mt-1 space-y-0.5">{met.length ? met.map((g) => <li key={g.label}><span className="text-[var(--teal-strong)]" aria-hidden="true">✓ </span>{g.label}</li>) : <li className="text-[var(--muted)]">Nothing yet</li>}</ul>
              </div>
              <div>
                <p className="font-semibold text-[var(--ink)]">Not yet</p>
                <ul className="mt-1 space-y-0.5">{open.length ? open.map((g) => <li key={g.label}><span className="text-[var(--muted)]" aria-hidden="true">○ </span>{g.label}{g.value ? ` (now ${g.value})` : g.status === 'not_tested' ? ' (not tested yet)' : ''}</li>) : <li className="text-[var(--teal-strong)]">All met</li>}</ul>
              </div>
            </div>
          ) : (
            <ul className="mt-1 space-y-0.5 text-sm">
              {report.gates.map((g) => (
                <li key={g.label} className="flex justify-between gap-2">
                  <span>{g.label}</span>
                  <span className={`tabular-nums font-medium ${GATE_TONE[g.status]}`}>{GATE_WORD[g.status]}{g.value ? ` · ${g.value}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {report.tests.length > 0 && (
        <section className="mt-4" data-testid="report-test-section">
          <h2 className={H2}>{athlete ? 'Your tests' : 'Test results'}</h2>
          {athlete ? (
            <>
              {bars.length > 0 && (
                <>
                  <ul className="mt-2 space-y-2.5">{bars.map((t) => <Bar key={`${t.measureId}-${t.fatigued}`} row={t} target={h.lsiTarget} />)}</ul>
                  <p className="mt-1 text-[11px] text-[var(--muted)]">Each bar is your operated leg as a percentage of your other leg. The line marks the {h.lsiTarget}% target.</p>
                </>
              )}
              {lines.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">{lines.map((t) => <li key={`${t.measureId}-${t.fatigued}`}>{plainTestLine(t)}</li>)}</ul>}
            </>
          ) : (
            <TestsTable rows={report.tests} target={h.lsiTarget} />
          )}
        </section>
      )}

      {report.questionnaires.length > 0 && (
        <section className={SECTION} data-testid="report-questionnaires">
          <h2 className={H2}>{athlete ? 'How you feel about returning' : 'Questionnaires'}</h2>
          <ul className="mt-1 space-y-0.5 text-sm">
            {report.questionnaires.map((q) => (
              <li key={q.name}>
                <span className="font-semibold">{athlete ? q.plainName : q.name}: {num(q.score)} / {q.max}</span>
                {q.band ? ` · ${q.band}` : ''}
                {q.last !== undefined ? ` · last ${num(q.last)} (${q.change! > 0 ? '+' : ''}${num(q.change)})` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(report.clearance || report.limits) && (
        <section className={`${SECTION} rounded bg-[var(--amber-light)] px-3 py-2`} data-testid="report-clearance">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--amber-strong)]">{athlete ? 'Playing and training now' : 'Limits and clearance'}</h2>
          <div className="mt-1 space-y-0.5 text-sm text-[var(--ink)]">
            {report.clearance && (
              <p>
                <span className="font-semibold">Return to sport: {clearanceOutcomeLabel(report.clearance.outcome)}</span>
                {report.clearance.level ? ` · ${clearanceLevelLabel(report.clearance.level).toLowerCase()}` : ''}
                {!athlete ? ` · confirmed by ${report.clearance.by}, ${reportDate(report.clearance.date)}` : ''}
              </p>
            )}
            {report.limits && <p>Limits: {report.limits}</p>}
          </div>
        </section>
      )}

      {!athlete && report.milestones.length > 0 && (
        <section className={SECTION} data-testid="report-milestones">
          <h2 className={H2}>Milestones</h2>
          <ul className="mt-1 space-y-0.5 text-sm">
            {report.milestones.map((m) => <li key={m.kind}>{MILESTONE_LABELS[m.kind]} · {reportDate(m.date)}{m.week !== null ? ` (week ${m.week})` : ''}{m.note ? ` · ${m.note}` : ''}</li>)}
          </ul>
        </section>
      )}

      {report.next.length > 0 && (
        <section className={SECTION} data-testid="report-next">
          <h2 className={H2}>{athlete ? 'What happens next' : 'Next steps'}</h2>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{report.next.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}

      <footer className="mt-6 flex break-inside-avoid items-end justify-between gap-6 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
        <p className="max-w-[60%]">{athlete ? 'Criteria decide when you move on, not dates. Ask your physiotherapist if anything is unclear.' : 'Gate results as saved at the physiotherapist’s confirmation; test values are the latest completed readings.'}</p>
        <div className="text-center">
          {signatureUrl ? <img src={signatureUrl} alt="" className="mb-1 h-9 w-40 object-contain object-bottom" /> : <div className="mb-1 h-9 w-40 border-b border-[var(--border)]" />}
          <p>Signature</p>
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
  const { from: backTo, audience: audienceParam } = useSearch({ strict: false }) as { from?: PatientProfileBackTarget; audience?: ReportAudience };
  const [audience, setAudience] = useState<ReportAudience>(audienceParam === 'clinical' ? 'clinical' : 'athlete');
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
    if (!note || !completed || !note.enrollmentId || note.assessmentPayload?.version !== PAYLOAD_VERSION_V14) return null;
    const visitDates = new Map<string, string>();
    for (const v of visits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
    const timezone = clinicTimezone(clinic);
    const all = loadEpisodeNotes(patientNotes ?? [], note.enrollmentId, { visitDates, timezone });
    const upTo = episodeUpTo(all, note.id);
    return buildPhaseReport({
      payload: upcastToV14(note.assessmentPayload), episode: upTo, noteId: note.id,
      noteDate: noteClinicalDate(note, visitDates, timezone), audience,
    });
  }, [note, completed, patientNotes, visits, clinic, audience]);

  useEffect(() => {
    if (!patient) return;
    const previous = document.title;
    document.title = `${audience === 'athlete' ? 'Athlete' : 'Clinical'} report ${patient.name}`;
    return () => { document.title = previous; };
  }, [patient, audience]);

  if (!canPrintNotes) {
    return entitlementsLoading ? null : (
      <div className={`mx-auto max-w-xl ${PRINT_EARLY_RETURN_SAFE}`}>
        <LockedSectionNotice feature="notePrinting" sectionLabel="Printing and PDF export of notes" />
      </div>
    );
  }
  if (!note || patient === undefined) return <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Note not found (or not yet synced).</div>;

  const back = (
    <Link to="/patients/$patientId/notes/$noteId" params={{ patientId: patient.id, noteId: note.id }} search={backTo ? { from: backTo } : undefined} className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}>
      ← Back to assessment
    </Link>
  );
  if (!completed) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} space-y-3 text-sm text-[var(--muted)]`} data-testid="report-needs-completed"><p>Reports are built from completed notes. Complete this assessment first.</p>{back}</div>;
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
  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{'@page { size: A4; margin: 14mm; }'}</style>
      <div className={`no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        {back}
        <div role="group" aria-label="Audience" className="flex gap-1">
          {(['athlete', 'clinical'] as const).map((a) => (
            <button key={a} type="button" aria-pressed={audience === a} data-testid={`audience-${a}`} onClick={() => setAudience(a)} className={`${btnSecondary} ${audience === a ? 'border-[var(--teal-mid)] bg-[var(--teal-mist)]' : ''}`}>
              {a === 'athlete' ? 'Athlete' : 'Clinical (surgeon, referrer)'}
            </button>
          ))}
        </div>
        <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <SportsReportDocument report={report} clinic={clinic} patient={patient} patientLine={patientLine} therapist={therapist} logoUrl={logoUrl} partnerLogoUrl={partnerLogoUrl} />
    </div>
  );
}
