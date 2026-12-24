import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { formatAmount, type Paise } from '@/domain/money';
import { DEPARTMENT_LABELS } from '@/domain/departments';
import { formatDateDMY, monthName, type FyMonth } from '@/domain/fiscalYear';
import {
  buildPayslipWhatsAppUrl,
  pendingStatutoryAdjustments,
  ruleInForce,
  type EarningsLine,
  type PendingStatutoryAdjustment,
} from '@/domain/therapistPay';
import { toFriendlyMessage } from '@/lib/errors';
import { PayPlanSheet } from './PayPlanSheet';
import { useInFlight } from './useInFlight';
import { useLossOfPay } from './useLossOfPay';
import { ChangedAfterLock, lossTotal, LossOfPayBox } from './LossOfPayBox';
import { AdjustmentForm, MonthBanner } from './PayMonthControls';
import { PayPaymentForm } from './PayPaymentForm';
import { MarkAllPaidDialog } from './MarkAllPaidDialog';
import { PayslipRequestsCard } from './PayslipRequestsCard';
import { changedAfter, lossCountText, lossDates, lossItems, lossNote, noLongerLost, type LossItem } from '@/domain/lossOfPay';
import { adjustmentLabel, isEarningKind, PAY_METHOD_LABELS } from '@/domain/payAdjustments';
import { clinicCountryCode, clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { askConfirm } from '@/lib/notify';
import {
  ErrorNote,
  InfoTip,
  inputCls,
  pillPrimary,
  pillSmAccent,
  pillSmDanger,
  pillSmNeutral,
  SectionCard,
} from '@/components/ui';

const BASIS_LABEL = { clinic_share: 'net revenue', post_tax: 'net revenue after tax' } as const;
const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

const daysAre = (days: readonly unknown[]) => (days.length > 1 ? 'are' : 'is');
const daysWere = (days: readonly unknown[]) => (days.length > 1 ? 'were' : 'was');
const monthStartDate = (m: FyMonth) => `${m.year}-${String(m.month).padStart(2, '0')}-01`;

/** One line of a therapist's earnings in words, e.g. "Home: 40% of net revenue (₹12,000)". */
export function earningsLineText(l: EarningsLine): string {
  const place = l.place ? DEPARTMENT_LABELS[l.place] : '';
  if (l.kind === 'salary') return 'Fixed pay (monthly salary)';
  if (l.kind === 'percent') return `${place}: ${l.pct}% of ${BASIS_LABEL[l.basis!]} (${signed(l.basePaise!)})`;
  if (l.kind === 'package_adjustment') {
    const what = l.basePaise! < 0 ? 'Package visits seen by colleagues' : "Package visits you saw for colleagues' patients";
    return `${place}: ${what}${l.pct === 100 ? '' : ` (${l.pct}% of ${signed(l.basePaise!)})`}`;
  }
  const n = Math.round(l.count! * 100) / 100;
  const extras = [
    l.packageSessions ? `${Math.round(l.packageSessions * 100) / 100} package session${l.packageSessions === 1 ? '' : 's'}` : '',
    l.complimentary ? `${Math.round(l.complimentary * 100) / 100} complimentary` : '',
  ].filter(Boolean);
  return `${place}: ${n} visit${n === 1 ? '' : 's'} × ${formatAmount(l.unitPaise!)}${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

/**
 * Admin-only: what each therapist earned this month under their pay plan, the payments made, and what is still
 * due; plus a small editor for the plans. Pay data is server-only, so this card needs a connection and re-reads
 * after every save (`rev`) instead of relying on Dexie change events.
 */
export function TherapistEarningsCard({ month }: { month: FyMonth }) {
  const clinic = useClinic();
  const { canEditPayPlans, isManager } = usePermissions();
  const { myTherapistId } = useWorkspaceScope();
  const [rev, setRev] = useState(0);
  const loss = useLossOfPay(month);
  const reread = () => setRev((n) => n + 1);
  const refresh = () => { reread(); void loss.reload(); };
  // Visits still come from Dexie (so a synced visit re-runs this); the pay rows come from the server.
  const loaded = useLiveQuery(
    () =>
      Promise.all([
        therapistPayService.earnings(clinic.id, month.year, month.month),
        therapistPayService.listRules(clinic.id),
        therapistPayService.monthStatus(clinic.id, month.year, month.month),
        therapistPayService.listPayments(clinic.id, month.year, month.month),
      ]).then(
        async ([rows, rules, status, payments]) => ({
          rows, rules, status, payments,
          // Only a locked month shows the "changed since the lock" note.
          changed: status?.status === 'locked' ? await therapistPayService.diffAgainstSnapshot(clinic.id, month.year, month.month) : [],
          error: null as string | null,
        }),
        (e: unknown) => ({ rows: undefined, rules: undefined, status: null, payments: [], changed: [], error: toFriendlyMessage(e) })
      ),
    [clinic.id, month.year, month.month, rev]
  );
  const rows = loaded?.rows;
  const rules = loaded?.rules;
  const status = loaded?.status ?? null;
  const locked = status?.status === 'locked';
  const started = monthStartDate(month) <= clinicToday(clinic);
  // The month is still running until the clinic's date reaches the 1st of the next one.
  const ended = clinicToday(clinic) >= (month.month === 12 ? `${month.year + 1}-01-01` : `${month.year}-${String(month.month + 1).padStart(2, '0')}-01`);
  const [editingPayment, setEditingPayment] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [markingAllPaid, setMarkingAllPaid] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dismissedStatutory, setDismissedStatutory] = useState<Record<string, boolean>>({});
  const unpaidRows = (rows ?? []).filter(
    (r) => r.duePaise > 0 && !(isManager && myTherapistId && r.therapistId === myTherapistId)
  );
  const unplannedWithVisits = (rows ?? [])
    .filter((r) => !r.hasRule && (r.visits ?? 0) > 0)
    .map((r) => ({ name: r.name, visits: r.visits! }));
  /** What could still come off one therapist's fixed pay, and deducted days that are no longer lost. */
  const lossFor = (r: NonNullable<typeof rows>[number]) => {
    const salaryPaise = (r.lines.find((l) => l.kind === 'salary')?.amountPaise ?? 0) as Paise;
    const taken = loss.taken.filter((a) => a.therapistId === r.therapistId);
    const base = { therapistId: r.therapistId, leave: loss.leave, taken };
    const absentDates = loss.absentDates(r.therapistId);
    const own = lossItems({ ...base, month, salaryPaise, absentDates: absentDates ?? [] });
    // Unpaid leave added to the month before after it was locked is offered in this one.
    const before = loss.lastMonth;
    const beforePay = before ? (ruleInForce(rules ?? [], r.therapistId, monthStartDate(before.month))?.monthlySalaryPaise ?? 0) : 0;
    const late = before ? changedAfter(lossItems({ ...base, month: before.month, salaryPaise: beforePay as Paise, absentDates: [] }), before.lockedAt) : [];
    const inMonth = monthStartDate(month).slice(0, 7);
    const here = (a: { year: number; month: number }) => a.year === month.year && a.month === month.month;
    return {
      salaryPaise,
      own,
      late: before && late.length > 0 ? { month: before.month, items: late } : null,
      changed: status?.lockedAt ? changedAfter(own, status.lockedAt) : [],
      handTypedPaise: taken.filter((a) => here(a) && !a.days?.length).reduce((n, a) => n + a.amountPaise, 0),
      gone: taken
        .map((a) => ({ row: a, here: here(a), days: noLongerLost((a.days ?? []).filter((d) => d.date.startsWith(inMonth)), r.therapistId, loss.leave, absentDates) }))
        .filter((g) => g.days.length > 0),
    };
  };
  const lossByTherapist = new Map(loss.status === 'ready' ? (rows ?? []).map((r) => [r.therapistId, lossFor(r)] as const) : []);
  const lossNotDeducted = (rows ?? []).flatMap((r) => {
    const l = lossByTherapist.get(r.therapistId);
    const count = [...(l?.late?.items ?? []), ...(l?.own ?? [])].filter((i) => i.why === 'unpaid').reduce((n, i) => n + i.count, 0);
    return count > 0 ? [`${r.name}, ${lossCountText(count, 'unpaid')}`] : [];
  });
  const [skippedLoss, setSkippedLoss] = useState<Record<string, boolean>>({});
  const [lossError, setLossError] = useState<{ therapistId: string; message: string } | null>(null);
  const deducting = useInFlight();
  const deductLoss = (therapistId: string, to: FyMonth, items: LossItem[]) =>
    deducting.run(async () => {
      setLossError(null);
      const days = items.flatMap((i) => i.days);
      try {
        await therapistPayService.addAdjustment(clinic.id, therapistId, to.year, to.month, { kind: 'loss_of_pay', amountPaise: lossTotal(items), note: lossNote(days), days });
      } catch (e) {
        setLossError({ therapistId, message: toFriendlyMessage(e) });
      }
      // Read the days again before the button is free, so the same ones are not offered twice.
      await loss.reload();
      reread();
    });
  const allowPt = isGstIndia(clinic) && clinicCountryCode(clinic) === '+91';
  const toPay = (rows ?? []).filter((r) => r.duePaise > 0).length;
  const payrollTotals = rows
    ? {
        netPaise: rows.reduce((s, r) => s + r.totalPaise, 0),
        paidPaise: rows.reduce((s, r) => s + r.paidPaise, 0),
        duePaise: rows.reduce((s, r) => s + Math.max(0, r.duePaise), 0),
      }
    : undefined;
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const monthStart = `${month.year}-${String(month.month).padStart(2, '0')}-01`;

  const [actionError, setActionError] = useState<string | null>(null);
  async function removePayment(id: string) {
    const p = (loaded?.payments ?? []).find((x) => x.id === id);
    if (!p) return;
    const ok = await askConfirm({ title: 'Remove this payment?', message: `${formatAmount(p.amountPaise)} will no longer count as paid.`, confirmLabel: 'Remove', destructive: true });
    if (!ok) return;
    setActionError(null);
    try { await therapistPayService.removePayment(p); refresh(); } catch (e) { setActionError(toFriendlyMessage(e)); }
  }
  const removing = useInFlight();
  const removeAdjustment = (id: string) => removing.run(() => removeAdjustmentNow(id));
  const applyingStatutory = useInFlight();
  const applyStatutory = (therapistId: string, pending: PendingStatutoryAdjustment[]) =>
    applyingStatutory.run(async () => {
      setActionError(null);
      try {
        for (const item of pending) {
          await therapistPayService.addAdjustment(clinic.id, therapistId, month.year, month.month, {
            kind: item.kind,
            amountPaise: item.amountPaise,
            note: item.note,
          });
        }
        refresh();
      } catch (e) {
        setActionError(toFriendlyMessage(e));
      }
    });
  async function removeAdjustmentNow(id: string) {
    setActionError(null);
    try {
      const a = (await therapistPayService.listAdjustments(clinic.id, month.year, month.month)).find((x) => x.id === id);
      if (a) await therapistPayService.removeAdjustment(a);
      refresh();
    } catch (e) {
      setActionError(toFriendlyMessage(e));
    }
  }

  return (
    <SectionCard
      title={`Therapist pay — ${monthName(month.month)} ${month.year}`}
      badge={
        <InfoTip
          align="left"
          text="Calculated from each therapist's pay plan: fixed pay plus commission on net revenue (bill after discounts minus partner share) or a fee per visit."
        />
      }
    >
      {loaded?.error && <ErrorNote message={loaded.error} />}
      <ErrorNote message={actionError} />
      {rows && !rows.some((r) => r.hasRule) && <p className="mt-2 text-sm text-[var(--muted)]">No pay plans yet. Set one up for a therapist below.</p>}
      {rows && rows.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {!locked && <span className="text-xs text-[var(--muted)]">Payslips are ready once the month is locked</span>}
          {locked && unpaidRows.length >= 2 && (
            <button type="button" className={pillPrimary} onClick={() => setMarkingAllPaid(true)}>
              Mark all paid
            </button>
          )}
        </div>
      )}
      {canEditPayPlans && <PayslipRequestsCard />}
      {rows && (
        <MonthBanner
          clinicId={clinic.id}
          month={month}
          status={status}
          toPay={toPay}
          started={started}
          ended={ended}
          changed={loaded?.changed ?? []}
          totals={payrollTotals}
          unplannedWithVisits={unplannedWithVisits}
          lossNotDeducted={lossNotDeducted}
          lossUnread={loss.status === 'error' || loss.status === 'loading'}
          onChanged={refresh}
        />
      )}
      <ul className="mt-2 divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
        {(rows ?? []).map((r) => {
          const isOpen = open === r.therapistId;
          const isOwnManagerRow = isManager && Boolean(myTherapistId) && r.therapistId === myTherapistId;
          const activeRule = ruleInForce(rules ?? [], r.therapistId, monthStart);
          const grossEarningsPaise = (r.totalPaise + r.deductionsPaise) as Paise;
          const dismissKey = `${month.year}-${month.month}-${r.therapistId}`;
          const l = isOwnManagerRow ? undefined : lossByTherapist.get(r.therapistId);
          const lossOpen = !locked && l !== undefined && (l.own.length > 0 || l.late !== null);
          const lossSkipped = Boolean(skippedLoss[dismissKey]);
          const leaveToCheck = l !== undefined && (locked ? l.changed.length > 0 : !lossSkipped && (l.late !== null || l.own.some((i) => i.why === 'unpaid')));
          // Tax is suggested on what is actually earned: the month's loss of pay comes off first.
          const lossOfPayPaise = r.adjustments.filter((a) => a.kind === 'loss_of_pay').reduce((n, a) => n + a.amountPaise, 0);
          const pendingStatutory =
            !locked && !isOwnManagerRow && !dismissedStatutory[dismissKey]
              ? pendingStatutoryAdjustments({
                  rule: activeRule,
                  grossEarningsPaise: (grossEarningsPaise - lossOfPayPaise) as Paise,
                  existingAdjustments: r.adjustments,
                  allowPt,
                })
              : [];
          const therapistRecord = therapists?.find((t) => t.id === r.therapistId);
          const waPayslipUrl = locked
            ? buildPayslipWhatsAppUrl({
                clinicName: clinic.name ?? 'Clinic',
                monthLabel: `${monthName(month.month)} ${month.year}`,
                therapistName: r.name,
                phone: therapistRecord?.phone,
                defaultCountryCode: clinicCountryCode(clinic),
                visitCount: r.visits,
                earningsPaise: grossEarningsPaise,
                deductionsPaise: r.deductionsPaise,
                netPayPaise: r.totalPaise,
              })
            : null;
          const chip = !r.hasRule ? 'No plan' : r.duePaise <= 0 && r.paidPaise > 0 ? 'Paid' : r.paidPaise > 0 ? 'Part paid' : !ended && !locked ? 'Running' : r.totalPaise > 0 ? 'To pay' : '—';
          return (
            <li key={r.therapistId} data-testid={`earnings-${r.therapistId}`}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-label={`${r.name} ${isOpen ? 'collapse' : 'expand'}`}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left"
                onClick={() => setOpen(isOpen ? null : r.therapistId)}
              >
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--ink)]">{r.name}</span>
                  {r.visits !== null && (
                    <span className="block text-xs text-[var(--muted)]">
                      {Math.round(r.visits * 100) / 100} visit{r.visits === 1 ? '' : 's'}
                      {r.netRevenuePaise ? ` · ${formatAmount(r.netRevenuePaise as Paise)} net revenue` : ''}
                    </span>
                  )}
                  {r.hasRule && r.planText && <span className="block text-xs text-[var(--muted)]" data-testid={`plan-text-${r.therapistId}`}>{r.planText}</span>}
                  {leaveToCheck && <span className="block text-xs font-medium text-[var(--amber-strong)]">Unpaid leave to check</span>}
                </span>
                <span className="flex items-center gap-2.5">
                  {r.paidPaise > 0 && r.duePaise > 0 && (
                    <span className="hidden text-xs text-[var(--muted)] sm:inline">
                      Paid {formatAmount(r.paidPaise)} · Due{' '}
                      <strong className="font-num text-[var(--rust)]">{formatAmount(r.duePaise)}</strong>
                    </span>
                  )}
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${
                      chip === 'Paid'
                        ? 'bg-[var(--teal-soft,var(--teal-light))] text-[var(--teal-strong)] font-medium'
                        : chip === 'No plan' || chip === '—' || chip === 'Running'
                          ? 'bg-[var(--paper)] text-[var(--muted)]'
                          : 'bg-[var(--amber-light)] text-[var(--amber-strong)] font-medium'
                    }`}
                  >
                    {chip}
                  </span>
                  <span className="font-num text-sm font-semibold text-[var(--ink)]">{signed(r.totalPaise)}</span>
                </span>
              </button>
              {!r.hasRule && !isOpen && canEditPayPlans && !isOwnManagerRow && (
                <div className="px-3 pb-2">
                  <button type="button" className={pillSmAccent} onClick={() => setEditing(r.therapistId)}>Set pay plan</button>
                </div>
              )}
              {isOpen && (
                <div className="px-3 pb-3">
                  {!r.hasRule && <p className="text-xs text-[var(--muted)]">No pay plan for this month.</p>}
                  <ul className="space-y-0.5 text-sm text-[var(--muted)]">
                    {r.lines.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>{earningsLineText(l)}</span>
                        <span className="font-num shrink-0 text-[var(--ink)]">{signed(l.amountPaise)}</span>
                      </li>
                    ))}
                  </ul>
                  {r.adjustments.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-sm text-[var(--muted)]">
                      {r.adjustments.map((a, i) => (
                        <li key={a.id ?? i} className="flex justify-between gap-3">
                          <span>
                            {adjustmentLabel(a.kind, isGstIndia(clinic))}{a.note ? ` — ${a.note}` : ''}
                            {!locked && a.id && !isOwnManagerRow && (
                              <button type="button" className={`ml-2 ${pillSmDanger}`} onClick={() => void removeAdjustment(a.id!)} disabled={removing.busy}>Remove</button>
                            )}
                          </span>
                          <span className="font-num shrink-0 text-[var(--ink)]">{isEarningKind(a.kind) ? '' : '−'}{formatAmount(a.amountPaise)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(loaded?.payments ?? []).filter((p) => p.therapistId === r.therapistId).length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs text-[var(--muted)]" aria-label={`Payments to ${r.name}`}>
                      {(loaded?.payments ?? []).filter((p) => p.therapistId === r.therapistId).map((p) => (
                        <li key={p.id}>
                          {editingPayment === p.id ? (
                            <PayPaymentForm clinicId={clinic.id} therapistId={r.therapistId} month={month} duePaise={0} existing={p} onDone={() => setEditingPayment(null)} onSaved={refresh} />
                          ) : (
                            <span className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Paid {p.paidDate ? formatDateDMY(p.paidDate) : 'on an unrecorded date'}
                                {p.method ? ` · ${PAY_METHOD_LABELS[p.method]}` : ''}{p.reference ? ` · ${p.reference}` : ''}
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="font-num text-[var(--ink)]">{formatAmount(p.amountPaise)}</span>
                                {!isOwnManagerRow && (
                                  <>
                                    <button type="button" className={pillSmNeutral} onClick={() => setEditingPayment(p.id)}>Edit</button>
                                    <button type="button" className={pillSmDanger} onClick={() => void removePayment(p.id)}>Remove</button>
                                  </>
                                )}
                              </span>
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {l?.gone.map((g) => (
                    <p key={g.row.id} className="mt-1 text-xs text-[var(--amber-strong)]">
                      {!g.here
                        ? `${lossDates(g.days)} ${daysWere(g.days)} deducted in ${monthName(g.row.month)} but ${daysAre(g.days)} no longer unpaid leave or an absence.`
                        : locked
                          ? `${lossDates(g.days)} ${daysWere(g.days)} deducted but ${daysAre(g.days)} no longer unpaid leave or an absence. To pay it back, add a bonus next month.`
                          : `${lossDates(g.days)} ${daysAre(g.days)} no longer unpaid leave or an absence. Remove this and deduct again.`}
                    </p>
                  ))}
                  {loss.status === 'error' && !isOwnManagerRow && r.lines.some((x) => x.kind === 'salary') && (
                    <p className="mt-2 text-xs text-[var(--muted)]">Unpaid leave couldn’t be read.</p>
                  )}
                  {l && !locked && !lossOpen && !loss.absencesRead && l.salaryPaise > 0 && (
                    <p className="mt-2 text-xs text-[var(--muted)]">Absences couldn’t be read.</p>
                  )}
                  {l && lossOpen && !lossSkipped && (
                    <LossOfPayBox
                      month={month}
                      salaryPaise={l.salaryPaise}
                      items={l.own}
                      late={l.late}
                      handTypedPaise={l.handTypedPaise}
                      absencesRead={loss.absencesRead}
                      busy={deducting.busy}
                      onDeduct={(items) => void deductLoss(r.therapistId, month, items)}
                      onSkip={() => setSkippedLoss((prev) => ({ ...prev, [dismissKey]: true }))}
                    />
                  )}
                  {l && locked && l.changed.length > 0 && (
                    <ChangedAfterLock clinicId={clinic.id} month={month} items={l.changed} busy={deducting.busy} onAdd={(to, items) => void deductLoss(r.therapistId, to, items)} />
                  )}
                  {lossError?.therapistId === r.therapistId && <ErrorNote message={lossError.message} />}
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    Net pay {signed(r.totalPaise)} · Paid {formatAmount(r.paidPaise)} · {r.duePaise >= 0 ? 'Still to pay' : 'Overpaid by'} {formatAmount(Math.abs(r.duePaise) as Paise)}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {!isOwnManagerRow && (
                      <button type="button" className={pillSmAccent} onClick={() => setPaying(paying === r.therapistId ? null : r.therapistId)}>
                        + Record a payment
                      </button>
                    )}
                    {!locked && !isOwnManagerRow && (
                      <button type="button" className={pillSmNeutral} onClick={() => setAdding(adding === r.therapistId ? null : r.therapistId)}>
                        + Bonus or deduction
                      </button>
                    )}
                    {lossOpen && lossSkipped && (
                      <button type="button" className={pillSmNeutral} onClick={() => setSkippedLoss((prev) => ({ ...prev, [dismissKey]: false }))}>
                        Show loss of pay
                      </button>
                    )}
                    {pendingStatutory.length > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          className={pillSmAccent}
                          disabled={applyingStatutory.busy}
                          onClick={() => void applyStatutory(r.therapistId, pendingStatutory)}
                        >
                          {allowPt ? '+ Apply plan PT & TDS' : '+ Apply plan tax'}
                        </button>
                        <button
                          type="button"
                          className={pillSmNeutral}
                          aria-label={`Dismiss statutory suggestion for ${r.name}`}
                          onClick={() => setDismissedStatutory((prev) => ({ ...prev, [dismissKey]: true }))}
                        >
                          Skip
                        </button>
                      </span>
                    )}
                    {locked && (
                      <Link to="/insights/payslip-print" search={{ year: month.year, month: month.month, therapistId: r.therapistId }} className={pillSmAccent}>
                        Payslip
                      </Link>
                    )}
                    {waPayslipUrl && (
                      <a
                        href={waPayslipUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={pillSmNeutral}
                      >
                        WhatsApp
                      </a>
                    )}
                    {canEditPayPlans && (
                      <button type="button" className={pillSmNeutral} onClick={() => setEditing(r.therapistId)}>
                        Pay plan
                      </button>
                    )}
                  </div>
                  {adding === r.therapistId && <AdjustmentForm clinicId={clinic.id} therapistId={r.therapistId} month={month} onDone={() => setAdding(null)} onSaved={refresh} />}
                  {paying === r.therapistId && <PayPaymentForm clinicId={clinic.id} therapistId={r.therapistId} month={month} duePaise={r.duePaise} onDone={() => setPaying(null)} onSaved={refresh} />}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {canEditPayPlans && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <select className={`${inputCls} max-w-56`} aria-label="Set up a pay plan for" value="" onChange={(e) => e.target.value && setEditing(e.target.value)}>
              <option value="">+ Set up a pay plan for…</option>
              {(therapists ?? []).filter((t) => t.active).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          {editing !== null && rules !== undefined && (
            <PayPlanSheet
              key={editing}
              clinicId={clinic.id}
              therapistId={editing}
              name={therapists?.find((t) => t.id === editing)?.name ?? 'Therapist'}
              rules={(rules ?? []).filter((r) => r.therapistId === editing)}
              current={ruleInForce(rules ?? [], editing, monthStart)}
              defaultFrom={monthStart}
              onDone={() => setEditing(null)}
              onSaved={refresh}
            />
          )}
        </div>
      )}
      {markingAllPaid && locked && unpaidRows.length > 0 && (
        <MarkAllPaidDialog
          clinicId={clinic.id}
          month={month}
          unpaid={unpaidRows.map((r) => ({ therapistId: r.therapistId, name: r.name, duePaise: r.duePaise }))}
          onClose={() => setMarkingAllPaid(false)}
          onSaved={refresh}
        />
      )}
    </SectionCard>
  );
}
