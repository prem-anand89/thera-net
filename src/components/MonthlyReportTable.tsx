import { Link } from '@tanstack/react-router';
import { formatAmount } from '@/domain/money';
import { th, thNum, td, tdNum, InfoTip } from './ui';
import type { MonthlyReport, TherapistMonthRow } from '@/services/reportService';
import type { FyMonth } from '@/domain/fiscalYear';

/**
 * Per-therapist totals table — used on the Reports page and the monthly
 * ledger PDF.
 *
 * `partnerSplit` (default on) shows the clinic-share / TDS / Post-Tax /
 * partner-share columns; a simple clinic turns it off and sees just billed
 * totals. `showPostTax` further drops just the Post Tax column on top of
 * that — at 0% TDS nothing is withheld, so it would only repeat the
 * clinic-share figure. `Net` (Post-Tax adjusted for same-visit Shared/Split splits AND
 * automatic package-session attribution — see TherapistMonthRow.netPostTaxPaise)
 * always shows, on both the Reports page and the partner-facing PDF, since
 * it's the one number that answers "how much did this therapist actually
 * generate" regardless of billing quirks. `showShared` additionally reveals
 * the raw internal-split mechanics (the Shared column) — off by default on
 * the partner PDF, which otherwise stays purely about billed figures the
 * partner reconciles.
 */
export function MonthlyReportTable({
  report,
  partnerSplit = true,
  showPostTax = true,
  showShared = false,
  own = 'Clinic',
  partner = 'Partner',
  auditLinkMonth,
}: {
  report: MonthlyReport | undefined;
  partnerSplit?: boolean;
  /** Separate from `partnerSplit`: at 0% TDS nothing is actually withheld,
   *  so Post Tax {own} would just repeat {own} Share — pass false to drop
   *  the redundant column while keeping the rest of the split breakdown. */
  showPostTax?: boolean;
  showShared?: boolean;
  own?: string;
  partner?: string;
  /** When set, a row whose Net is negative gets a "Why?" link straight to
   *  that visit's entry in the Attribution Audit tab — a zero-visit,
   *  negative-Net row (a colleague ran this period's session of a package
   *  this therapist billed) reads as a bug to anyone who hasn't read
   *  reportService's own packageAttributionDeltas doc. Omit on print
   *  surfaces, which have no in-app navigation to link to. */
  auditLinkMonth?: FyMonth;
}) {
  // Only when someone actually assisted on a colleague's visit this month.
  const showAssisted = (report?.rows ?? []).some((r) => r.assistedVisitCount > 0);
  const cells = (r: TherapistMonthRow, isTotal = false) => (
    <>
      <td className={tdNum}>{formatAmount(r.billPaise)}</td>
      {partnerSplit && <td className={tdNum}>{formatAmount(r.clinicSharePaise)}</td>}
      {partnerSplit && <td className={tdNum}>{formatAmount(r.tdsPaise)}</td>}
      {partnerSplit && showPostTax && <td className={tdNum}>{formatAmount(r.postTaxPaise)}</td>}
      {partnerSplit && <td className={tdNum}>{formatAmount(r.partnerSharePaise)}</td>}
      {showShared && (
        <td className={tdNum}>
          {r.sharedPaise !== 0 ? (
            auditLinkMonth && !isTotal ? (
              <Link
                to="/ledger"
                search={{ tab: 'credits', year: auditLinkMonth.year, month: auditLinkMonth.month, therapist: r.therapistId, bill: 1 }}
                className="hover:underline"
                title="See the visits behind this"
              >
                {formatAmount(r.sharedPaise)}
              </Link>
            ) : (
              formatAmount(r.sharedPaise)
            )
          ) : (
            '—'
          )}
        </td>
      )}
      <td className={`${tdNum} font-semibold bg-[var(--teal-light)]/10 text-[var(--ink)]`}>
        {auditLinkMonth && r.netPostTaxPaise < 0 && (
          <Link
            to="/ledger"
            search={{ tab: 'credits', year: auditLinkMonth.year, month: auditLinkMonth.month, therapist: r.therapistId, bill: 1 }}
            aria-label="Why is net negative? See attribution audit"
            title="See attribution audit"
            className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] align-middle text-[11px] font-semibold text-[var(--teal)] hover:border-[var(--teal)] hover:bg-[var(--teal-light)]/30"
          >
            ?
          </Link>
        )}
        <span>{formatAmount(r.netPostTaxPaise)}</span>
      </td>
      <td className={tdNum}>{r.visitCount}</td>
      {showAssisted && <td className={tdNum}>{isTotal ? '—' : r.assistedVisitCount}</td>}
      <td className={tdNum}>{r.uniquePatients}</td>
    </>
  );

  return (
    <table className="min-w-full divide-y divide-[var(--border)]">
      {showAssisted && (
        <caption className="caption-bottom px-3 py-2 text-left text-xs text-[var(--muted)]">
          Total counts each visit once; therapists&apos; patients treated can add up to more.
        </caption>
      )}
      <thead className="bg-[var(--paper)]">
        <tr>
          <th className={`${th} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)]`}>
            Therapist
          </th>
          <th className={thNum}>Bill Amount</th>
          {partnerSplit && (
            <th className={thNum}>
              {showShared && <InfoTip text={`The clinic's own cut of the bill, before tax (${own} split % from Setup).`} />}
              <span className={showShared ? 'ml-1' : undefined}>{own} Share</span>
            </th>
          )}
          {partnerSplit && (
            <th className={thNum}>
              {showShared && <InfoTip text="Tax Deducted at Source — withheld before payout, per the clinic's TDS basis." />}
              <span className={showShared ? 'ml-1' : undefined}>TDS Deducted</span>
            </th>
          )}
          {partnerSplit && showPostTax && (
            <th className={thNum}>
              {showShared && <InfoTip text={`${own} Share after TDS — what the clinic actually keeps from this bill.`} />}
              <span className={showShared ? 'ml-1' : undefined}>Post Tax {own}</span>
            </th>
          )}
          {partnerSplit && (
            <th className={thNum}>
              {showShared && (
                <InfoTip
                  text={`${partner}'s share of the bill — the remainder after ${own}'s split %, before either side's tax. See TDS Deducted separately for what's withheld from ${own}'s cut.`}
                />
              )}
              <span className={showShared ? 'ml-1' : undefined}>{partner} Share</span>
            </th>
          )}
          {showShared && (
            <th className={thNum}>
              <InfoTip text="Money moved between therapists on split visits — negative for who gave it up, positive for who received it. Always nets to zero. Shown here as a share of the gross bill; the amount actually reflected in Net is the same % applied to the post-tax figure, so the two won't match exactly when tax applies." />
              <span className="ml-1">Shared</span>
            </th>
          )}
          <th className={`${thNum} bg-[var(--teal-light)]/10 text-[var(--teal-strong)] font-bold`}>
            <InfoTip text={`Post Tax ${own}, adjusted for same-visit splits and for a multi-session package's total spread evenly across the therapists who ran its sessions — the real figure for "how much did this therapist generate," not just whoever it was billed under.`} />
            <span className="ml-1">Net</span>
          </th>
          <th className={thNum}>
            {showShared && <InfoTip text="Visits billed under this therapist's name. The bill, share, TDS and partner columns use the same visits." />}
            <span className={showShared ? 'ml-1' : undefined}>Visits</span>
          </th>
          {showAssisted && (
            <th className={thNum}>
              {showShared && <InfoTip text="Visits billed under a colleague where this therapist delivered a service. They are not in the Visits count; the revenue share from them is in Shared and Net." />}
              <span className={showShared ? 'ml-1' : undefined}>Assisted</span>
            </th>
          )}
          <th className={thNum}>Patients</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
        {(report?.rows ?? []).map((r) => (
          <tr key={r.therapistId} className="hover:bg-[var(--paper)]/50 transition-colors">
            <td
              className={`${td} sticky left-0 z-[1] bg-[var(--surface)] shadow-[2px_0_4px_rgba(0,0,0,0.04)] font-medium text-[var(--ink)]`}
            >
              {r.therapistName}
            </td>
            {cells(r)}
          </tr>
        ))}
      </tbody>
      {report && (
        <tfoot className="border-t-2 border-[var(--border)] bg-[var(--paper)] font-semibold text-sm">
          <tr>
            <td
              className={`${td} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)] font-semibold text-[var(--ink)]`}
            >
              Total
            </td>
            {cells(report.total, true)}
          </tr>
        </tfoot>
      )}
    </table>
  );
}
