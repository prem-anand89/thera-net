import { Fragment, useMemo, useState } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import {
  assessmentPrintModel,
  type ExamGroup,
  type ExamRow,
  type PrintCell,
  type PrintRow,
  type PrintSection,
  type SafetyPill,
  type Span,
} from '@/domain/assessment/printModel';
import { printedRegistrationNo, printedSignature } from '@/domain/documentIdentity';
import {
  REFERRING_SOURCE_LABELS,
  type Clinic,
  type ConsultationNote,
  type Patient,
  type Therapist,
} from '@/domain/types';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { publicLogoUrl } from '@/lib/supabase';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { clinicToday } from '@/features/hep/useHepData';
import { hasPrintableBodyMarks, PrintBodyMap } from './PrintBodyMap';

function formatSexShort(sex: Patient['sex']): string | null {
  if (!sex) return null;
  const s = sex.trim().toLowerCase();
  if (s === 'male' || s === 'm') return 'M';
  if (s === 'female' || s === 'f') return 'F';
  return sex.trim().charAt(0).toUpperCase() + sex.trim().slice(1);
}

function formatAgeSex(patient: Patient): string {
  const parts = [
    patient.age != null ? String(patient.age) : null,
    formatSexShort(patient.sex),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function resolveReferredBy(patient: Patient, referredBy?: string | null): string {
  if (referredBy && referredBy.trim()) return referredBy.trim();
  const base = patient.referringSource ? REFERRING_SOURCE_LABELS[patient.referringSource] : null;
  const detail = patient.referringSourceDetail?.trim() || null;
  const parts = [base, detail].filter(Boolean);
  // Nothing recorded prints a dash, never "Self" — that would state a referral nobody entered.
  return parts.length > 0 ? parts.join(' — ') : '—';
}

/** Escapes arbitrary user text for safe embedding inside CSS `content: "..."` strings. */
function cssContent(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

function SpanList({ spans }: { spans: readonly Span[] }) {
  return (
    <>
      {spans.map((span, idx) => {
        if (span.flag === 'concern') {
          return (
            <strong key={idx} className="font-semibold text-[var(--rust)]">
              {span.text}
            </strong>
          );
        }
        if (span.flag === 'clear') {
          return (
            <strong key={idx} className="font-semibold text-[var(--moss-strong)]">
              {span.text}
            </strong>
          );
        }
        if (span.strong) {
          return (
            <strong key={idx} className="font-semibold text-[var(--ink)]">
              {span.text}
            </strong>
          );
        }
        return <Fragment key={idx}>{span.text}</Fragment>;
      })}
    </>
  );
}

function SafetyBadge({ pill }: { pill: SafetyPill }) {
  const toneCls =
    pill.tone === 'concern'
      ? 'border-[var(--rust)]/45 bg-[var(--rust-light)] text-[var(--rust)]'
      : 'border-[var(--amber)]/45 bg-[var(--amber-light)] text-[var(--amber-strong)]';
  return (
    <span
      className={`inline-flex items-baseline gap-1.5 rounded border px-2 py-0.5 text-[10px] leading-snug ${toneCls}`}
    >
      <strong className="font-bold uppercase tracking-[0.06em]">{pill.label}</strong>
      <span>{pill.text}</span>
    </span>
  );
}

function ExamValueCell({ cell }: { cell?: PrintCell }) {
  if (!cell) return <span className="text-[var(--muted)]">—</span>;
  const cls =
    cell.flagged || cell.painOnly ? 'font-semibold text-[var(--rust)]' : 'text-[var(--ink)]';
  return (
    <span className={`relative inline-block ${cls}`}>
      {cell.text}
      {cell.painful && (
        <sup
          aria-label="painful"
          className="absolute left-full top-[-0.3em] pl-[1px] text-[9px] font-bold leading-none text-[var(--rust)]"
        >
          *
        </sup>
      )}
    </span>
  );
}

function ExamTable({
  groups,
  complaintSide,
}: {
  groups: readonly ExamGroup[];
  complaintSide?: 'R' | 'L';
}) {
  // The Notes column only when some row has a note; otherwise its width goes to the test name and Difference.
  const hasNotes = groups.some((g) => g.rows.some((row) => Boolean(row.note)));
  const widths = hasNotes ? ['30%', '11%', '11%', '19%', '29%'] : ['42%', '14%', '14%', '30%'];
  const span = hasNotes ? 5 : 4;
  const rTint = complaintSide === 'R' ? 'bg-[var(--teal-mist)]/60' : '';
  const lTint = complaintSide === 'L' ? 'bg-[var(--teal-mist)]/60' : '';

  return (
    <div className="ap-mx mt-1.5">
      <table className="w-full table-fixed border-collapse text-[11px] leading-[1.4]">
        <colgroup>
          {widths.map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-[var(--border)] text-[9.5px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">
            <th className="py-1.5 pr-2 text-left font-semibold">Movement &amp; strength</th>
            <th className={`px-2 py-1.5 text-right font-semibold ${rTint}`}>
              <span className="inline-flex items-center justify-end gap-1">
                R
                {complaintSide === 'R' && (
                  <span
                    aria-label="main complaint side"
                    className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--teal)]"
                  />
                )}
              </span>
            </th>
            <th className={`px-2 py-1.5 text-right font-semibold ${lTint}`}>
              <span className="inline-flex items-center justify-end gap-1">
                L
                {complaintSide === 'L' && (
                  <span
                    aria-label="main complaint side"
                    className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--teal)]"
                  />
                )}
              </span>
            </th>
            <th className="px-2 py-1.5 text-left font-semibold">Difference</th>
            {hasNotes && <th className="py-1.5 pl-2 text-left font-semibold">Notes</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map((group, gIdx) => (
            <Fragment key={`${group.region}-${gIdx}`}>
              <tr className="ap-reg bg-[var(--teal-mist)]">
                <td
                  colSpan={span}
                  className="border-y border-[var(--teal-light)] px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-[var(--teal-deep)]"
                >
                  {group.region}
                </td>
              </tr>
              {group.rows.map((row: ExamRow, rIdx: number) => (
                <tr
                  key={`${group.region}-${rIdx}`}
                  className="border-b border-[var(--border)]/70 align-top"
                >
                  <td className="py-1.5 pr-2 font-medium text-[var(--ink)]">{row.test}</td>
                  {row.single ? (
                    <td colSpan={2} className="px-2 py-1.5 text-center tabular-nums">
                      <ExamValueCell cell={row.single} />
                    </td>
                  ) : (
                    <>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${rTint}`}>
                        <ExamValueCell cell={row.r} />
                      </td>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${lTint}`}>
                        <ExamValueCell cell={row.l} />
                      </td>
                    </>
                  )}
                  <td className="px-2 py-1.5 text-[10.5px] text-[var(--muted)]">
                    {row.difference ? <SpanList spans={row.difference} /> : null}
                  </td>
                  {hasNotes && (
                    <td className="py-1.5 pl-2 text-[10.5px] text-[var(--muted)]">
                      {row.note ?? ''}
                    </td>
                  )}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[9.5px] text-[var(--muted)]">
        {complaintSide && (
          <>
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--teal)]"
            />
            <span>Main complaint side ·</span>
          </>
        )}
        <span>
          * painful · flagged when the side difference is over 10°, LSI under 90% or a grade under
          5/5
        </span>
      </p>
    </div>
  );
}

function KeyValueTable({ rows, spaced }: { rows: readonly PrintRow[]; spaced?: boolean }) {
  if (rows.length === 0) return null;
  return (
    <table
      className={`ap-kv w-full border-collapse text-[11px] leading-[1.45] ${spaced ? 'mt-2.5' : 'mt-1'}`}
    >
      <tbody>
        {rows.map((row, idx) => {
          const isContinuation = row.label === '';
          const rowBorder = idx === 0 || isContinuation ? '' : 'border-t border-[var(--border)]/70';
          return (
            <tr key={`${row.label}-${idx}`} className={`${rowBorder} align-top`}>
              <td
                className={`w-[132px] whitespace-nowrap pr-3 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)] ${
                  isContinuation ? 'pb-1 pt-0.5' : 'py-1.5'
                }`}
              >
                {row.label}
              </td>
              <td className={`text-[var(--ink)] ${isContinuation ? 'pb-1 pt-0.5' : 'py-1.5'}`}>
                {row.list === 'bullet' ? (
                  <ul className="list-disc space-y-0.5 pl-4">
                    {row.lines.map((line, lIdx) => (
                      <li key={lIdx}>
                        <SpanList spans={line} />
                      </li>
                    ))}
                  </ul>
                ) : row.list === 'number' ? (
                  <ol className="list-decimal space-y-0.5 pl-4">
                    {row.lines.map((line, lIdx) => (
                      <li key={lIdx}>
                        <SpanList spans={line} />
                      </li>
                    ))}
                  </ol>
                ) : row.lines.length === 1 ? (
                  <SpanList spans={row.lines[0]} />
                ) : (
                  <div className="space-y-0.5">
                    {row.lines.map((line, lIdx) => (
                      <div key={lIdx}>
                        <SpanList spans={line} />
                      </div>
                    ))}
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SectionBlock({
  section,
  complaintSide,
}: {
  section: PrintSection;
  complaintSide?: 'R' | 'L';
}) {
  const hasRedFlags = Boolean(section.redFlags && section.redFlags.length > 0);
  return (
    <section className="ap-sec mt-4" data-print-section={section.id}>
      <h3 className="ap-sec-head mb-1.5 flex items-center gap-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--teal)]">
        <span className="shrink-0">{section.title}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-[var(--border)]" />
      </h3>

      {section.lead && section.lead.length > 0 && (
        <p className="text-[11.5px] leading-[1.5] text-[var(--ink)]">
          <SpanList spans={section.lead} />
        </p>
      )}

      {hasRedFlags && (
        <div className="mt-2 space-y-1.5">
          {section.redFlags!.map((rf, idx) => (
            <div
              key={`${rf.text}-${idx}`}
              className="ap-rf rounded-r border-l-[3px] border-[var(--rust)] bg-[var(--rust-light)] px-3 py-2 text-[11px] leading-[1.45] text-[var(--ink)]"
              data-testid="print-red-flag-callout"
            >
              <strong className="font-semibold text-[var(--rust)]">Red flag: {rf.text}</strong>
              {rf.action ? ` — ${rf.action}` : ''}
            </div>
          ))}
        </div>
      )}

      {!hasRedFlags && section.noRedFlags && (
        <p className="mt-1.5 text-[11px] leading-[1.45] text-[var(--ink)]">
          <span className="font-semibold text-[var(--moss-strong)]">✓ No red flags</span>
          {section.noRedFlags.reviewed ? ' — reviewed with the patient.' : ''}
        </p>
      )}

      {section.examTable && section.examTable.length > 0 && (
        <ExamTable groups={section.examTable} complaintSide={complaintSide} />
      )}

      {section.rows.length > 0 && (
        <KeyValueTable
          rows={section.rows}
          spaced={Boolean(section.examTable && section.examTable.length > 0)}
        />
      )}
    </section>
  );
}

export interface AssessmentPrintDocumentProps {
  clinic: Clinic;
  patient: Patient;
  note: ConsultationNote;
  payload: AssessmentPayloadV14;
  therapist?: Therapist;
  referredBy?: string | null;
  logoUrl?: string | null;
  partnerLogoUrl?: string | null;
  /** Emits `@page` A4 rules with running header and footer; set false when embedded in a multi-doc packet. */
  includePageRules?: boolean;
}

/**
 * Printed Assessment (v1.4) layout for A4 print and PDF export.
 * Reads its entire clinical content from `assessmentPrintModel` and document identity from `documentIdentity.ts`.
 */
export function AssessmentPrintDocument({
  clinic,
  patient,
  note,
  payload,
  therapist,
  referredBy,
  logoUrl = null,
  partnerLogoUrl = null,
  includePageRules = true,
}: AssessmentPrintDocumentProps) {
  const [sigFailed, setSigFailed] = useState(false);

  const model = useMemo(
    () => assessmentPrintModel(payload, { noteId: note.id }),
    [payload, note.id]
  );
  // The note's date in the clinic's own time zone (a UTC slice would print the previous day for a note saved
  // between midnight and 5:30 am in India).
  const referenceDate = useMemo(() => {
    const t = new Date(note.updatedAt);
    return Number.isNaN(t.getTime()) ? undefined : clinicToday(clinic, t);
  }, [note.updatedAt, clinic]);
  const showBodyMap = useMemo(
    () => hasPrintableBodyMarks(payload, referenceDate),
    [payload, referenceDate]
  );

  const dateStr = referenceDate ? dmy(referenceDate) : '';
  const ageSex = formatAgeSex(patient);
  const referredByText = resolveReferredBy(patient, referredBy);
  const letterheadRegNo = printedRegistrationNo(clinic, null).letterhead;
  const signer = printedSignature(clinic, therapist, 'clinical');
  const sigUrl = signer.imagePath ? publicLogoUrl(signer.imagePath) : null;

  const { summary } = model;
  const hasSummaryContent = Boolean(
    summary.diagnosis ||
    summary.qualifiers.length > 0 ||
    summary.reasoning ||
    summary.template ||
    summary.safety.length > 0 ||
    summary.keyFindings.length > 0
  );
  // The card always sits beside the body map, so the top of page 1 keeps one shape and a missing impression is visible.
  const showSummaryCard = hasSummaryContent || showBodyMap;

  const footerContact = [clinic.name, clinic.phone, clinic.email].filter(Boolean).join(' · ');
  const runningHeaderRight = [
    patient.name,
    ageSex !== '—' ? ageSex : null,
    patient.mrno ? `ID ${patient.mrno}` : null,
    model.kind,
    dateStr,
  ]
    .filter(Boolean)
    .join(' · ');

  const pageStyles = `
    .ap-sheet {
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    .ap-sec-head {
      break-after: avoid;
      page-break-after: avoid;
    }
    /* Keep a section heading with its first lines (some engines ignore break-after on flex headings). */
    .ap-sec-head + * {
      break-before: avoid;
      page-break-before: avoid;
    }
    .ap-summary, .ap-bodymap, .ap-rf, .ap-sign, .ap-mx tr, .ap-kv tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .ap-reg {
      break-after: avoid;
      page-break-after: avoid;
    }
    .ap-sign {
      break-before: avoid;
      page-break-before: avoid;
    }
    ${
      includePageRules
        ? `
    @page {
      size: A4;
      margin: 18mm 14mm 17mm;
      @top-left {
        content: "${cssContent(clinic.name)}";
        font-size: 8.5pt;
        font-weight: 700;
        color: #173a3d;
        border-bottom: 0.75pt solid #e2e2e1;
        vertical-align: bottom;
        padding-bottom: 4pt;
        margin-bottom: 6pt;
      }
      @top-right {
        content: "${cssContent(runningHeaderRight)}";
        font-size: 8pt;
        color: #3f4549;
        border-bottom: 0.75pt solid #e2e2e1;
        vertical-align: bottom;
        padding-bottom: 4pt;
        margin-bottom: 6pt;
      }
      @bottom-left {
        content: "${cssContent(footerContact)}";
        font-size: 8pt;
        color: #3f4549;
        border-top: 0.75pt solid #e2e2e1;
        vertical-align: top;
        padding-top: 4pt;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-size: 8pt;
        color: #3f4549;
        border-top: 0.75pt solid #e2e2e1;
        vertical-align: top;
        padding-top: 4pt;
      }
    }
    @page :first {
      margin-top: 10mm;
      @top-left { content: none; border-bottom: none; }
      @top-right { content: none; border-bottom: none; }
    }
    `
        : ''
    }
  `;

  return (
    <article
      className="ap-sheet doc-paper mx-auto max-w-[210mm] overflow-hidden bg-[var(--surface)] text-[var(--ink)] shadow-sm print:max-w-none print:shadow-none"
      data-testid="assessment-print-document"
    >
      <style>{pageStyles}</style>

      {/* 6 px top teal gradient band */}
      <div
        aria-hidden="true"
        className="h-[6px] w-full"
        style={{
          background: 'linear-gradient(90deg, var(--teal-deep), var(--teal) 70%, var(--teal-mid))',
        }}
      />

      <div className="px-7 pb-7 pt-6 print:px-0 print:pb-0 print:pt-4">
        {/* Letterhead — never prints GSTIN on clinical notes */}
        <PrintLetterhead
          clinic={clinic}
          logoUrl={logoUrl}
          partnerLogoUrl={partnerLogoUrl}
          registrationNo={letterheadRegNo}
          hideGst
        />

        {/* Document title + ref + draft badge + date */}
        <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--teal)]">
              {model.kind}
            </h1>
            <span className="text-[10.5px] text-[var(--muted)]">(Ref. {model.ref})</span>
            {note.status === 'draft' && (
              <span className="rounded border border-[var(--amber)]/50 bg-[var(--amber-light)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.1em] text-[var(--amber-strong)]">
                DRAFT
              </span>
            )}
          </div>
          <span className="text-[10.5px] text-[var(--muted)]">{dateStr}</span>
        </div>

        {/* 5-column patient strip */}
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-[var(--teal-light)] bg-[var(--teal-mist)] px-3.5 py-2.5 text-[11px] sm:grid-cols-5 print:grid-cols-5">
          <div>
            <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
              Patient
            </dt>
            <dd className="mt-0.5 font-semibold text-[var(--ink)]">{patient.name}</dd>
          </div>
          <div>
            <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
              Age / sex
            </dt>
            <dd className="mt-0.5 font-semibold text-[var(--ink)]">{ageSex}</dd>
          </div>
          <div>
            <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
              Patient ID
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-[var(--ink)]">{patient.mrno}</dd>
          </div>
          <div>
            <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
              Referred by
            </dt>
            <dd className="mt-0.5 font-semibold text-[var(--ink)]">{referredByText}</dd>
          </div>
          <div>
            <dt className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
              Therapist
            </dt>
            <dd className="mt-0.5 font-semibold text-[var(--ink)]">{therapist?.name ?? '—'}</dd>
          </div>
        </dl>

        {/* Top summary card + read-only body map: the card stretches to the map's height with its content centred, so the
            two end on one line however short the impression is. */}
        {(showSummaryCard || showBodyMap) && (
          <div
            className={`mt-3.5 grid items-stretch gap-3.5 ${
              showSummaryCard && showBodyMap
                ? 'grid-cols-1 sm:grid-cols-[minmax(0,1fr)_200px] print:grid-cols-[minmax(0,1fr)_200px]'
                : 'grid-cols-1'
            }`}
          >
            {showSummaryCard && (
              <div
                className="ap-summary flex flex-col justify-center rounded-r-md border border-[var(--teal-light)] border-l-[3px] border-l-[var(--teal)] bg-[var(--teal-mist)] px-3.5 py-2.5"
                data-testid="print-summary-card"
              >
                <div className="text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--teal)]">
                  {summary.diagnosis || note.status === 'draft'
                    ? 'Working impression'
                    : 'Clinical summary'}
                </div>

                {/* A reminder on drafts only: a completed report given to a patient or doctor never says it. */}
                {!summary.diagnosis && note.status === 'draft' && (
                  <p className="mt-1 text-[11px] italic text-[var(--muted)]">Not recorded</p>
                )}

                {(summary.diagnosis || summary.qualifiers.length > 0) && (
                  <p className="mt-1 text-[12.5px] leading-snug text-[var(--ink)]">
                    {summary.diagnosis && (
                      <strong className="font-bold text-[var(--teal-deep)]">
                        {summary.diagnosis}
                      </strong>
                    )}
                    {summary.diagnosis && summary.qualifiers.length > 0 && (
                      <span className="text-[var(--muted)]"> · </span>
                    )}
                    {summary.qualifiers.length > 0 && (
                      <span className="text-[11px] text-[var(--muted)]">
                        {summary.qualifiers.join(' · ')}
                      </span>
                    )}
                  </p>
                )}

                {summary.template && (
                  <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">
                    Condition template: {summary.template}
                  </p>
                )}

                {summary.reasoning && (
                  <p className="mt-1 text-[11px] leading-[1.45] text-[var(--ink)]">
                    <strong className="font-semibold">Reasoning: </strong>
                    {summary.reasoning}
                  </p>
                )}

                {summary.safety.length > 0 && (
                  <div className="mt-2 grid grid-cols-[74px_minmax(0,1fr)] items-baseline gap-x-1.5">
                    <span className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                      Safety
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.safety.map((pill, idx) => (
                        <SafetyBadge key={`${pill.label}-${idx}`} pill={pill} />
                      ))}
                    </div>
                  </div>
                )}

                {summary.keyFindings.length > 0 && (
                  <div className="mt-1.5 grid grid-cols-[74px_minmax(0,1fr)] items-baseline gap-x-1.5">
                    <span className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                      Key findings
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.keyFindings.map((finding, idx) => (
                        <span
                          key={idx}
                          className={`rounded border px-2 py-0.5 text-[10px] leading-snug ${
                            finding.flagged
                              ? 'border-[var(--rust)]/40 bg-[var(--rust-light)] font-semibold text-[var(--rust)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {finding.text}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {showBodyMap && (
              <div className="w-full">
                <PrintBodyMap payload={payload} referenceDate={referenceDate} />
              </div>
            )}
          </div>
        )}

        {/* Clinical sections in print order */}
        {model.sections.map((section) => (
          <SectionBlock key={section.id} section={section} complaintSide={model.complaintSide} />
        ))}

        {/* Signature block (always treating therapist; never clinic signature) */}
        <footer
          className="ap-sign mt-7 flex flex-wrap items-end justify-between gap-4 border-t border-[var(--border)] pt-4 text-[11px]"
          data-testid="print-signature-block"
        >
          <div className="space-y-0.5">
            {signer.name && <div className="font-bold text-[var(--ink)]">{signer.name}</div>}
            {signer.detail && <div className="text-[var(--muted)]">{signer.detail}</div>}
            <div className="text-[10px] text-[var(--muted)]">Issued {dateStr}</div>
          </div>

          <div className="flex flex-col items-center">
            {note.status === 'draft' ? (
              <div
                data-testid="print-draft-mark"
                className="mb-1 rounded border border-[var(--amber)]/50 bg-[var(--amber-light)] px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-[var(--amber-strong)]"
              >
                Draft — not finalised
              </div>
            ) : sigUrl && !sigFailed ? (
              <img
                src={sigUrl}
                alt={signer.name ? `${signer.name} signature` : 'Therapist signature'}
                className="mb-1 h-11 max-w-[165px] object-contain"
                onError={() => setSigFailed(true)}
              />
            ) : (
              <div aria-hidden="true" className="h-9" />
            )}
            <div className="w-[165px] border-t border-[var(--ink)] pt-1 text-center text-[9.5px] text-[var(--muted)]">
              Signature
            </div>
          </div>
        </footer>

        {/* On-screen footer mirror (replaced by @page @bottom-* boxes when printing) */}
        <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-2 text-[9.5px] text-[var(--muted)] print:hidden">
          <span>{footerContact}</span>
          <span>A4</span>
        </div>
      </div>
    </article>
  );
}
