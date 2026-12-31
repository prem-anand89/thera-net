import { useId, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { Pill, linkChip, pillSmAccent, pillSmDue } from '@/components/ui';
import { formatAppointmentWhen } from '@/domain/appointmentWhen';
import { clinicTimezone } from '@/domain/clinicRegion';
import { formatDateDMOrYear, formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import type { Appointment } from '@/domain/types';
import type { OpenPackageRow } from '@/services/dashboardService';

export interface StatusStripPayments {
  billedPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
  /** What "Collect" will actually record (sum of the dues of the visits it covers); falls back to outstandingPaise. */
  collectDuePaise?: number;
  billCount: number;
  advancePaise: number;
  onViewBills: () => void;
  onRecordAdvance?: () => void;
  /** Only when the patient has, or had, an advance and this person may change it. */
  onViewAdvances?: () => void;
  onCollect?: () => void;
}

export interface StatusStripSchedule {
  next?: Appointment;
  nextMore: number;
  nextPlace?: string;
  nextTherapist?: string;
  lastVisit?: { date: string; daysAgo: number; therapist: string };
  totalVisits: number;
  firstVisitOn?: string;
}

export interface StatusStripAttention {
  recentMissing: number;
  olderMissing: number;
  painToReview: boolean;
  /** The patient is still coming and has no completed assessment. */
  assessmentMissing?: { started: boolean } | null;
  batchVisitIds: string[];
  onReviewPain: () => void;
  onOpenNotesTab: () => void;
}

const DESKTOP_COLS: Record<number, string> = {
  1: 'desktop:grid-cols-1',
  2: 'desktop:grid-cols-2',
  3: 'desktop:grid-cols-3',
  4: 'desktop:grid-cols-4',
};

/** A calendar date (YYYY-MM-DD) of an instant in the clinic's zone, not the device's or UTC. */
function clinicDateOf(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/**
 * Borders and spans for one cell of the strip. No divide-* utilities: they out-rank a breakpoint's own border
 * classes, so the 1 / 2 / N column layouts each get explicit ones. Phone: stacked, hairline above every cell but the
 * first. Tab (2 columns): a hairline above every row after the first, one between the two halves of a row, a lone
 * last cell spans both, and Needs attention always takes a full row. Desktop: one row, hairlines between cells.
 */
function cellClass(index: number, total: number, isAttention: boolean): string {
  const regular = isAttention ? total - 1 : total;
  const c: string[] = [];
  if (index > 0) c.push('border-t border-[var(--border)]');
  if (isAttention) {
    if (index > 0) c.push('tab:border-t');
    c.push('tab:col-span-2 desktop:col-span-1');
  } else {
    if (index === 1) c.push('tab:border-t-0');
    if (index >= 2) c.push('tab:border-t');
    if (index % 2 === 0) {
      if (index + 1 < regular) c.push('tab:border-r');
      else c.push('tab:col-span-2 desktop:col-span-1');
    }
  }
  c.push('desktop:border-t-0 desktop:border-r-0');
  if (index > 0) c.push('desktop:border-l');
  return c.join(' ');
}

const COL_HEADER_LABEL = 'text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]';

function daysAgoText(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

/**
 * Single hairline-divided status strip replacing the old Patient Profile right rail:
 * Payments & package · Plan & schedule · Stay (when admitted) · Needs attention (clinical only).
 */
export function PatientStatusStrip({
  patientId,
  backTo,
  roles,
  payments,
  packages,
  treatmentCounts,
  schedule,
  followUp,
  onBook,
  stay,
  attention,
}: {
  patientId: string;
  backTo?: PatientProfileBackTarget;
  roles: { clinical: boolean; canCollect: boolean };
  payments: StatusStripPayments | null;
  packages: readonly OpenPackageRow[];
  treatmentCounts?: ReadonlyMap<string, ReadonlyMap<string, number>>;
  schedule: StatusStripSchedule | null;
  followUp?: ReactNode;
  onBook?: () => void;
  stay: ReactNode | null;
  attention: StatusStripAttention | null;
}) {
  const clinic = useClinic();
  const totalsId = useId();
  const [expandedPkgIds, setExpandedPkgIds] = useState<Set<string>>(() => new Set());
  const [showAllPackages, setShowAllPackages] = useState(false);
  const [showPaymentTotals, setShowPaymentTotals] = useState(false);

  const showPaymentsCol = Boolean(payments) || packages.length > 0;
  const showScheduleCol = Boolean(schedule || followUp || onBook);
  const showStayCol = stay !== null && stay !== undefined && stay !== false;
  const showAttentionCol = Boolean(
    roles.clinical &&
      attention &&
      (attention.recentMissing > 0 || attention.olderMissing > 0 || attention.painToReview || attention.assessmentMissing)
  );

  const visibleColCount =
    (showPaymentsCol ? 1 : 0) +
    (showScheduleCol ? 1 : 0) +
    (showStayCol ? 1 : 0) +
    (showAttentionCol ? 1 : 0);

  if (visibleColCount === 0) return null;

  let cellIndex = 0;
  const nextCell = (isAttention = false) => cellClass(cellIndex++, visibleColCount, isAttention);
  // Three or more columns leave each one too narrow for three money tiles in a row: stack Outstanding over a 2-up pair.
  const compactTiles = visibleColCount >= 3;

  const togglePackageTreatments = (pkgId: string) => {
    setExpandedPkgIds((prev) => {
      const next = new Set(prev);
      if (next.has(pkgId)) next.delete(pkgId);
      else next.add(pkgId);
      return next;
    });
  };

  const visiblePackages = showAllPackages ? packages : packages.slice(0, 2);
  const hiddenPkgCount = Math.max(0, packages.length - 2);

  return (
    <section
      aria-label="Patient status"
      className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
    >
      <div
        className={`grid grid-cols-1 tab:grid-cols-2 ${
          DESKTOP_COLS[visibleColCount] ?? 'desktop:grid-cols-3'
        }`}
      >
        {showPaymentsCol && (
          <div className={`p-4 ${nextCell()}`} data-testid="status-col-payments">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className={COL_HEADER_LABEL}>Payments &amp; package</h2>
              {payments && payments.billCount > 0 && (
                <Button type="button" className={linkChip} onClick={payments.onViewBills}>
                  {payments.billCount} {payments.billCount === 1 ? 'bill' : 'bills'} · View
                </Button>
              )}
            </div>

            {payments && (
              <>
                <div
                  className={`grid grid-cols-2 gap-2 ${compactTiles ? '' : 'sm:grid-cols-3'}`}
                  data-testid="payments-tiles"
                >
                  <div
                    className={`col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 ${
                      compactTiles ? 'sm:order-3' : 'sm:order-3 sm:col-span-1 sm:block sm:p-2'
                    } ${
                      payments.outstandingPaise > 0
                        ? 'border-[var(--rust)]/30 bg-[var(--rust-light)]/50'
                        : 'border-[var(--border)] bg-[var(--paper)]/60'
                    }`}
                  >
                    <div>
                      <div
                        className={`text-[11px] ${
                          payments.outstandingPaise > 0 ? 'text-[var(--rust)]' : 'text-[var(--muted)]'
                        }`}
                      >
                        Outstanding
                      </div>
                      <div
                        className={`font-num mt-0.5 text-base font-semibold sm:text-sm ${
                          payments.outstandingPaise > 0 ? 'text-[var(--rust)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        {formatAmount(payments.outstandingPaise)}
                      </div>
                    </div>
                    {payments.outstandingPaise > 0 && roles.canCollect && payments.onCollect && (
                      <Button
                        type="button"
                        className={`${pillSmDue} whitespace-normal text-left ${compactTiles ? '' : 'sm:mt-1.5'}`}
                        onClick={payments.onCollect}
                      >
                        Collect {formatAmount(payments.collectDuePaise ?? payments.outstandingPaise)}
                      </Button>
                    )}
                  </div>

                  <div className="col-span-2 sm:hidden">
                    <Button
                      type="button"
                      aria-expanded={showPaymentTotals}
                      aria-controls={`${totalsId}-billed ${totalsId}-collected`}
                      onClick={() => setShowPaymentTotals((v) => !v)}
                      className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--teal)] hover:underline"
                    >
                      {showPaymentTotals ? 'Hide billed & collected' : 'Show billed & collected'}
                    </Button>
                  </div>

                  <div
                    id={`${totalsId}-billed`}
                    className={`${
                      showPaymentTotals ? 'block' : 'hidden'
                    } rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-2 sm:order-1 sm:block`}
                  >
                    <div className="text-[11px] text-[var(--muted)]">Billed</div>
                    <div className="font-num mt-0.5 text-sm font-semibold text-[var(--ink)]">
                      {formatAmount(payments.billedPaise)}
                    </div>
                  </div>
                  <div
                    id={`${totalsId}-collected`}
                    className={`${
                      showPaymentTotals ? 'block' : 'hidden'
                    } rounded-lg border border-[var(--teal-light)] bg-[var(--teal-mist)] p-2 sm:order-2 sm:block`}
                  >
                    <div className="text-[11px] text-[var(--teal-strong)]">Collected</div>
                    <div className="font-num mt-0.5 text-sm font-semibold text-[var(--teal-strong)]">
                      {formatAmount(payments.collectedPaise)}
                    </div>
                  </div>
                </div>

                {(payments.advancePaise > 0 || payments.onViewAdvances || (roles.canCollect && payments.onRecordAdvance)) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {payments.advancePaise > 0 &&
                      (roles.canCollect && payments.onRecordAdvance ? (
                        <Button
                          type="button"
                          onClick={payments.onRecordAdvance}
                          className="inline-flex items-center rounded-full bg-[var(--moss-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--moss-strong)] hover:bg-[var(--moss-light)]/80"
                        >
                          Advance {formatAmount(payments.advancePaise)}
                        </Button>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[var(--moss-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--moss-strong)]">
                          Advance {formatAmount(payments.advancePaise)}
                        </span>
                      ))}
                    {roles.canCollect && payments.onRecordAdvance && (
                      <Button type="button" className={linkChip} onClick={payments.onRecordAdvance}>
                        + Advance
                      </Button>
                    )}
                    {payments.onViewAdvances && (
                      <Button type="button" className={linkChip} onClick={payments.onViewAdvances}>
                        Change or refund
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}

            <div className={`${payments ? 'mt-3 border-t border-[var(--border)] pt-3' : ''}`}>
              {packages.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">No open package</p>
              ) : (
                <ul className="space-y-2.5">
                  {visiblePackages.map((p) => {
                    const pct = Math.min(100, Math.round((p.sessionsLogged / p.packageTotal) * 100));
                    const counts = treatmentCounts?.get(p.packageGroupId);
                    const hasCounts = Boolean(counts && counts.size > 0);
                    const expanded = expandedPkgIds.has(p.packageGroupId);
                    return (
                      <li key={p.packageGroupId} className="text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[var(--ink)]">
                            <strong className="font-semibold">{p.serviceName}</strong> ·{' '}
                            <span className="font-num">
                              {p.sessionsLogged} of {p.packageTotal}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-center gap-1">
                            {p.expiry === 'expired' && <Pill tone="rust">Expired</Pill>}
                            {p.stale && <Pill tone="amber">⚠ Stale</Pill>}
                            {!p.stale && p.nearingCompletion && <Pill tone="amber">Renew soon</Pill>}
                          </span>
                        </div>
                        <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--paper)]">
                          <span className="block h-full rounded-full bg-[var(--teal)]" style={{ width: `${pct}%` }} />
                        </div>
                        <p className="font-num text-[11px] text-[var(--muted)]" data-testid="package-last-visit">
                          {p.sessionsLogged} {p.sessionsLogged === 1 ? 'session' : 'sessions'} · last {formatDateDMOrYear(p.lastVisitOn)} ·{' '}
                          {daysAgoText(p.daysSinceLastVisit)}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                          <span>{p.expiresOn ? `expires ${formatDateDMY(p.expiresOn)}` : ''}</span>
                          {hasCounts && (
                            <Button
                              type="button"
                              aria-expanded={expanded}
                              className={linkChip}
                              onClick={() => togglePackageTreatments(p.packageGroupId)}
                            >
                              treatments {expanded ? '▴' : '▾'}
                            </Button>
                          )}
                        </div>
                        {hasCounts && expanded && counts && (
                          <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--muted)]">
                            {[...counts.entries()].map(([name, count]) => (
                              <span key={name}>
                                {name}: {count}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {hiddenPkgCount > 0 && (
                <Button
                  type="button"
                  className={`${linkChip} mt-2`}
                  onClick={() => setShowAllPackages((v) => !v)}
                >
                  {showAllPackages ? 'Show fewer ▴' : `+${hiddenPkgCount} more packages ▾`}
                </Button>
              )}
            </div>
          </div>
        )}

        {showScheduleCol && (
          <div className={`p-4 ${nextCell()}`} data-testid="status-col-schedule">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className={COL_HEADER_LABEL}>Plan &amp; schedule</h2>
              {onBook && (
                <Button type="button" className={linkChip} onClick={onBook}>
                  Book
                </Button>
              )}
            </div>

            <dl className="divide-y divide-[var(--border)]/60 text-xs">
              {schedule?.next && (
                <div className="pb-2">
                  <dt className="text-[11px] font-medium text-[var(--muted)]">Next appointment</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <strong className="font-num font-semibold">
                        {formatAppointmentWhen(schedule.next.scheduledAt, clinicTimezone(clinic))}
                      </strong>
                      {schedule.nextPlace && <Pill tone="slate">{schedule.nextPlace}</Pill>}
                      {schedule.nextTherapist && <span className="text-[var(--muted)]">· {schedule.nextTherapist}</span>}
                      <Link
                        to="/schedule"
                        search={{ date: clinicDateOf(schedule.next.scheduledAt, clinicTimezone(clinic)) }}
                        className="font-medium text-[var(--teal)] hover:underline"
                      >
                        View in schedule →
                      </Link>
                      {schedule.nextMore > 0 && (
                        <span className="text-[var(--muted)]">+{schedule.nextMore} more booked</span>
                      )}
                    </span>
                  </dd>
                </div>
              )}

              {followUp && (
                <div className={schedule?.next ? 'py-2' : 'pb-2'}>
                  <dt className="text-[11px] font-medium text-[var(--muted)]">Follow-up</dt>
                  <dd className="mt-0.5 [&>*]:mt-0">{followUp}</dd>
                </div>
              )}

              {schedule && (
                <div className={schedule.next || followUp ? 'py-2' : 'pb-2'}>
                  <dt className="text-[11px] font-medium text-[var(--muted)]">Last visit</dt>
                  <dd className="mt-0.5 text-[var(--muted)]">
                    {schedule.lastVisit ? (
                      <>
                        <strong className="font-num font-semibold text-[var(--ink)]">
                          {formatDateDMOrYear(schedule.lastVisit.date)}
                        </strong>{' '}
                        · {daysAgoText(schedule.lastVisit.daysAgo)} · {schedule.lastVisit.therapist}
                      </>
                    ) : (
                      <span>No visits yet</span>
                    )}
                  </dd>
                </div>
              )}

              {schedule && schedule.totalVisits > 0 && (
                <div className="pt-2">
                  <dt className="text-[11px] font-medium text-[var(--muted)]">Visits</dt>
                  <dd className="mt-0.5 text-[var(--muted)]">
                    <strong className="font-num font-semibold text-[var(--ink)]">{schedule.totalVisits} in total</strong>
                    {schedule.firstVisitOn ? (
                      <span className="font-num"> · first {formatDateDMY(schedule.firstVisitOn)}</span>
                    ) : null}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}

        {showStayCol && (
          <div className={`p-4 ${nextCell()}`} data-testid="status-col-stay">
            <h2 className={`${COL_HEADER_LABEL} mb-2.5`}>Stay</h2>
            {stay}
          </div>
        )}

        {showAttentionCol && attention && (
          <div
            className={`bg-[var(--amber-light)]/45 p-4 ${nextCell(true)}`}
            data-testid="status-col-attention"
          >
            <h2 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--amber-strong)]">
              Needs attention
            </h2>
            <ul className="space-y-2 text-xs text-[var(--ink)]">
              {attention.assessmentMissing && (
                <li className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {attention.assessmentMissing.started ? 'Initial assessment not finished' : 'No initial assessment yet'}
                  </span>
                  <Link
                    to="/patients/$patientId/notes/new"
                    params={{ patientId }}
                    search={backTo ? { from: backTo } : undefined}
                    className={pillSmAccent}
                  >
                    {attention.assessmentMissing.started ? 'Continue' : 'Start assessment'}
                  </Link>
                </li>
              )}

              {attention.recentMissing > 0 && (
                <li className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="font-num">{attention.recentMissing}</strong>{' '}
                    {attention.recentMissing === 1 ? 'visit' : 'visits'} in the last 30 days{' '}
                    {attention.recentMissing === 1 ? 'needs' : 'need'} a note
                  </span>
                  <Link
                    to="/patients/$patientId/notes/session-batch"
                    params={{ patientId }}
                    search={{
                      visitIds: attention.batchVisitIds,
                      ...(backTo ? { from: backTo } : {}),
                    }}
                    className={pillSmAccent}
                  >
                    Add notes
                  </Link>
                </li>
              )}

              {attention.olderMissing > 0 && (
                <li className="flex flex-wrap items-center justify-between gap-2 text-[var(--muted)]">
                  <span>
                    <strong className="font-num font-semibold text-[var(--ink)]">{attention.olderMissing}</strong>{' '}
                    older {attention.olderMissing === 1 ? 'needs' : 'need'} a note
                  </span>
                  <Button
                    type="button"
                    className={linkChip}
                    onClick={attention.onOpenNotesTab}
                  >
                    Notes tab →
                  </Button>
                </li>
              )}

              {attention.painToReview && (
                <li className="flex flex-wrap items-center justify-between gap-2">
                  <span>Pain reported on the home program</span>
                  <Button type="button" className={pillSmAccent} onClick={attention.onReviewPain}>
                    Review
                  </Button>
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
