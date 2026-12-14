import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { currencySymbol, formatAmount, type Paise } from '@/domain/money';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';
import { monthName } from '@/domain/fiscalYear';
import { componentText, fixedPartsProblem, indiaSalarySplit, ruleText, type PayComponent, type TherapistPayRule } from '@/domain/therapistPay';
import { getOfferedCtc, saveOfferedCtc } from '@/repositories/payRemote';
import type { PayPlace } from '@/domain/payBase';
import { therapistPayService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { clinicCountryCode, clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { splitRatesFor } from '@/domain/split';
import { useInFlight } from './useInFlight';
import { btnPrimary, btnSecondary, Field, inputCls, RupeeInput, SheetDialog } from '@/components/ui';

const blankComponent = (): PayComponent => ({ kind: 'covered' });
/** "2026-12" -> "2027-01". */
function addMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
const monthWords = (ym: string) => `${monthName(Number(ym.slice(5, 7)))} ${ym.slice(0, 4)}`;
const sameComponent = (a: PayComponent, b: PayComponent) => JSON.stringify(a) === JSON.stringify(b);

/** An amount field with the currency symbol inside it, so a bare number is never a guess. */
function MoneyField({ valuePaise, onChange, ariaLabel }: { valuePaise: Paise | null; onChange: (v: Paise | null) => void; ariaLabel?: string }) {
  return (
    <div className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--muted)]">{currencySymbol()}</span>
      <RupeeInput valuePaise={valuePaise} onChange={onChange} ariaLabel={ariaLabel} className={`font-num ${inputCls} pl-7`} />
    </div>
  );
}

/** A therapist's example month for the live "what this pays" line: ₹1,00,000 net revenue, 10 visits. */
const EXAMPLE_REVENUE_PAISE = 10_000_000;
const EXAMPLE_VISITS = 10;

/**
 * Variable pay for one place (or for every place): None / Commission / Fee per visit as one tap, then only the field
 * that choice needs.
 */
function VariableEditor({
  label, comp, onChange, taxed, taxWord,
}: {
  label: string; comp: PayComponent; onChange: (c: PayComponent) => void; taxed: boolean; taxWord: string;
}) {
  const choices: Array<{ kind: PayComponent['kind']; text: string }> = [
    { kind: 'covered', text: 'None' },
    { kind: 'percent', text: 'Commission' },
    { kind: 'per_visit', text: 'Fee per visit' },
  ];
  const pick = (kind: PayComponent['kind']) =>
    onChange(kind === 'percent' ? { kind: 'percent', basis: 'clinic_share', pct: 0 } : kind === 'per_visit' ? { kind: 'per_visit', amountPaise: 0 as Paise } : blankComponent());
  return (
    <div className="space-y-2">
      <div role="group" aria-label={`${label} variable pay`} className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <button
            key={c.kind}
            type="button"
            aria-pressed={comp.kind === c.kind}
            aria-label={`${label} ${c.text.toLowerCase()}`}
            onClick={() => comp.kind !== c.kind && pick(c.kind)}
            className={`min-h-11 flex-1 rounded-md border px-3 text-sm ${comp.kind === c.kind ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--ink)]' : 'border-[var(--border)] text-[var(--ink)]'}`}
          >
            {c.text}
          </button>
        ))}
      </div>
      {comp.kind === 'percent' && (
        <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2">
          <Field label="Commission %">
            <input type="number" inputMode="decimal" min={0} max={100} step="0.5" className={inputCls} aria-label={`${label} percent`} value={comp.pct || ''} onChange={(e) => onChange({ ...comp, pct: Number(e.target.value) })} placeholder="e.g. 40" />
          </Field>
          {taxed ? (
            <select className={inputCls} aria-label={`${label} basis`} value={comp.basis} onChange={(e) => onChange({ ...comp, basis: e.target.value as 'clinic_share' | 'post_tax' })}>
              <option value="clinic_share">of net revenue</option>
              <option value="post_tax">of net revenue after {taxWord}</option>
            </select>
          ) : (
            <span className="pb-2 text-sm text-[var(--muted)]">of net revenue</span>
          )}
        </div>
      )}
      {comp.kind === 'per_visit' && (
        <div className="max-w-64">
          <Field label="Fee per visit"><MoneyField valuePaise={comp.amountPaise || null} onChange={(v) => onChange({ kind: 'per_visit', amountPaise: (v ?? 0) as Paise })} ariaLabel={`${label} amount per visit`} /></Field>
        </div>
      )}
    </div>
  );
}

/**
 * The pay plan, as a sheet that opens at once (a bottom sheet on phones, a dialog from `sm:` up), so a tap on
 * "Pay plan" is never answered by something off-screen. Fixed pay and variable pay sit together: a salary field, then
 * None / Commission / Fee per visit with just the field that choice needs. Different rates per place, the start month,
 * statutory deductions and earlier plans stay one small step away. The sentence of what will be saved is always on top.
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
  // The optional split of the salary: null = no split; each part's amount is null while being typed.
  const [parts, setParts] = useState<{ label: string; amount: Paise | null }[] | null>(
    current?.fixedParts?.length ? current.fixedParts.map((p) => ({ label: p.label, amount: p.amountPaise })) : null
  );
  const [ctc, setCtc] = useState<Paise | null>(null);
  const [ctcStart, setCtcStart] = useState<Paise | null>(null);
  useEffect(() => {
    let live = true;
    getOfferedCtc(therapistId).then((v) => { if (live) { setCtc(v); setCtcStart(v); } }, () => undefined);
    return () => { live = false; };
  }, [therapistId]);
  const partsSum = (parts ?? []).reduce((n, p) => n + (p.amount ?? 0), 0);
  const partsList = (parts ?? []).map((p) => ({ label: p.label, amountPaise: (p.amount ?? 0) as Paise }));
  const partsProblem = parts ? fixedPartsProblem(partsList, salary && salary > 0 ? salary : null) : null;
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

  function turnSame(on: boolean) {
    setSame(on);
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
    return `${parts.length ? parts.join(' + ') : 'No pay'} from ${monthWords(from)}.`;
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
    if (partsProblem) { setError(partsProblem); return; }
    try {
      const parsedTds = defaultTdsPct.trim() === '' ? null : Number(defaultTdsPct);
      await therapistPayService.saveRule({
        clinicId,
        therapistId,
        effectiveFrom: `${from}-01`,
        monthlySalaryPaise: salary && salary > 0 ? salary : null,
        fixedParts: parts && salary && salary > 0 ? partsList : null,
        components: comps,
        defaultPtPaise: allowPt && defaultPt && defaultPt > 0 ? defaultPt : null,
        defaultTdsPct: parsedTds === 0 ? null : parsedTds,
      });
      if (ctc !== ctcStart) await saveOfferedCtc(clinicId, therapistId, ctc);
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

  const sameLabel = places.length > 1 ? 'Every place' : DEPARTMENT_LABELS[places[0]];
  const example = (() => {
    if (!(same || places.length === 1)) return null;
    const c = comps[places[0]];
    const base = salary && salary > 0 ? salary : 0;
    if (c.kind === 'percent' && c.pct > 0) {
      const total = base + Math.round((EXAMPLE_REVENUE_PAISE * c.pct) / 100);
      return `Example: on ${formatAmount(EXAMPLE_REVENUE_PAISE as Paise)} net revenue this pays ${formatAmount(total as Paise)}.`;
    }
    if (c.kind === 'per_visit' && c.amountPaise > 0) {
      const total = base + EXAMPLE_VISITS * c.amountPaise;
      return `Example: ${EXAMPLE_VISITS} visits pay ${formatAmount(total as Paise)}.`;
    }
    return null;
  })();
  const [showStart, setShowStart] = useState(from !== thisMonth);
  const planSig = JSON.stringify([salary ?? 0, parts, ctc === ctcStart ? 0 : (ctc ?? -1), comps, defaultPt ?? 0, defaultTdsPct.trim(), from]);
  const [startSig] = useState(planSig);
  const dirty = planSig !== startSig;
  const currentFrom = current ? current.effectiveFrom.slice(0, 7) : null;
  const fromNote = !currentFrom
    ? null
    : from === currentFrom
      ? `This updates the plan that started in ${monthWords(currentFrom)}.`
      : from > currentFrom
        ? `The plan from ${monthWords(currentFrom)} stays as it is until ${monthWords(from)}; this one takes over from then.`
        : `This also changes the months from ${monthWords(from)}, before the plan that started in ${monthWords(currentFrom)}.`;
  const hasStatutory = Boolean(defaultPt) || defaultTdsPct.trim() !== '';

  return (
    <SheetDialog
      open
      title={`Pay plan — ${name}`}
      onClose={onDone}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>Save pay plan</button>
          <button type="button" className={btnSecondary} onClick={onDone} disabled={busy}>Close</button>
        </>
      }
    >
      <div className="space-y-5" data-testid="pay-rule-editor">
        <div className="rounded-lg bg-[var(--teal-light)] p-3">
          {current && (
            <p className="text-xs text-[var(--muted)]" data-testid="pay-plan-current">
              Current plan · since {monthWords(currentFrom!)}: <span className="text-[var(--ink)]">{ruleText(current, places)}</span>
            </p>
          )}
          <p className={`${current ? 'mt-1.5' : ''} text-sm font-medium text-[var(--ink)]`} data-testid="pay-plan-summary">
            {dirty || !current ? 'New plan: ' : 'No changes yet: '}{summary}
          </p>
          {example && <p className="mt-1 text-xs text-[var(--muted)]" data-testid="pay-plan-example">{example}</p>}
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Fixed pay</p>
          <div className="max-w-64">
            <Field label="Monthly salary" hint="Leave blank if there is no salary."><MoneyField valuePaise={salary} onChange={setSalary} ariaLabel="Monthly salary" /></Field>
          </div>
          {salary && salary > 0 ? (
            parts === null ? (
              <button type="button" className="mt-1 min-h-11 px-1 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setParts(clinicCountryCode(clinic) === '+91' ? indiaSalarySplit(salary).map((p) => ({ label: p.label, amount: p.amountPaise })) : [{ label: '', amount: null }])}>
                Split the salary into parts (optional)
              </button>
            ) : (
              <div className="mt-2 space-y-2 rounded-xl border border-[var(--border)] p-3" data-testid="salary-split">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-[var(--ink)]">Split the salary</p>
                  <button type="button" className="min-h-11 px-1 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setParts(null)}>Remove split</button>
                </div>
                <p className="text-xs text-[var(--muted)]">Shows on the payslip as separate earnings lines. The parts must add up to the monthly salary. It changes no figures.</p>
                {parts.map((p, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_9rem_2.75rem] items-center gap-2">
                    <input className={inputCls} aria-label={`Part ${i + 1} name`} placeholder="Name" value={p.label} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                    <MoneyField valuePaise={p.amount} onChange={(v) => setParts(parts.map((x, j) => (j === i ? { ...x, amount: v } : x)))} ariaLabel={`Part ${i + 1} amount`} />
                    <button type="button" aria-label={`Remove part ${i + 1}`} className="min-h-11 text-lg text-[var(--muted)]" onClick={() => setParts(parts.length > 1 ? parts.filter((_, j) => j !== i) : null)}>×</button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {parts.length < 8 && (
                    <button type="button" className="min-h-11 rounded-full border border-[var(--teal)] px-3 text-sm font-medium text-[var(--teal)]" onClick={() => setParts([...parts, { label: '', amount: null }])}>+ Add a part</button>
                  )}
                  <p className={`text-sm font-semibold ${partsSum === salary ? 'text-[var(--moss-strong)]' : 'text-[var(--amber-strong)]'}`} data-testid="split-total">
                    {partsSum === salary ? `Adds up to ${formatAmount(salary)} ✓` : `Adds up to ${formatAmount(partsSum as Paise)} of ${formatAmount(salary)}`}
                  </p>
                </div>
              </div>
            )
          ) : null}
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">For your records</p>
          <div className="max-w-64">
            <Field label="Annual CTC as offered (optional)" hint="What you told them when they joined. Admins only; never worked out or put on a payslip."><MoneyField valuePaise={ctc} onChange={setCtc} ariaLabel="Annual CTC as offered" /></Field>
          </div>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Variable pay</p>
            {places.length > 1 && (
              <button type="button" className="min-h-11 px-1 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => turnSame(!same)}>
                {same ? 'Different rates per place' : 'Same rate for every place'}
              </button>
            )}
          </div>
          {same || places.length === 1 ? (
            <VariableEditor label={sameLabel} comp={comps[places[0]]} onChange={(c) => set(places[0], c)} taxed={taxed} taxWord={taxWord} />
          ) : (
            <ul className="space-y-4">
              {places.map((p) => (
                <li key={p}>
                  <p className="mb-1 text-sm font-medium text-[var(--ink)]">{DEPARTMENT_LABELS[p]}</p>
                  <VariableEditor label={DEPARTMENT_LABELS[p]} comp={comps[p]} onChange={(c) => set(p, c)} taxed={taxed} taxWord={taxWord} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="text-sm text-[var(--ink)]">
            Applies from: <strong>{monthWords(from)}</strong>{' '}
            <button type="button" className="min-h-11 px-1 text-xs font-medium text-[var(--teal)] hover:underline" aria-expanded={showStart} onClick={() => setShowStart((v) => !v)}>
              {showStart ? 'Done' : 'Change'}
            </button>
          </p>
          {fromNote && <p className="text-xs text-[var(--muted)]">{fromNote}</p>}
          {showStart && (
            <fieldset className="mt-1">
              <legend className="sr-only">Applies from</legend>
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
                    className={`min-h-11 rounded-md border px-3 text-sm ${o.on ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--ink)]' : 'border-[var(--border)] text-[var(--ink)]'}`}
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
          )}
        </div>

        <details className="text-sm" open={hasStatutory}>
          <summary className="min-h-11 cursor-pointer text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Deductions (optional)</summary>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {allowPt && (
              <Field label="Professional tax (monthly)" hint="Optional fixed monthly amount.">
                <MoneyField valuePaise={defaultPt} onChange={setDefaultPt} ariaLabel="Professional tax (monthly)" />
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
        </details>

        {rules.length > 0 && (
          <details className="text-xs text-[var(--muted)]">
            <summary className="min-h-11 cursor-pointer">Plan history ({rules.length})</summary>
            <ul className="mt-1 space-y-1.5">
              {[...rules].sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom)).map((r) => (
                <li key={r.id} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[var(--ink)]">From {monthWords(r.effectiveFrom.slice(0, 7))}</span>
                  {current?.id === r.id && <span className="rounded-full bg-[var(--teal-light)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--teal-strong)]">Current</span>}
                  <span>{ruleText(r, places)}</span>
                  <button type="button" className="text-[var(--rust)] hover:underline" onClick={() => void remove(r)} disabled={busy}>Remove</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </SheetDialog>
  );
}
