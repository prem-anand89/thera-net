import { partnerCutLabel } from '@/domain/split';
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, reportService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicToday } from '@/domain/clinicRegion';
import { formatAmount } from '@/domain/money';
import { fiscalYearOf, monthsOfFiscalYear, monthName, type FyMonth } from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels } from '@/domain/types';
import {
  btnSecondary,
  chipSelect,
  chipSelectChevron as chevron,
} from '@/components/ui';
import { MonthlyReportTable } from '@/components/MonthlyReportTable';
import { useDepartment } from '@/app/DepartmentContext';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';

export function MonthlyStatementPage({
  selectedMonth,
  onSelectMonth,
  hidePeriodControls = false,
}: {
  selectedMonth?: FyMonth;
  onSelectMonth?: (m: FyMonth) => void;
  hidePeriodControls?: boolean;
} = {}) {
  const clinic = useClinic();
  const { canViewTeamPay } = usePermissions();
  const { department } = useDepartment();
  const labels = clinicShareLabels(clinic);
  const { partnerSplit, therapistSplit } = clinicBillingConfig(clinic);
  const today = clinicToday(clinic);
  const { currentYear, currentMonth } = useMemo(
    () => ({ currentYear: Number(today.slice(0, 4)), currentMonth: Number(today.slice(5, 7)) }),
    [today]
  );
  const currentFy = fiscalYearOf(new Date(currentYear, currentMonth - 1, 1), clinic.fyStartMonth);
  const initial = selectedMonth ?? { year: currentYear, month: currentMonth };
  const [fyStartYear, setFyStartYear] = useState(
    fiscalYearOf(new Date(initial.year, initial.month - 1, 1), clinic.fyStartMonth).startYear
  );
  const [month, setMonth] = useState(`${initial.year}-${initial.month}`);

  useEffect(() => {
    if (!selectedMonth) return;
    setFyStartYear(fiscalYearOf(new Date(selectedMonth.year, selectedMonth.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${selectedMonth.year}-${selectedMonth.month}`);
  }, [selectedMonth?.year, selectedMonth?.month, clinic.fyStartMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const months = useMemo(
    () => monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth),
    [fyStartYear, clinic.fyStartMonth]
  );

  const selected = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    return { year: y, month: m };
  }, [month]);

  function selectMonth(next: FyMonth) {
    setFyStartYear(fiscalYearOf(new Date(next.year, next.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${next.year}-${next.month}`);
    onSelectMonth?.(next);
  }

  function changeFy(startYear: number) {
    setFyStartYear(startYear);
    const inYear = monthsOfFiscalYear(startYear, clinic.fyStartMonth);
    const pick =
      inYear.find((m) => m.year === currentYear && m.month === currentMonth) ??
      inYear[inYear.length - 1];
    setMonth(`${pick.year}-${pick.month}`);
    onSelectMonth?.(pick);
  }

  const report = useLiveQuery(
    () => reportService.monthly(clinic.id, selected, department),
    [clinic.id, selected.year, selected.month, department]
  );

  const collection = useLiveQuery(
    () => dashboardService.monthlyCollection(clinic.id, selected, undefined, department),
    [clinic.id, selected.year, selected.month, department]
  );

  // A 0% TDS rate leaves the split itself in place, but with nothing
  // actually withheld "Post-Tax" no longer describes the figure.
  const showPostTax = useMemo(
    () => partnerSplit && (report?.total.tdsPaise ?? 0) > 0,
    [partnerSplit, report]
  );

  const clinicDepts = useMemo(() => clinicDepartments(clinic), [clinic]);

  async function downloadCsv() {
    if (!report) return;
    let csv: string;
    if (clinicDepts.length > 1) {
      const departmentSections = await Promise.all(
        clinicDepts.map(async (d) => ({
          label: DEPARTMENT_LABELS[d],
          report: await reportService.monthly(clinic.id, selected, d),
        }))
      );
      const combined = await reportService.monthly(clinic.id, selected);
      csv = reportService.toCsv(report, {
        labels,
        partnerSplit,
        showPostTax: partnerSplit && combined.total.tdsPaise > 0,
        therapistSplit,
        departmentSections,
        allDepartmentsTotal: combined.total,
      });
    } else {
      csv = reportService.toCsv(report, { labels, partnerSplit, showPostTax, therapistSplit });
    }
    const blob = new Blob([csv], {
      type: 'text/csv',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clinic.invoicePrefix}-report-${selected.year}-${String(selected.month).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="sr-only">Monthly statement</h2>
          <p className="text-sm font-medium text-[var(--ink)]">
            {monthName(selected.month)} {selected.year}
          </p>
          <p className="text-xs text-[var(--muted)]">
            Audited revenue breakdown
          </p>
        </div>
        {/* `w-full` on mobile (its own line below the title) vs `sm:w-auto` to sit
            beside the title once there's room. Wraps instead of scrolling
            sideways so the Export buttons are never cut off the edge. */}
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!hidePeriodControls && (
            <>
              <select
                className={chipSelect}
                style={chevron}
                aria-label="Fiscal year"
                value={fyStartYear}
                onChange={(e) => changeFy(Number(e.target.value))}
              >
                {[currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear].map((y) => (
                  <option key={y} value={y}>
                    FY{' '}
                    {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
                  </option>
                ))}
              </select>
              <select
                className={chipSelect}
                style={chevron}
                aria-label="Month"
                value={month}
                onChange={(e) => {
                  const [y, m] = e.target.value.split('-').map(Number);
                  selectMonth({ year: y, month: m });
                }}
              >
                {months.map((m) => (
                  <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                    {monthName(m.month)} {m.year}
                  </option>
                ))}
              </select>
              <span className="hidden h-5 w-px shrink-0 bg-[var(--border)] sm:block" aria-hidden />
            </>
          )}
          <button
            type="button"
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
            onClick={() => void downloadCsv()}
          >
            Export CSV
          </button>
          <Link
            to="/insights/print"
            search={{ year: selected.year, month: selected.month }}
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
          >
            Export as PDF
          </Link>
        </div>
      </div>

      {/* Executive Monthly KPI Summary Ribbon */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--teal-light)] text-xs font-semibold text-[var(--teal-strong)]">
              📊
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              {monthName(selected.month)} {selected.year} Summary
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/insights"
              className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)] hover:underline inline-flex items-center gap-1"
            >
              <span aria-hidden="true">←</span>
              <span>Trends</span>
            </Link>
            {canViewTeamPay && (
              <Link
                to="/insights"
                search={{ tab: 'payouts', section: 'therapists', year: selected.year, month: selected.month }}
                className="text-xs font-medium text-[var(--teal)] hover:underline inline-flex items-center gap-1"
              >
                <span>Settle {monthName(selected.month)} in Payouts</span>
                <span aria-hidden="true">→</span>
              </Link>
            )}
          </div>
        </div>

        <div className={`grid grid-cols-2 gap-2.5 sm:gap-3 ${partnerSplit ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {/* Card 1: Total Billed */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
              Total Billed
            </div>
            <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
              {report ? formatAmount(report.total.billPaise) : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
              {report?.total.billedSessionCount ?? 0} billed sessions
            </div>
          </div>

          {/* Card 2, no partner: what was actually received. (With a partner the clinic's share is the figure that matters.) */}
          {!partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                Collected
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--teal-strong)] truncate">
                {collection ? formatAmount(collection.collectedPaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {collection
                  ? collection.billedPaise > collection.collectedPaise
                    ? `${formatAmount(collection.billedPaise - collection.collectedPaise)} still due`
                    : 'Nothing due'
                  : '—'}
              </div>
            </div>
          )}

          {/* Card 2: Clinic Share (Net) */}
          {partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                {showPostTax ? `Post-Tax ${labels.own}` : `${labels.own} Share`}
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--teal-strong)] truncate">
                {report ? formatAmount(report.total.netPostTaxPaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {report && (report.total.tdsPaise ?? 0) > 0 ? (
                  <span>TDS: {formatAmount(report.total.tdsPaise)} withheld</span>
                ) : (
                  <span>Net clinic earnings</span>
                )}
              </div>
            </div>
          )}

          {/* Card 3: Partner Share (if applicable) */}
          {partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                {labels.partner} Share
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
                {report ? formatAmount(report.total.partnerSharePaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {partnerCutLabel(clinic, department)}
              </div>
            </div>
          )}

          {/* Card 4: Visits & Patients */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
              Visits & Patients
            </div>
            <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
              {report ? `${report.total.visitCount} visits` : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
              {report ? `${report.total.uniquePatients} unique patients` : '—'}
            </div>
          </div>
        </div>
      </div>

      <p className="mb-2 text-xs text-[var(--muted)] sm:hidden">
        Swipe sideways to see more columns.
      </p>
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div className="overflow-x-auto overscroll-x-contain">
          <MonthlyReportTable
            report={report}
            partnerSplit={partnerSplit}
            showPostTax={showPostTax}
            showShared={therapistSplit}
            own={labels.own}
            partner={labels.partner}
            auditLinkMonth={therapistSplit ? selected : undefined}
          />
        </div>
      </div>
      {therapistSplit && (
        <p className="text-xs text-[var(--muted)]">
          Wondering where a Shared or Net figure came from?{' '}
          <Link
            to="/ledger"
            search={{ tab: 'credits', year: selected.year, month: selected.month, bill: 1 }}
            className="font-medium text-[var(--teal)] hover:underline"
          >
            See Credits
          </Link>{' '}
          for this month's per-visit detail.
        </p>
      )}

      <p className="text-xs text-[var(--muted)]">
        Patients = unique patients in the month, not visit count.
        {partnerSplit && (
          <>
            {' '}
            TDS basis for new visits:{' '}
            {clinic.tdsBasis === 'gross_bill'
              ? `${clinic.taxPct}%-of-gross-bill (matches the ${labels.partner} sheet)`
              : `on ${labels.own} share`}
            ; each visit keeps the basis and rates that were active when it was billed.
          </>
        )}
      </p>
    </div>
  );
}
