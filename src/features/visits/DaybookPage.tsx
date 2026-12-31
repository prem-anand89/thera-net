import { useMemo, useState, useEffect, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { paymentsForDepartment, advancesForDepartment } from '@/domain/departmentMoney';
import { departmentOf, DEPARTMENT_LABELS, type Department } from '@/domain/departments';
import { totalsByPlace, type DaybookMethod } from '@/domain/dayClose';
import { CloseDayCard } from './CloseDayCard';
import { repos } from '@/services';
import { localDateTime } from '@/domain/schedule';
import { useToday } from '@/lib/useToday';
import { formatAmount } from '@/domain/money';
import { formatDateDMY, currentWeekRange } from '@/domain/fiscalYear';
import { th, td, tdNum, thNum, SectionCard, Pill, chipSelectChevron, filterChip, linkChip } from '@/components/ui';
import { paymentMethodLabel } from '@/domain/paymentMethods';
import { DatePresetBar, DAYBOOK_DATE_PRESETS, type DatePreset } from '@/components/DatePresetBar';
import { methodMatchesFilter } from './daybookFilters';
import { usePermissions } from '@/app/usePermissions';
import { PaymentsSheet, type PaymentsOf } from '@/components/PaymentsSheet';
import { ToolbarFilterToggle, ToolbarSearchInput } from '@/components/ToolbarControls';

// Local Y/M/D components
const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function DaybookPage() {
  const clinic = useClinic();
  const { department, departments } = useDepartment();
  // Every place this person can open, together, or only the one picked in the top bar.
  const [allPlaces, setAllPlaces] = useState(false);
  const together = allPlaces && departments.length > 1;
  const places = useMemo<Department[]>(() => (together ? departments : [department]), [together, departments, department]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const therapistNameById = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t.name])),
    [therapists]
  );
  // Changes at midnight on a page left open, and every range below follows it.
  const todayIso = useToday();
  const [from, setFrom] = useState(todayIso);
  const [to, setTo] = useState(todayIso);
  const [preset, setPreset] = useState<DatePreset>('today');
  const [query, setQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | 'cash' | 'upi' | 'card' | 'other' | 'partner'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Bill Payment' | 'Advance Deposit' | 'Refund'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { canChangePayments, canCloseDay } = usePermissions();
  const [opened, setOpened] = useState<{ of: PaymentsOf; patientName: string } | null>(null);
  const changeButton = (t: { visitId?: string; patientId?: string; patientName: string }) =>
    canChangePayments && (
      <button
        type="button"
        className={linkChip}
        aria-label={`Change this payment of ${t.patientName}`}
        onClick={() => setOpened({ of: t.visitId ? { visitId: t.visitId } : { patientId: t.patientId! }, patientName: t.patientName })}
      >
        Change
      </button>
    );
  // Short, readable method text for the table (UPI/CASH stay capitalised as before; the partner reads in full).
  const methodText = (m: string) => (m === 'partner' ? paymentMethodLabel('partner', clinic) : m.toUpperCase());

  const yesterdayIso = useMemo(() => {
    const d = localDateTime(todayIso, '00:00');
    d.setDate(d.getDate() - 1);
    return toIsoDate(d);
  }, [todayIso]);

  const weekRange = useMemo(() => currentWeekRange(localDateTime(todayIso, '00:00')), [todayIso]);

  const monthRange = useMemo(() => {
    const now = localDateTime(todayIso, '00:00');
    const mFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return { from: mFrom, to: toIsoDate(now) };
  }, [todayIso]);

  const lastMonthRange = useMemo(() => {
    const now = localDateTime(todayIso, '00:00');
    const lmFrom = toIsoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const lmTo = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 0));
    return { from: lmFrom, to: lmTo };
  }, [todayIso]);

  useEffect(() => {
    if (preset === 'today') {
      setFrom(todayIso);
      setTo(todayIso);
    } else if (preset === 'yesterday') {
      setFrom(yesterdayIso);
      setTo(yesterdayIso);
    } else if (preset === 'week') {
      setFrom(weekRange.from);
      setTo(weekRange.to);
    } else if (preset === 'month') {
      setFrom(monthRange.from);
      setTo(monthRange.to);
    } else if (preset === 'lastMonth') {
      setFrom(lastMonthRange.from);
      setTo(lastMonthRange.to);
    }
  }, [preset, todayIso, yesterdayIso, weekRange, monthRange, lastMonthRange]);

  const data = useLiveQuery(async () => {
    const payments = await db.payments.where('clinicId').equals(clinic.id)
      .filter(p => !!p.receivedDate && p.receivedDate.slice(0, 10) >= from && p.receivedDate.slice(0, 10) <= to)
      .toArray();

    const advances = await db.patient_advances.where('clinicId').equals(clinic.id)
      .filter(a => !a.deleted && !!a.receivedDate && a.receivedDate.slice(0, 10) >= from && a.receivedDate.slice(0, 10) <= to)
      .toArray();

    const visitIds = [...new Set(payments.map(p => p.visitId).filter(Boolean))];
    const visits = visitIds.length > 0
      ? await db.visits.where('id').anyOf(visitIds).toArray()
      : [];

    const patientIds = [...new Set([
      ...advances.map(a => a.patientId),
      ...visits.map(v => v.patientId)
    ].filter(Boolean))];

    const patients = patientIds.length > 0
      ? await db.patients.where('id').anyOf(patientIds).toArray()
      : [];

    return { payments, advances, visits, patients };
  }, [clinic.id, from, to], { payments: [], advances: [], visits: [], patients: [] });

  const visitById = useMemo(() => new Map((data.visits ?? []).map((v) => [v.id, v])), [data.visits]);
  const deptPayments = useMemo(
    () => places.flatMap((d) => paymentsForDepartment(d, data.payments ?? [], visitById)),
    [places, data.payments, visitById]
  );
  const deptAdvances = useMemo(
    () => places.flatMap((d) => advancesForDepartment(d, data.advances ?? [])),
    [places, data.advances]
  );

  const therapistHandovers = useMemo(() => {
    if (!places.includes('home')) return [];
    const map = new Map<string, { therapistId: string; therapistName: string; cash: number; upi: number; card: number; other: number; total: number; count: number }>();
    for (const p of paymentsForDepartment('home', deptPayments, visitById)) {
      if (p.advanceId || p.method === 'partner') continue;
      const visit = visitById.get(p.visitId);
      const tId = visit?.therapistId ?? 'unassigned';
      const tName = visit?.therapistId ? (therapistNameById.get(visit.therapistId) ?? 'Therapist') : 'Unassigned';
      const cur = map.get(tId) ?? { therapistId: tId, therapistName: tName, cash: 0, upi: 0, card: 0, other: 0, total: 0, count: 0 };
      const amt = p.amountPaise;
      if (p.method === 'cash') cur.cash += amt;
      else if (p.method === 'upi') cur.upi += amt;
      else if (p.method === 'card') cur.card += amt;
      else cur.other += amt;
      cur.total += amt;
      if (!p.refundOf) cur.count += 1;
      map.set(tId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [places, deptPayments, visitById, therapistNameById]);

  const totalHandover = useMemo(
    () => therapistHandovers.reduce((sum, h) => sum + h.total, 0),
    [therapistHandovers]
  );

  const transactions = useMemo(() => {
    const transactions: { id: string; place: Department; date: string; patientName: string; type: string; method: string; amount: number; notes: string; visitId?: string; patientId?: string }[] = [];

    const patientNameById = new Map((data.patients ?? []).map((p) => [p.id, p.name]));

    // 1. Regular Payments
    for (const p of deptPayments) {
      if (p.advanceId) continue;
      const amt = p.amountPaise;
      const visit = visitById.get(p.visitId);
      const pId = visit?.patientId;
      const pName = pId ? (patientNameById.get(pId) ?? 'Unknown') : 'Unknown';

      let note = p.notes ?? '';

      // The discount belongs to the bill, so it is told once, on the money that came in.
      if (p.refundOf) {
        note = note ? `Given back. ${note}` : 'Given back';
      } else if (visit && visit.adjustmentPaise < 0) {
        const adjReason = visit.adjustmentReason || 'no reason';
        const discountStr = `Included ${formatAmount(Math.abs(visit.adjustmentPaise))} discount (${adjReason})`;
        note = note ? `${discountStr}. ${note}` : discountStr;
      } else if (visit && visit.adjustmentPaise > 0) {
        const adjReason = visit.adjustmentReason || 'no reason';
        const topUpStr = `Included ${formatAmount(visit.adjustmentPaise)} top-up (${adjReason})`;
        note = note ? `${topUpStr}. ${note}` : topUpStr;
      }

      transactions.push({
        id: p.id,
        place: departmentOf(visit),
        date: p.receivedDate,
        patientName: pName,
        type: p.refundOf ? 'Refund' : 'Bill Payment',
        method: p.method,
        amount: amt,
        notes: note,
        visitId: p.visitId,
      });
    }

    // 2. New Advances collected
    for (const a of deptAdvances) {
      const amt = a.amountPaise;
      const pName = patientNameById.get(a.patientId) ?? 'Unknown';
      transactions.push({
        id: a.id,
        place: a.department === 'home' || a.department === 'ward' ? a.department : 'clinic',
        date: a.receivedDate,
        patientName: pName,
        type: a.refundOf ? 'Refund' : 'Advance Deposit',
        method: a.method,
        amount: amt,
        notes: a.refundOf ? `Advance given back${a.notes ? `. ${a.notes}` : ''}` : a.notes ?? '',
        patientId: a.patientId,
      });
    }

    transactions.sort((a, b) => b.date.localeCompare(a.date));
    return transactions;
  }, [deptPayments, deptAdvances, data.patients, visitById]);

  // One column a place, and a total when there is more than one. Totals are money that reached the clinic; what the
  // partner collected is on its own line.
  const columns = useMemo(() => totalsByPlace(transactions, places), [transactions, places]);
  const sumOf = (m: DaybookMethod) => columns.reduce((sum, c) => sum + c.totals[m], 0);
  const other = sumOf('other');
  const partner = sumOf('partner');
  const total = columns.reduce((sum, c) => sum + c.collected, 0);

  const activeFilterCount = [methodFilter !== 'all', typeFilter !== 'all'].filter(Boolean).length;
  const filteredTransactions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => {
      if (!methodMatchesFilter(t.method, methodFilter)) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (q) {
        const match =
          t.patientName.toLowerCase().includes(q) ||
          t.notes.toLowerCase().includes(q) ||
          t.type.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [transactions, query, methodFilter, typeFilter]);

  // Closing is for one day that has come.
  const oneDay = from === to && from !== '' && from <= todayIso;
  const methodRow = (label: ReactNode, method: DaybookMethod, quiet = false) => (
    <tr className="border-b border-[var(--border)] group hover:bg-[var(--paper)]">
      <td className={quiet ? `${td} text-[var(--muted)]` : td}>{label}</td>
      {together &&
        columns.map((c) => (
          <td key={c.place} className={quiet ? `${tdNum} text-[var(--muted)]` : tdNum}>
            {formatAmount(c.totals[method])}
          </td>
        ))}
      <td className={quiet ? `${tdNum} text-[var(--muted)]` : tdNum}>{formatAmount(sumOf(method))}</td>
    </tr>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <DatePresetBar presets={DAYBOOK_DATE_PRESETS} value={preset} onChange={setPreset} />
        {(query || activeFilterCount > 0) && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={() => {
              setQuery('');
              setMethodFilter('all');
              setTypeFilter('all');
            }}
          >
            Reset filters
          </button>
        )}
        {preset === 'custom' && (
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <input
              type="date"
              aria-label="From date"
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <span className="font-medium text-[var(--muted)]">–</span>
            <input
              type="date"
              aria-label="To date"
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        )}
        {departments.length > 1 && (
          <div role="group" aria-label="Places" className="flex items-center gap-1.5">
            <button type="button" aria-pressed={!together} className={filterChip(!together)} onClick={() => setAllPlaces(false)}>
              {DEPARTMENT_LABELS[department]} only
            </button>
            <button type="button" aria-pressed={together} className={filterChip(together)} onClick={() => setAllPlaces(true)}>
              All places
            </button>
          </div>
        )}
        <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          <ToolbarSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search patient or note"
            ariaLabel="Search transactions"
            className="min-w-0 flex-1 sm:w-56 sm:flex-none"
          />
          <ToolbarFilterToggle
            open={filtersOpen}
            activeCount={activeFilterCount}
            onToggle={() => setFiltersOpen((o) => !o)}
          />
        </div>
      </div>

      {filtersOpen && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)] shadow-sm">
          <select
            aria-label="Payment method"
            className="h-9 min-h-9 appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] bg-[length:12px] bg-[right_10px_center] bg-no-repeat py-1.5 pl-3 pr-8 text-xs font-medium text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
            style={chipSelectChevron}
            value={methodFilter}
            onChange={(e) =>
              setMethodFilter(
                e.target.value as 'all' | 'cash' | 'upi' | 'card' | 'other' | 'partner'
              )
            }
          >
            <option value="all">All payment modes</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="other">Other (Bank/Cheque)</option>
            <option value="partner">{paymentMethodLabel('partner', clinic)}</option>
          </select>
          <select
            aria-label="Transaction type"
            className="h-9 min-h-9 appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] bg-[length:12px] bg-[right_10px_center] bg-no-repeat py-1.5 pl-3 pr-8 text-xs font-medium text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
            style={chipSelectChevron}
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'all' | 'Bill Payment' | 'Advance Deposit' | 'Refund')
            }
          >
            <option value="all">All types</option>
            <option value="Bill Payment">Bill Payment</option>
            <option value="Advance Deposit">Advance Deposit</option>
            <option value="Refund">Refund</option>
          </select>
        </div>
      )}

      <div className={`grid items-start gap-4 ${canCloseDay && oneDay ? 'tab:grid-cols-[minmax(0,1fr)_20rem]' : together ? '' : 'max-w-xl'}`}>
        <SectionCard title={`Collections for ${from === to ? formatDateDMY(from) : `${formatDateDMY(from)} – ${formatDateDMY(to)}`}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Payment Method</th>
                  {together && columns.map((c) => <th key={c.place} className={thNum}>{DEPARTMENT_LABELS[c.place]}</th>)}
                  <th className={thNum}>{together ? 'Total' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody>
                {methodRow('Cash', 'cash')}
                {methodRow('UPI', 'upi')}
                {methodRow('Card', 'card')}
                {(other !== 0 || columns.some((c) => c.totals.other !== 0)) && methodRow('Other (Bank/Cheque)', 'other')}
                {(partner !== 0 || columns.some((c) => c.totals.partner !== 0)) &&
                  methodRow(
                    <>
                      {!together && department === 'ward' ? 'Hospital partner clearance' : paymentMethodLabel('partner', clinic)}
                      <span className="block text-xs">Not in your drawer — settled with them later</span>
                    </>,
                    'partner',
                    true
                  )}
              </tbody>
              <tfoot>
                <tr>
                  <td className="py-3 px-3 text-right font-semibold text-[var(--ink)]">Total Collected</td>
                  {together && columns.map((c) => <td key={c.place} className={`${tdNum} font-semibold`}>{formatAmount(c.collected)}</td>)}
                  <td className="py-3 px-3 text-right text-base font-bold text-[var(--ink)]">{formatAmount(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </SectionCard>
        {canCloseDay && oneDay && <CloseDayCard day={from} place={together ? 'all' : department} showPlace={departments.length > 1} expectedPaise={sumOf('cash')} />}
      </div>

      {places.includes('home') && (
        <div className="max-w-xl">
          <SectionCard title="To hand over">
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-1/2" />
                  <col className="w-1/4" />
                  <col className="w-1/4" />
                </colgroup>
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className={th}>Therapist</th>
                    <th className={th}>Method</th>
                    <th className={thNum}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {therapistHandovers.map((h) => (
                    <tr key={h.therapistId} className="border-b border-[var(--border)] group hover:bg-[var(--paper)]">
                      <td className={td}>
                        <div className="font-medium text-[var(--ink)]">{h.therapistName}</div>
                        <span className="text-xs text-[var(--muted)]">{h.count} collection{h.count === 1 ? '' : 's'}</span>
                      </td>
                      <td className={td}>
                        <span className="text-xs text-[var(--muted)]">
                          Cash {formatAmount(h.cash)}
                          {h.upi !== 0 && ` · UPI ${formatAmount(h.upi)}`}
                          {h.card !== 0 && ` · Card ${formatAmount(h.card)}`}
                          {h.other !== 0 && ` · Other ${formatAmount(h.other)}`}
                        </span>
                      </td>
                      <td className={tdNum}>{formatAmount(h.total)}</td>
                    </tr>
                  ))}
                  {therapistHandovers.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-sm text-[var(--muted)]">
                        No field collections to hand over in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
                {therapistHandovers.length > 0 && (
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="py-3 px-3 text-right font-semibold text-[var(--ink)]">Total to hand over</td>
                      <td className="py-3 px-3 text-right text-base font-bold text-[var(--ink)]">{formatAmount(totalHandover)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      <SectionCard title="Transaction Log">
        <div className="overflow-x-auto">
          <table className="hidden tab:table w-full min-w-[700px] table-fixed text-sm">
            <colgroup>
              <col className="w-28" />
              <col className="w-48" />
              <col className="w-36" />
              {together && <col className="w-20" />}
              <col className="w-24" />
              <col className="w-32" />
              <col />
              {canChangePayments && <col className="w-24" />}
            </colgroup>
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={th}>Date</th>
                <th className={th}>Patient</th>
                <th className={th}>Type</th>
                {together && <th className={th}>Place</th>}
                <th className={th}>Mode</th>
                <th className={thNum}>Amount</th>
                <th className={th}>Notes</th>
                {canChangePayments && <th className={th}><span className="sr-only">Change</span></th>}
              </tr>
            </thead>
            <tbody>
              {filteredTransactions.map((t) => (
                <tr key={t.id} className="border-b border-[var(--border)] group hover:bg-[var(--paper)]">
                  <td className={td}>{formatDateDMY(t.date)}</td>
                  <td className={`${td} font-medium truncate`} title={t.patientName}>{t.patientName}</td>
                  <td className={td}>
                    <Pill tone={t.type === 'Advance Deposit' ? 'amber' : t.type === 'Refund' ? 'rust' : t.type === 'Price Top-up' ? 'teal' : 'green'}>
                      {t.type}
                    </Pill>
                  </td>
                  {together && <td className={td}>{DEPARTMENT_LABELS[t.place]}</td>}
                  <td className={td}>{t.method === '—' ? '—' : methodText(t.method)}</td>
                  <td className={tdNum}>{formatAmount(t.amount)}</td>
                  <td className={`${td} text-[var(--muted)] whitespace-normal break-words leading-snug`} title={t.notes}>{t.notes || '—'}</td>
                  {canChangePayments && <td className={td}>{changeButton(t)}</td>}
                </tr>
              ))}
              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan={(canChangePayments ? 7 : 6) + (together ? 1 : 0)} className="py-8 text-center text-[var(--muted)]">
                    {transactions.length === 0 ? 'No transactions in this period.' : 'No transactions match filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <div className="tab:hidden flex flex-col space-y-3">
            {filteredTransactions.length === 0 && (
              <div className="py-8 text-center text-[var(--muted)] text-sm">
                {transactions.length === 0 ? 'No transactions in this period.' : 'No transactions match filters.'}
              </div>
            )}
            {filteredTransactions.map((t) => (
              <div key={t.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-display font-medium text-[var(--ink)]">{t.patientName}</div>
                  <div className="font-num font-bold text-[var(--ink)]">{formatAmount(t.amount)}</div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                  <Pill tone="slate">{formatDateDMY(t.date)}</Pill>
                  {together && <Pill tone="slate">{DEPARTMENT_LABELS[t.place]}</Pill>}
                  <Pill tone="slate">{t.method === '—' ? '—' : methodText(t.method)}</Pill>
                  <Pill tone={t.type === 'Advance Deposit' ? 'amber' : t.type === 'Refund' ? 'rust' : t.type === 'Price Top-up' ? 'teal' : 'green'}>
                    {t.type}
                  </Pill>
                </div>
                {t.notes && (
                  <div className="mt-2 text-xs text-[var(--muted)] italic bg-[var(--paper)] p-2 rounded border border-[var(--border)]">
                    {t.notes}
                  </div>
                )}
                {canChangePayments && <div className="mt-2 flex justify-end">{changeButton(t)}</div>}
              </div>
            ))}
          </div>
        </div>
      </SectionCard>
      {opened && <PaymentsSheet of={opened.of} patientName={opened.patientName} onClose={() => setOpened(null)} />}
    </div>
  );
}
