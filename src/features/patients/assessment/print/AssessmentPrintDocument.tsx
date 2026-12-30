import { Fragment, useMemo, useState } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import {
  assessmentPrintModel,
  printablePayload,
  type ExamGroup,
  type ExamRow,
  type PrintCell,
  type PrintRow,
  type PrintSection,
  type SafetyPill,
  type Span,
} from '@/domain/assessment/printModel';
import { NoSignatureHint } from '@/components/NoSignatureHint';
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
import { clinicTimezone } from '@/domain/clinicRegion';
import { savedLine } from '@/domain/notePrintTitle';
import { clinicalDateFor } from '@/domain/assessment/clinicalPicture';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { hasPrintableBodyMarks, PrintBodyMap } from './PrintBodyMap';
import { patientAge } from '@/domain/athleteProfile';

function formatSexShort(sex: Patient['sex']): string | null {
  if (!sex) return null;
  const s = sex.trim().toLowerCase();
  if (s === 'male' || s === 'm') return 'M';
  if (s === 'female' || s === 'f') return 'F';
  return sex.trim().charAt(0).toUpperCase() + sex.trim().slice(1);
}

function formatAgeSex(patient: Patient): string {
  const parts = [
    patientAge(patient) != null ? String(patientAge(patient)) : null,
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
        if (span.flag === 'caution') {
          return (
            <strong key={idx} className="font-semibold text-[var(--amber-strong)]">
              {span.text}
            </strong>
          );
        }
        if (span.flag === 'muted') {
          return (
            <span key={idx} className="text-[var(--muted)]">
              {span.text}
            </span>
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
  // Owner, 2026-11-27: the test name, R, L and Difference columns are only as wide as their content (R and L sit
  // together right after the longest name, right-aligned so digits line up, no shading); the last column (Notes,
  // or an empty filler) takes the spare width. Within a region, Range of motion and Strength get their own label,
  // with a line between them.
  const hasNotes = groups.some((g) => g.rows.some((row) => Boolean(row.note)));
  const span = 5;
  const sideHead = (side: 'R' | 'L') => (
    // Dot before the letter ("• R") so the letter stays flush right above its numbers.
    <span className="inline-flex items-center justify-end gap-1">
      {complaintSide === side && (
        <span
          aria-label="main complaint side"
          className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--teal)]"
        />
      )}
      {side}
    </span>
  );

  return (
    <div className="ap-mx mt-1.5">
      <table className="w-full border-collapse text-[11px] leading-[1.4]">
        <thead>
          <tr className="border-b border-[var(--border)] text-[9.5px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">
            <th className="w-[1%] whitespace-nowrap py-1.5 pr-[18px] text-left font-semibold">
              Movement &amp; strength
            </th>
            <th className="w-[1%] min-w-[46px] py-1.5 text-right font-semibold">{sideHead('R')}</th>
            <th className="w-[1%] min-w-[46px] py-1.5 pl-[18px] text-right font-semibold">
              {sideHead('L')}
            </th>
            <th className="w-[1%] whitespace-nowrap py-1.5 pl-[36px] text-left font-semibold">
              Difference
            </th>
            <th className="w-full py-1.5 pl-4 text-left font-semibold">
              {hasNotes ? 'Notes' : ''}
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, gIdx) => {
            const kinds = (['rom', 'strength'] as const).filter(
              (k) => group.rows.some((r) => r.kind === k) || Boolean(group.normal?.[k])
            );
            return (
              <Fragment key={`${group.region}-${gIdx}`}>
                <tr className="ap-reg bg-[var(--teal-mist)]">
                  <td
                    colSpan={span}
                    className="border-y border-l-2 border-[var(--teal-light)] border-l-[var(--teal)] py-1 pl-1.5 pr-2 text-[9.5px] font-bold uppercase tracking-[0.1em] text-[var(--teal-deep)]"
                  >
                    {group.region}
                  </td>
                </tr>
                {kinds.map((kind, kIdx) => (
                  <Fragment key={kind}>
                    <tr className="ap-sub" data-testid={`print-exam-sub-${kind}`}>
                      <td
                        colSpan={span}
                        className={`pb-0.5 pt-1.5 text-[8.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)] ${
                          kIdx > 0 ? 'border-t-[1.5px] border-[var(--teal-light)]' : ''
                        }`}
                      >
                        {kind === 'rom' ? 'Range of motion' : 'Strength'}
                      </td>
                    </tr>
                    {group.rows
                      .filter((row) => row.kind === kind)
                      .map((row: ExamRow, rIdx: number, list: ExamRow[]) => {
                        // No line inside a dynamometer + manual-grade pair, and none under the last row of a group
                        // that the next group's label line already closes.
                        const nextPaired = Boolean(list[rIdx + 1]?.pairedWithPrevious);
                        const lastBeforeNext = rIdx === list.length - 1 && kIdx < kinds.length - 1;
                        const border =
                          nextPaired || lastBeforeNext ? '' : 'border-b border-[var(--border)]/70';
                        return (
                          <tr
                            key={`${group.region}-${kind}-${rIdx}`}
                            className={`${border} align-top`}
                          >
                            <td className="whitespace-nowrap py-1.5 pr-[18px] font-medium text-[var(--ink)]">
                              {/* One line (the column is as wide as the longest name); the method is muted, and a paired row shows only it. */}
                              <span className="whitespace-nowrap">
                                {row.pairedWithPrevious ? (
                                  <span className="pl-3 text-[10px] font-normal text-[var(--muted)]">
                                    {row.method}
                                  </span>
                                ) : (
                                  <>
                                    {row.test}
                                    {row.method && (
                                      <span className="text-[10px] font-normal text-[var(--muted)]">
                                        {' '}
                                        · {row.method}
                                      </span>
                                    )}
                                  </>
                                )}
                              </span>
                            </td>
                            {row.single ? (
                              <td colSpan={2} className="py-1.5 text-center tabular-nums">
                                <ExamValueCell cell={row.single} />
                              </td>
                            ) : (
                              <>
                                <td className="whitespace-nowrap py-1.5 text-right tabular-nums">
                                  <ExamValueCell cell={row.r} />
                                </td>
                                <td className="whitespace-nowrap py-1.5 pl-[18px] text-right tabular-nums">
                                  <ExamValueCell cell={row.l} />
                                </td>
                              </>
                            )}
                            <td className="whitespace-nowrap py-1.5 pl-[36px] text-[10.5px] text-[var(--muted)]">
                              {row.difference ? <SpanList spans={row.difference} /> : null}
                            </td>
                            <td className="py-1.5 pl-4 text-[10.5px] text-[var(--muted)]">
                              {row.note ?? ''}
                            </td>
                          </tr>
                        );
                      })}
                    {group.normal?.[kind] && (
                      <tr className="align-top" data-testid={`print-exam-normal-${kind}`}>
                        <td colSpan={span} className="py-1.5 text-[10.5px] leading-snug text-[var(--ink)]">
                          {group.normal[kind]}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </Fragment>
            );
          })}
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
    // One grid per row (not one table) so each row narrows beside the floated body map and returns to full width
    // below it (owner, 2026-11-27).
    <div
      className={`ap-kv text-[11px] leading-[1.45] ${spaced ? 'mt-2.5 border-t border-[var(--border)] pt-1.5' : 'mt-1'}`}
    >
      {rows.map((row, idx) => {
        const isContinuation = row.label === '';
        const rowBorder = idx === 0 || isContinuation ? '' : 'border-t border-[var(--border)]/70';
        return (
          <div
            key={`${row.label}-${idx}`}
            className={`grid grid-cols-[144px_minmax(0,1fr)] items-start ${rowBorder}`}
          >
            <div
              className={`pr-3 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)] ${
                isContinuation ? 'pb-1 pt-0.5' : 'py-1.5'
              }`}
            >
              {row.label}
            </div>
            <div
              className={`min-w-0 whitespace-pre-line text-[var(--ink)] ${isContinuation ? 'pb-1 pt-0.5' : 'py-1.5'}`}
            >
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
            </div>
          </div>
        );
      })}
    </div>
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
        <p className="whitespace-pre-line text-[11.5px] leading-[1.5] text-[var(--ink)]">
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
              <strong className="font-semibold text-[var(--rust)]">
                {rf.plural ? 'Red flags' : 'Red flag'}: {rf.text}
              </strong>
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

      {section.closing && section.closing.length > 0 && (
        <p
          className="mt-1.5 text-[11px] leading-[1.45] text-[var(--ink)]"
          data-testid="print-section-closing"
        >
          <SpanList spans={section.closing} />
        </p>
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
  /** Print toolbar "Include body map" (default on); off prints a text-only report. */
  includeBodyMap?: boolean;
  /** Print toolbar "Include psychosocial notes" (default off). */
  includePsychosocial?: boolean;
  /** Print toolbar "Condense normal findings" (default on): normal ROM / 5-of-5 strength rows fold into one line. */
  condenseNormal?: boolean;
  /** `insurer` inside the insurer packet: leaves out psychosocial, lifestyle, family history, systemic notes. */
  audience?: 'clinical' | 'insurer';
  /** The linked visit's date (YYYY-MM-DD); without it the note prints its own stamped date, or the day it was last saved. */
  visitDate?: string;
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
  includeBodyMap = true,
  includePsychosocial = false,
  condenseNormal = true,
  audience = 'clinical',
  visitDate,
}: AssessmentPrintDocumentProps) {
  const [sigFailed, setSigFailed] = useState(false);

  const model = useMemo(
    () => assessmentPrintModel(payload, { noteId: note.id, audience, includePsychosocial, condenseNormal }),
    [payload, note.id, audience, includePsychosocial, condenseNormal]
  );
  // The day of the assessment, in the clinic's own time zone. A later edit never moves it; it gets its own line.
  const referenceDate = visitDate || clinicalDateFor(note, undefined, clinicTimezone(clinic)) || undefined;
  const savedText = savedLine(note, referenceDate ?? '', clinicTimezone(clinic));
  const printed = useMemo(() => printablePayload(payload), [payload]);
  const showBodyMap = useMemo(
    () => includeBodyMap && hasPrintableBodyMarks(printed, referenceDate),
    [includeBodyMap, printed, referenceDate]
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
  // The card shows when it has something to say; on a draft it also shows "Not recorded" as a reminder. It no longer
  // has to fill the space beside the body map (Chief complaint flows there instead).
  const showSummaryCard = hasSummaryContent || note.status === 'draft';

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
    .ap-summary, .ap-bodymap, .ap-rf, .ap-sign, .ap-mx tr, .ap-kv > div {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .ap-reg, .ap-sub {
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
    /* iPad / iPhone Safari ignore @page and lay the sheet out narrower than A4, so names wrap and type looks
       oversized. Holding the printed width at the A4 text width (210mm - 2 x 14mm, with a little slack) makes them
       scale the page down instead; desktop browsers already print at this width. */
    @media print {
      .ap-sheet { min-width: 180mm; }
    }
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
      className="ap-sheet doc-paper mx-auto max-w-[210mm] overflow-hidden bg-[var(--surface)] text-[var(--ink)] shadow-sm print:max-w-none print:overflow-visible print:shadow-none"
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
        {savedText && (
          <p data-testid="note-edited-after-completion" className="mt-1 text-[10px] text-[var(--muted)]">
            {savedText}
          </p>
        )}

        {/* 5-column patient strip */}
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-[var(--border)] bg-[var(--paper)] px-3.5 py-2.5 text-[11px] sm:grid-cols-5 print:grid-cols-5">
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

        {/* Owner, 2026-11-27: the body map floats top right; the summary card beside it is only as tall as its content,
            and when it is short the Chief complaint section starts right under it, beside the map. A long card simply
            pushes Chief complaint below the map. */}
        <div className="ap-top mt-3.5 flow-root">
          {showBodyMap && (
            <div className="mb-3 w-full sm:float-right sm:ml-3.5 sm:w-[200px] print:float-right print:ml-3.5 print:w-[200px]">
              <PrintBodyMap payload={printed} referenceDate={referenceDate} />
            </div>
          )}
          {showSummaryCard && (
            <div
              className="ap-summary flex flex-col rounded-r-md border border-[var(--teal-light)] border-l-[3px] border-l-[var(--teal)] bg-[var(--teal-mist)] px-3.5 py-2.5"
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

          {model.sections
            .filter((section) => section.id === 'chief-complaint')
            .map((section) => (
              <SectionBlock
                key={section.id}
                section={section}
                complaintSide={model.complaintSide}
              />
            ))}
        </div>

        {/* Clinical sections in print order */}
        {model.sections
          .filter((section) => section.id !== 'chief-complaint')
          .map((section) => (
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
            <div className="text-[10px] text-[var(--muted)]">Dated {dateStr}</div>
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
              {note.status === 'draft' ? 'Unsigned draft' : 'Signature'}
            </div>
            {note.status !== 'draft' && therapist && !signer.imagePath && <NoSignatureHint name={therapist.name} />}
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
