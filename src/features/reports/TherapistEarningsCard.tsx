import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, therapistPayService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { ruleInForce, type EarningsLine, type PayComponent, type TherapistPayRule } from '@/domain/therapistPay';
import type { PayPlace } from '@/domain/payBase';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { splitRatesFor } from '@/domain/split';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls, RupeeInput, SectionCard } from '@/components/ui';

const BASIS_LABEL = { clinic_share: 'net revenue', post_tax: 'net revenue after tax' } as const;
const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/** One line of a therapist's earnings in words, e.g. "Home: 40% of net revenue (₹12,000)". */
export function earningsLineText(l: EarningsLine): string {
  const place = l.place ? DEPARTMENT_LABELS[l.place] : '';
  if (l.kind === 'salary') return 'Fixed pay (monthly salary)';
  if (l.kind === 'percent') return `${place}: ${l.pct}% of ${BASIS_LABEL[l.basis!]} (${signed(l.basePaise!)})`;
  if (l.kind === 'package_adjustment') {
    return `${place}: ${l.basePaise! < 0 ? 'Package sessions run by colleagues' : 'Package sessions taken over from colleagues'} (${l.pct}% of ${signed(l.basePaise!)})`;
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
  const [rev, setRev] = useState(0);
  const refresh = () => setRev((n) => n + 1);
  // Visits still come from Dexie (so a synced visit re-runs this); the pay rows come from the server.
  const loaded = useLiveQuery(
    () =>
      Promise.all([therapistPayService.earnings(clinic.id, month.year, month.month), therapistPayService.listRules(clinic.id)]).then(
        ([rows, rules]) => ({ rows, rules, error: null as string | null }),
        (e: unknown) => ({ rows: undefined, rules: undefined, error: toFriendlyMessage(e) })
      ),
    [clinic.id, month.year, month.month, rev]
  );
  const rows = loaded?.rows;
  const rules = loaded?.rules;
  const [editing, setEditing] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id), [clinic.id]);
  const monthStart = `${month.year}-${String(month.month).padStart(2, '0')}-01`;

  return (
    <SectionCard title={`Therapist pay — ${monthName(month.month)} ${month.year}`}>
      <p className="text-sm text-[var(--muted)]">
        From each therapist's pay plan: fixed pay, plus a commission on net revenue or a fee per visit. Net revenue: the bill after discounts, minus the partner's share.
      </p>
      {loaded?.error && <ErrorNote message={loaded.error} />}
      {rows && !rows.some((r) => r.hasRule) && <p className="mt-2 text-sm text-[var(--muted)]">No pay plans yet. Set one up for a therapist below.</p>}
      <div className="mt-3 space-y-3">
        {(rows ?? []).map((r) => (
          <div key={r.therapistId} className="rounded-md border border-[var(--border)] p-3" data-testid={`earnings-${r.therapistId}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium text-[var(--ink)]">{r.name}</span>
              <span className="font-num text-sm font-semibold text-[var(--ink)]">{signed(r.totalPaise)}</span>
            </div>
            {!r.hasRule && <p className="text-xs text-[var(--muted)]">No pay plan for this month.</p>}
            <ul className="mt-1 space-y-0.5 text-sm text-[var(--muted)]">
              {r.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{earningsLineText(l)}</span>
                  <span className="font-num shrink-0 text-[var(--ink)]">{signed(l.amountPaise)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Paid {formatAmount(r.paidPaise)} · {r.duePaise >= 0 ? 'Still to pay' : 'Overpaid by'} {formatAmount(Math.abs(r.duePaise) as Paise)}
            </p>
            <div className="mt-2 flex gap-3">
              <button type="button" className="text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setPaying(paying === r.therapistId ? null : r.therapistId)}>
                + Record a payment
              </button>
              <button type="button" className="text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setEditing(r.therapistId)}>
                Pay plan
              </button>
            </div>
            {paying === r.therapistId && <PaymentForm clinicId={clinic.id} therapistId={r.therapistId} month={month} onDone={() => setPaying(null)} onSaved={refresh} />}
          </div>
        ))}
      </div>
      <div className="mt-3">
        {editing === null || rules === undefined ? (
          <div className="flex items-center gap-2">
            <select className={`${inputCls} max-w-56`} aria-label="Set up a pay plan for" value="" onChange={(e) => e.target.value && setEditing(e.target.value)}>
              <option value="">+ Set up a pay plan for…</option>
              {(therapists ?? []).filter((t) => t.active).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
        ) : (
          <RuleEditor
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
    </SectionCard>
  );
}

function PaymentForm({ clinicId, therapistId, month, onDone, onSaved }: { clinicId: string; therapistId: string; month: FyMonth; onDone: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState<Paise | null>(null);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setError(null);
    try {
      await therapistPayService.addPayment(clinicId, therapistId, month.year, month.month, { amountPaise: (amount ?? 0) as Paise, paidDate: date || null, notes: null });
      onSaved();
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }
  return (
    <div className="mt-2 rounded-md bg-[var(--paper)] p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount paid"><RupeeInput valuePaise={amount} onChange={setAmount} /></Field>
        <Field label="Paid on"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className={btnPrimary} onClick={() => void submit()}>Add payment</button>
        <button type="button" className={btnSecondary} onClick={onDone}>Cancel</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

const blankComponent = (): PayComponent => ({ kind: 'covered' });
/** "2026-12" -> "2027-01". */
function addMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

function RuleEditor({
  clinicId, therapistId, name, rules, current, defaultFrom, onDone, onSaved,
}: {
  clinicId: string; therapistId: string; name: string; rules: TherapistPayRule[]; current: TherapistPayRule | null; defaultFrom: string; onDone: () => void; onSaved: () => void;
}) {
  const clinic = useClinic();
  const places = clinicDepartments(clinic) as PayPlace[];
  // Starts at the month on screen, never at the current rule's start: saving there would rewrite every month since.
  const [from, setFrom] = useState(defaultFrom.slice(0, 7));
  const [salary, setSalary] = useState<Paise | null>(current?.monthlySalaryPaise ?? null);
  const [comps, setComps] = useState<Record<PayPlace, PayComponent>>({
    clinic: current?.components.clinic ?? blankComponent(),
    home: current?.components.home ?? blankComponent(),
    ward: current?.components.ward ?? blankComponent(),
  });
  const [error, setError] = useState<string | null>(null);
  const set = (p: PayPlace, c: PayComponent) => setComps({ ...comps, [p]: c });

  const thisMonth = clinicToday(clinic).slice(0, 7);
  const nextMonth = addMonth(thisMonth);
  const [pickOther, setPickOther] = useState(from !== thisMonth && from !== nextMonth);
  // The basis choice only matters when a partner deducts tax at some place; otherwise both bases are equal.
  const taxed = places.some((p) => splitRatesFor(clinic, p).taxPct > 0);
  const taxWord = isGstIndia(clinic) ? 'TDS' : 'tax';
  const monthWords = (ym: string) => `${monthName(Number(ym.slice(5, 7)))} ${ym.slice(0, 4)}`;

  async function save() {
    setError(null);
    const replaces = rules.find((r) => r.effectiveFrom.slice(0, 7) === from);
    if (from < thisMonth || replaces) {
      const ok = await askConfirm({
        title: from < thisMonth ? `Change pay from ${monthWords(from)}?` : `Replace the plan from ${monthWords(from)}?`,
        message: `${replaces ? `This replaces ${name}'s pay plan that starts in ${monthWords(from)}. ` : ''}Earnings from ${monthWords(from)} onward are worked out again${from < thisMonth ? ', including months that may already be paid' : ''}.`,
        confirmLabel: 'Save pay plan',
      });
      if (!ok) return;
    }
    try {
      await therapistPayService.saveRule({ clinicId, therapistId, effectiveFrom: `${from}-01`, monthlySalaryPaise: salary && salary > 0 ? salary : null, components: comps });
      onSaved();
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }
  async function remove(r: TherapistPayRule) {
    const ok = await askConfirm({
      title: `Remove the pay plan from ${monthWords(r.effectiveFrom.slice(0, 7))}?`,
      message: `Pay from ${monthWords(r.effectiveFrom.slice(0, 7))} is worked out again under the plan before it, or with no plan.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    try { await therapistPayService.removeRule(r); onSaved(); } catch (e) { setError(toFriendlyMessage(e)); }
  }

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--paper)] p-3" data-testid="pay-rule-editor">
      <p className="mb-2 text-sm font-medium text-[var(--ink)]">Pay plan — {name}</p>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Effective from</legend>
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'this', label: `This month · ${monthWords(thisMonth)}`, on: !pickOther && from === thisMonth, pick: () => { setPickOther(false); setFrom(thisMonth); } },
            { key: 'next', label: `Next month · ${monthWords(nextMonth)}`, on: !pickOther && from === nextMonth, pick: () => { setPickOther(false); setFrom(nextMonth); } },
            { key: 'other', label: 'Another month…', on: pickOther, pick: () => setPickOther(true) },
          ].map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={o.on}
              onClick={o.pick}
              className={`min-h-11 rounded-md border px-3 text-sm ${o.on ? 'border-[var(--teal)] bg-[var(--teal-soft,#eaf3f2)] font-semibold text-[var(--ink)]' : 'border-[var(--border)] text-[var(--ink)]'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {pickOther && (
          <div className="mt-2 max-w-48">
            <input type="month" aria-label="Effective from month" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
        )}
        <p className="mt-1 text-xs text-[var(--muted)]">Pay changes on the 1st, never part-way through a month.</p>
      </fieldset>
      <div className="mt-3 max-w-64">
        <Field label="Fixed pay: monthly salary" hint="Leave blank if there is no salary."><RupeeInput valuePaise={salary} onChange={setSalary} /></Field>
      </div>
      <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Variable pay, by place</p>
      <div className="mt-3 space-y-2">
        {places.map((p) => {
          const c = comps[p];
          return (
            <div key={p} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[6rem_1fr_1fr_1fr]">
              <span className="text-sm font-medium text-[var(--ink)]">{DEPARTMENT_LABELS[p]}</span>
              <select
                className={inputCls}
                aria-label={`${DEPARTMENT_LABELS[p]} pay`}
                value={c.kind}
                onChange={(e) =>
                  set(p, e.target.value === 'percent' ? { kind: 'percent', basis: 'clinic_share', pct: 0 } : e.target.value === 'per_visit' ? { kind: 'per_visit', amountPaise: 0 as Paise } : blankComponent())
                }
              >
                <option value="covered">Included in fixed pay</option>
                <option value="percent">Commission</option>
                <option value="per_visit">Fee per visit</option>
              </select>
              {c.kind === 'percent' && (
                <>
                  {taxed ? (
                    <select className={inputCls} aria-label={`${DEPARTMENT_LABELS[p]} basis`} value={c.basis} onChange={(e) => set(p, { ...c, basis: e.target.value as 'clinic_share' | 'post_tax' })}>
                      <option value="clinic_share">% of net revenue</option>
                      <option value="post_tax">% of net revenue after {taxWord}</option>
                    </select>
                  ) : (
                    <span className="self-center text-sm text-[var(--muted)]">% of net revenue</span>
                  )}
                  <input type="number" min={0} max={100} step="0.5" className={inputCls} aria-label={`${DEPARTMENT_LABELS[p]} percent`} value={c.pct || ''} onChange={(e) => set(p, { ...c, pct: Number(e.target.value) })} placeholder="%" />
                </>
              )}
              {c.kind === 'per_visit' && (
                <div className="sm:col-span-2"><RupeeInput valuePaise={c.amountPaise || null} onChange={(v) => set(p, { kind: 'per_visit', amountPaise: (v ?? 0) as Paise })} ariaLabel={`${DEPARTMENT_LABELS[p]} amount per visit`} /></div>
              )}
            </div>
          );
        })}
      </div>
      {rules.length > 0 && (
        <ul className="mt-3 text-xs text-[var(--muted)]">
          {rules.map((r) => (
            <li key={r.id}>
              From {monthWords(r.effectiveFrom.slice(0, 7))}{' '}
              <button type="button" className="text-[var(--rust)] hover:underline" onClick={() => void remove(r)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" className={btnPrimary} onClick={() => void save()}>Save pay plan</button>
        <button type="button" className={btnSecondary} onClick={onDone}>Close</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
