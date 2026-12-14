import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { payoutsYearService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { clinicShareLabels } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, inputCls, pillSmAccent, SectionCard } from '@/components/ui';
import { clinicToday } from '@/domain/clinicRegion';
import { LockMark } from './LockMark';
import { downloadPayRegister } from './payRegisterDownload';
import type { PartnerYearMonth, TherapistYearPerson } from '@/services/payoutsYearService';

const money = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));
const same = (a: FyMonth, b: FyMonth) => a.year === b.year && a.month === b.month;
const short = (m: FyMonth) => `${monthName(m.month).slice(0, 3)} ${m.year}`;

export type PayoutsSection = 'overview' | 'partner' | 'therapists';

function Status({ open, running, owe = 'to pay' }: { open: number; running: boolean; owe?: string }) {
  if (running) return <span className="text-[var(--muted)]">Month open</span>;
  if (open > 0) return <span className="font-semibold text-[var(--rust)]">{money(open)} {owe}</span>;
  if (open < 0) return <span className="text-[var(--muted)]">{money(-open)} over</span>;
  return <span className="font-semibold text-[var(--moss)]">✓ Settled</span>;
}

/**
 * Payouts overview (plan 2026-12-11): the whole year in one table — partner settlement and therapist pay per month —
 * plus the amounts still to pay. `months` are the elapsed months of the chosen financial year, oldest first.
 */
export function PayoutsOverview({
  months,
  showPartner,
  selectedMonth,
  onOpen,
}: {
  months: FyMonth[];
  showPartner: boolean;
  selectedMonth?: FyMonth;
  onOpen: (m: FyMonth, section: Exclude<PayoutsSection, 'overview'>) => void;
}) {
  const clinic = useClinic();
  const [csvKey, setCsvKey] = useState('');
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const labels = clinicShareLabels(clinic);
  const key = months.map((m) => `${m.year}-${m.month}`).join();
  const data = useLiveQuery(async () => {
    const out: { partner: PartnerYearMonth[] | null; people: TherapistYearPerson[] | null; locked: boolean[]; error: string | null } = { partner: null, people: null, locked: [], error: null };
    try {
      if (showPartner) out.partner = await payoutsYearService.partnerYear(clinic.id, months, Boolean(clinic.partnerCollects));
      out.people = await payoutsYearService.therapistYear(clinic.id, months);
      out.locked = await payoutsYearService.lockedMonths(clinic.id, months);
    } catch (e) {
      out.error = toFriendlyMessage(e);
    }
    return out;
  }, [clinic.id, key, showPartner]);

  const today = clinicToday(clinic);
  const current: FyMonth = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  async function downloadCsv(m: FyMonth) {
    setCsvBusy(true);
    setCsvError(null);
    try {
      await downloadPayRegister(clinic, m.year, m.month);
    } catch (e) {
      setCsvError(toFriendlyMessage(e));
    } finally {
      setCsvBusy(false);
    }
  }
  if (!data) return <p className="text-sm text-[var(--muted)]">Working out the year…</p>;

  const partner = data.partner;
  const people = data.people;
  const therapistMonth = (i: number) => {
    let earned = 0;
    let paid = 0;
    for (const p of people ?? []) {
      earned += p.cells[i]?.earnedPaise ?? 0;
      paid += p.cells[i]?.paidPaise ?? 0;
    }
    return { earned, paid, open: earned - paid };
  };

  const todo: { key: string; who: string; what: string; amount: number; month: FyMonth; section: 'partner' | 'therapists' }[] = [];
  months.forEach((m, i) => {
    if (same(m, current)) return;
    const pm = partner?.[i];
    if (pm && pm.openPaise > 0) {
      todo.push({ key: `p${i}`, who: labels.partner, what: `${monthName(m.month)} ${pm.clinicPays ? 'balance' : 'to receive'}`, amount: pm.openPaise, month: m, section: 'partner' });
    }
    for (const person of people ?? []) {
      const c = person.cells[i];
      if (c && c.openPaise > 0) todo.push({ key: `t${i}${person.therapistId}`, who: person.name, what: `${monthName(m.month)} pay`, amount: c.openPaise, month: m, section: 'therapists' });
    }
  });

  // Default to the latest month that is already locked (what an accountant wants), else the newest month.
  const lastLockedIndex = data.locked.lastIndexOf(true);
  const csvDefault: FyMonth | undefined = months[lastLockedIndex >= 0 ? lastLockedIndex : months.length - 1];
  const csvMonth = (): FyMonth | undefined => months.find((m) => `${m.year}-${m.month}` === csvKey) ?? csvDefault;

  // Earlier months with nothing in them (no pay, no partner share, not locked) are left out of the lists; the current
  // and the selected month always stay. If every month is empty, show them all.
  const hasActivity = (i: number) => {
    const t = therapistMonth(i);
    const pm = partner?.[i];
    return Boolean(t.earned || t.paid || pm?.duePaise || pm?.receivedPaise || data.locked[i]);
  };
  const activeMonths = months.filter((m, i) => same(m, current) || (selectedMonth && same(m, selectedMonth)) || hasActivity(i));
  const visibleMonths = activeMonths.length > 0 ? activeMonths : months;
  const hiddenCount = months.length - visibleMonths.length;

  const sum = (f: (i: number) => number) => months.reduce((t, _m, i) => t + f(i), 0);
  const partnerDue = sum((i) => partner?.[i]?.duePaise ?? 0);
  const partnerPaid = sum((i) => partner?.[i]?.receivedPaise ?? 0);
  const therapistEarned = sum((i) => therapistMonth(i).earned);
  const therapistPaid = sum((i) => therapistMonth(i).paid);
  const openPartner = todo.filter((t) => t.section === 'partner').reduce((n, t) => n + t.amount, 0);
  const openTherapists = todo.filter((t) => t.section === 'therapists').reduce((n, t) => n + t.amount, 0);

  const tile = (title: string, earned: number, paid: number, open: number) => (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-xs text-[var(--muted)]">
        <div><dt>Year to date</dt><dd className="font-num text-base font-semibold text-[var(--ink)]">{money(earned)}</dd></div>
        <div><dt>Paid</dt><dd className="font-num text-base font-semibold text-[var(--ink)]">{money(paid)}</dd></div>
        <div><dt>Still to pay</dt><dd className={`font-num text-base font-semibold ${open > 0 ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}>{money(open)}</dd></div>
      </dl>
    </section>
  );

  return (
    <div className="space-y-4">
      <ErrorNote message={data.error} />
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-3 [&>section]:flex-1">
          {showPartner && tile(labels.partner, partnerDue, partnerPaid, openPartner)}
          {tile('Therapists', therapistEarned, therapistPaid, openTherapists)}
        </div>
        <SectionCard
          title="To pay now"
          action={
            <button
              type="button"
              onClick={() => onOpen(current, 'therapists')}
              className={pillSmAccent}
            >
              Open {monthName(current.month)} pay
            </button>
          }
        >
          {todo.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Nothing from past months is waiting. Use &ldquo;Open {monthName(current.month)} pay&rdquo; above to log mid-month bonuses or advances.
            </p>
          ) : (
            <ul>
              {todo.slice(0, 6).map((t) => (
                <li key={t.key}>
                  <button type="button" onClick={() => onOpen(t.month, t.section)} className="flex min-h-11 w-full items-center justify-between gap-3 border-b border-[var(--border)] text-left text-sm">
                    <span><b>{t.who}</b> <span className="text-[var(--muted)]">· {t.what}</span></span>
                    <span className="font-num font-semibold text-[var(--rust)]">{money(t.amount)} ›</span>
                  </button>
                </li>
              ))}
              {todo.length > 6 && <li className="pt-2 text-xs text-[var(--muted)]">and {todo.length - 6} more in the table below</li>}
            </ul>
          )}
        </SectionCard>
      </div>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5" data-testid="accountant-download">
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">For your accountant</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">One row per therapist for a month: plan, earnings, deductions, net pay, paid and balance. An open month is marked provisional in the file.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className={`${inputCls} w-auto`} aria-label="Month for the accountant file" value={csvKey || (csvDefault ? `${csvDefault.year}-${csvDefault.month}` : '')} onChange={(e) => setCsvKey(e.target.value)}>
            {[...months].reverse().map((m) => (
              <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>{short(m)}{data.locked[months.indexOf(m)] ? '' : ' (open)'}</option>
            ))}
          </select>
          <button type="button" className={pillSmAccent} disabled={csvBusy || months.length === 0} onClick={() => { const m = csvMonth(); if (m) void downloadCsv(m); }}>
            Download for accountant (CSV)
          </button>
        </div>
        <ErrorNote message={csvError} />
      </section>
      <ul className="space-y-2 sm:hidden" aria-label="Months">
        {[...visibleMonths].reverse().map((m) => {
          const i = months.indexOf(m);
          const running = same(m, current);
          const pm = partner?.[i];
          const t = therapistMonth(i);
          return (
            <li key={`${m.year}-${m.month}`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
              <button type="button" className="flex min-h-11 w-full items-center text-left font-semibold text-[var(--teal)]" onClick={() => onOpen(m, showPartner ? 'partner' : 'therapists')}>
                {short(m)}
                {data.locked[i] && <LockMark />}
              </button>
              {showPartner && (
                <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-[var(--muted)]">{labels.partner}: {pm ? `${money(pm.duePaise)} · paid ${money(pm.receivedPaise)}` : '—'}</span>
                  {pm && <Status open={pm.openPaise} running={running} owe={pm.clinicPays ? 'to pay' : 'to receive'} />}
                </div>
              )}
              <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
                <span className="text-[var(--muted)]">Therapists: {t.earned || t.paid ? `${money(t.earned)} · paid ${money(t.paid)}` : '—'}</span>
                {(t.earned || t.paid) && <Status open={t.open} running={running} />}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] sm:block">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="bg-[var(--paper)] text-xs text-[var(--muted)]">
              <th scope="col" rowSpan={2} className="px-3 py-2 text-left align-bottom">Month</th>
              {showPartner && <th scope="colgroup" colSpan={3} className="px-3 pt-2 text-left text-[var(--ink)]">{labels.partner}</th>}
              <th scope="colgroup" colSpan={3} className="border-l border-[var(--border)] px-3 pt-2 text-left text-[var(--ink)]">Therapists</th>
            </tr>
            <tr className="bg-[var(--paper)] text-xs text-[var(--muted)]">
              {showPartner && (<><th scope="col" className="px-3 py-1 text-right">Share</th><th scope="col" className="px-3 py-1 text-right">Paid</th><th scope="col" className="px-3 py-1 text-left">Balance</th></>)}
              <th scope="col" className="border-l border-[var(--border)] px-3 py-1 text-right">Earned</th>
              <th scope="col" className="px-3 py-1 text-right">Paid</th>
              <th scope="col" className="px-3 py-1 text-left">Balance</th>
            </tr>
          </thead>
          <tbody>
            {[...visibleMonths].reverse().map((m) => {
              const i = months.indexOf(m);
              const running = same(m, current);
              const pm = partner?.[i];
              const t = therapistMonth(i);
              const highlighted = selectedMonth ? same(m, selectedMonth) : false;
              return (
                <tr key={`${m.year}-${m.month}`} className={`border-t border-[var(--border)] ${highlighted ? 'bg-[var(--teal-light)]/20' : ''}`}>
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    <button type="button" className="text-[var(--teal)] hover:underline" onClick={() => onOpen(m, showPartner ? 'partner' : 'therapists')}>{short(m)}</button>
                    {data.locked[i] && <LockMark />}
                  </th>
                  {showPartner && (
                    <>
                      <td className="font-num px-3 py-2 text-right">{pm ? money(pm.duePaise) : '—'}</td>
                      <td className="font-num px-3 py-2 text-right">{pm ? money(pm.receivedPaise) : '—'}</td>
                      <td className="px-3 py-2">{pm ? <Status open={pm.openPaise} running={running} owe={pm.clinicPays ? 'to pay' : 'to receive'} /> : '—'}</td>
                    </>
                  )}
                  <td className="font-num border-l border-[var(--border)] px-3 py-2 text-right">{t.earned ? money(t.earned) : '—'}</td>
                  <td className="font-num px-3 py-2 text-right">{t.paid ? money(t.paid) : '—'}</td>
                  <td className="px-3 py-2">{t.earned || t.paid ? <Status open={t.open} running={running} /> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {hiddenCount > 0 && (
        <p className="text-xs text-[var(--muted)]">{hiddenCount} month{hiddenCount === 1 ? '' : 's'} with no pay or partner activity {hiddenCount === 1 ? 'is' : 'are'} not listed.</p>
      )}
    </div>
  );
}
