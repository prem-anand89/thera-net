import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { formatAmount, type Paise } from '@/domain/money';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';
import { monthName } from '@/domain/fiscalYear';
import { componentText, type PayComponent, type TherapistPayRule } from '@/domain/therapistPay';
import type { PayPlace } from '@/domain/payBase';
import { therapistPayService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { clinicCountryCode, clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { splitRatesFor } from '@/domain/split';
import { useInFlight } from './useInFlight';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls, RupeeInput } from '@/components/ui';

const blankComponent = (): PayComponent => ({ kind: 'covered' });
/** "2026-12" -> "2027-01". */
function addMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
const monthWords = (ym: string) => `${monthName(Number(ym.slice(5, 7)))} ${ym.slice(0, 4)}`;
const sameComponent = (a: PayComponent, b: PayComponent) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The pay plan sheet: start month, fixed pay, then variable pay by place. Places are collapsed rows (only the one
 * being edited opens), "Same for every place" sets them all at once, and the footer stays in view with a plain
 * sentence of what will be saved.
 */
export function PayPlanSheet({
  clinicId, therapistId, name, rules, current, defaultFrom, onDone, onSaved,
}: {
  clinicId: string; therapistId: string; name: string; rules: TherapistPayRule[]; current: TherapistPayRule | null; defaultFrom: string; onDone: () => void; onSaved: () => void;
}) {
  const clinic = useClinic();
  const places = clinicDepartments(clinic) as PayPlace[];
  // Starts at the month on screen, never at the current rule's start: saving there would rewrite every month since.
  const [from, setFrom] = useState(defaultFrom.slice(0, 7));
  const [salary, setSalary] = useState<Paise | null>(current?.monthlySalaryPaise ?? null);
  const [defaultPt, setDefaultPt] = useState<Paise | null>(current?.defaultPtPaise ?? null);
  const [defaultTdsPct, setDefaultTdsPct] = useState<string>(
    current?.defaultTdsPct != null && current.defaultTdsPct > 0 ? String(current.defaultTdsPct) : ''
  );
  const [comps, setComps] = useState<Record<PayPlace, PayComponent>>({
    clinic: current?.components.clinic ?? blankComponent(),
    home: current?.components.home ?? blankComponent(),
    ward: current?.components.ward ?? blankComponent(),
  });
  const [same, setSame] = useState(places.every((p) => sameComponent(comps[p], comps[places[0]])));
  const [openPlace, setOpenPlace] = useState<PayPlace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (p: PayPlace, c: PayComponent) => setComps(same ? { clinic: c, home: c, ward: c } : { ...comps, [p]: c });

  const thisMonth = clinicToday(clinic).slice(0, 7);
  const nextMonth = addMonth(thisMonth);
  const [pickOther, setPickOther] = useState(from !== thisMonth && from !== nextMonth);
  // The basis choice only matters when a partner deducts tax at some place; otherwise both bases are equal.
  const taxed = places.some((p) => splitRatesFor(clinic, p).taxPct > 0);
  const india = isGstIndia(clinic);
  const allowPt = india && clinicCountryCode(clinic) === '+91';
  const taxWord = india ? 'TDS' : 'tax';
  const tdsLabel = india ? 'TDS %' : 'Tax withheld %';
  const rows: Array<{ key: string; place: PayPlace; label: string }> =
    same && places.length > 1 ? [{ key: 'all', place: places[0], label: 'Every place' }] : places.map((p) => ({ key: p, place: p, label: DEPARTMENT_LABELS[p] }));

  function turnSame(on: boolean) {
    setSame(on);
    setOpenPlace(null);
    if (on) { const c = comps[places[0]]; setComps({ clinic: c, home: c, ward: c }); }
  }

  const summary = (() => {
    const parts: string[] = [];
    if (salary && salary > 0) parts.push(`${formatAmount(salary)} fixed pay`);
    if (same || places.length === 1) {
      if (comps[places[0]].kind !== 'covered') parts.push(componentText(comps[places[0]]));
    } else {
      for (const p of places) if (comps[p].kind !== 'covered') parts.push(`${componentText(comps[p])} at ${DEPARTMENT_LABELS[p]}`);
    }
    return `${name}: ${parts.length ? parts.join(' + ') : 'no pay'} from ${monthWords(from)}.`;
  })();

  const { busy, run } = useInFlight();
  const save = () => run(saveNow);
  const remove = (r: TherapistPayRule) => run(() => removeNow(r));
  async function saveNow() {
    setError(null);
    const replaces = rules.find((r) => r.effectiveFrom.slice(0, 7) === from);
    if (from < thisMonth || replaces) {
      const ok = await askConfirm({
        title: from < thisMonth ? `Change pay from ${monthWords(from)}?` : `Replace the plan from ${monthWords(from)}?`,
        message: `${replaces ? `This replaces ${name}'s pay plan that starts in ${monthWords(from)}. ` : ''}Earnings from ${monthWords(from)} onward are worked out again${from < thisMonth ? ', including months that may already be paid' : ''}. Locked months keep their saved figures until they are unlocked.`,
        confirmLabel: 'Save pay plan',
      });
      if (!ok) return;
    }
    try {
      const parsedTds = defaultTdsPct.trim() === '' ? null : Number(defaultTdsPct);
      await therapistPayService.saveRule({
        clinicId,
        therapistId,
        effectiveFrom: `${from}-01`,
        monthlySalaryPaise: salary && salary > 0 ? salary : null,
        components: comps,
        defaultPtPaise: allowPt && defaultPt && defaultPt > 0 ? defaultPt : null,
        defaultTdsPct: parsedTds !== null && parsedTds > 0 ? parsedTds : null,
      });
      onSaved();
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }
  async function removeNow(r: TherapistPayRule) {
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
    <div className="rounded-md border border-[var(--border)] bg-[var(--paper)]" data-testid="pay-rule-editor">
      <div className="space-y-4 p-3">
        <p className="text-sm font-medium text-[var(--ink)]">Pay plan — {name}</p>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">1 · Starts</legend>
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

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">2 · Fixed pay</p>
          <div className="max-w-64">
            <Field label="Monthly salary" hint="Leave blank if there is no salary."><RupeeInput valuePaise={salary} onChange={setSalary} /></Field>
          </div>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">3 · Variable pay</p>
            {places.length > 1 && (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[var(--ink)]">
                <input type="checkbox" role="switch" checked={same} onChange={(e) => turnSame(e.target.checked)} />
                Same for every place
              </label>
            )}
          </div>
          <ul className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-white">
            {rows.map((row) => {
              const c = comps[row.place];
              const open = openPlace === row.place;
              return (
                <li key={row.key} className="p-2">
                  <div className="flex min-h-11 items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--ink)]">{row.label}</span>
                    <span className="flex-1 text-right text-sm text-[var(--muted)]">{componentText(c)}</span>
                    <button
                      type="button"
                      className="min-h-11 px-2 text-xs font-medium text-[var(--teal)] hover:underline"
                      aria-expanded={open}
                      aria-label={`${open ? 'Close' : 'Edit'} ${row.label}`}
                      onClick={() => setOpenPlace(open ? null : row.place)}
                    >
                      {open ? 'Done' : 'Edit'}
                    </button>
                  </div>
                  {open && (
                    <div className="mt-1 grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
                      <select
                        className={inputCls}
                        aria-label={`${row.label} pay`}
                        value={c.kind}
                        onChange={(e) =>
                          set(row.place, e.target.value === 'percent' ? { kind: 'percent', basis: 'clinic_share', pct: 0 } : e.target.value === 'per_visit' ? { kind: 'per_visit', amountPaise: 0 as Paise } : blankComponent())
                        }
                      >
                        <option value="covered">Included in fixed pay</option>
                        <option value="percent">Commission</option>
                        <option value="per_visit">Fee per visit</option>
                      </select>
                      {c.kind === 'percent' && (
                        <>
                          {taxed ? (
                            <select className={inputCls} aria-label={`${row.label} basis`} value={c.basis} onChange={(e) => set(row.place, { ...c, basis: e.target.value as 'clinic_share' | 'post_tax' })}>
                              <option value="clinic_share">% of net revenue</option>
                              <option value="post_tax">% of net revenue after {taxWord}</option>
                            </select>
                          ) : (
                            <span className="self-center text-sm text-[var(--muted)]">% of net revenue</span>
                          )}
                          <input type="number" min={0} max={100} step="0.5" className={inputCls} aria-label={`${row.label} percent`} value={c.pct || ''} onChange={(e) => set(row.place, { ...c, pct: Number(e.target.value) })} placeholder="%" />
                        </>
                      )}
                      {c.kind === 'per_visit' && (
                        <div className="sm:col-span-2"><RupeeInput valuePaise={c.amountPaise || null} onChange={(v) => set(row.place, { kind: 'per_visit', amountPaise: (v ?? 0) as Paise })} ariaLabel={`${row.label} amount per visit`} /></div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            4 · Statutory deductions (optional)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {allowPt && (
              <Field label="Professional tax (monthly)" hint="Optional fixed monthly amount.">
                <RupeeInput valuePaise={defaultPt} onChange={setDefaultPt} ariaLabel="Professional tax (monthly)" />
              </Field>
            )}
            <Field label={tdsLabel} hint="Suggested when closing open months.">
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                className={inputCls}
                aria-label={tdsLabel}
                value={defaultTdsPct}
                onChange={(e) => setDefaultTdsPct(e.target.value)}
                placeholder="e.g. 10"
              />
            </Field>
          </div>
        </div>

        {rules.length > 0 && (
          <details className="text-xs text-[var(--muted)]">
            <summary className="cursor-pointer">Earlier plans ({rules.length})</summary>
            <ul className="mt-1 space-y-1">
              {rules.map((r) => (
                <li key={r.id}>
                  From {monthWords(r.effectiveFrom.slice(0, 7))}{' '}
                  <button type="button" className="text-[var(--rust)] hover:underline" onClick={() => void remove(r)} disabled={busy}>Remove</button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <ErrorNote message={error} />
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-b-md border-t border-[var(--border)] bg-[var(--paper)] p-3">
        <p className="min-w-0 flex-1 text-sm text-[var(--ink)]" data-testid="pay-plan-summary">{summary}</p>
        <div className="flex gap-2">
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>Save pay plan</button>
          <button type="button" className={btnSecondary} onClick={onDone}>Close</button>
        </div>
      </div>
    </div>
  );
}
