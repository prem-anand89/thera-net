import { useState } from 'react';
import { Button } from '@/components/Button';
import { formatDateDMY } from '@/domain/fiscalYear';
import {
  addLimit, confirmLimit, extendLimit, isEnded, liftLimit, LIMIT_KINDS, limitName, openLimits, repairNote, restoreLimit, SET_BY_LABEL, suggestedLimits, takesLimits, untilOptions,
  untilText, type LimitResult, type NewLimit,
} from '@/domain/sports/limits';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { addDays, weeksSinceSurgery } from '@/domain/sports/time';
import type { LimitKind, LimitSetBy, PathwayLimit } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';
import { goalChoice, goalPill, goalPillAccent, goalPillPrimary } from './goalStyles';

/** "week 6" when the date falls on a whole week after surgery. */
function weekOf(pathway: PathwayRecord, date: string): string {
  const w = weeksSinceSurgery(pathway.surgeryDate, date);
  return w && w.weeks > 0 ? `, week ${w.weeks}` : '';
}

/** What the athlete may not do yet: one line each with its end date. A limit that ends asks once, and is never lifted on its own. */
export function LimitsSection({ pathway, today, readOnly, onChange }: {
  pathway: PathwayRecord;
  today: string;
  readOnly: boolean;
  /** Applies a change to the pathway; returns the error to show, or null. */
  onChange: (apply: (p: PathwayRecord) => LimitResult) => string | null;
}) {
  /** The open form: empty, or filled in from a common limit so its end and who set it can be changed first. */
  const [adding, setAdding] = useState<Partial<NewLimit> | null>(null);
  const open = openLimits(pathway);
  const lifted = (pathway.limits ?? []).filter((l) => l.liftedOn === today);
  const canAdd = !readOnly && takesLimits(pathway);
  const suggestions = canAdd ? suggestedLimits(pathway, today) : [];
  const tearNote = repairNote(pathway, today);
  const add = (n: NewLimit) => {
    const id = crypto.randomUUID();
    return onChange((p) => addLimit(p, n, today, id));
  };
  if (!open.length && !lifted.length && !canAdd) return null;

  return (
    <div data-testid="limits" className="mt-3 space-y-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-[var(--ink)]">
          Limits now{open.length === 0 && <span className="ml-2 text-sm font-normal text-[var(--muted)]">none</span>}
        </h3>
        {canAdd && !adding && <Button type="button" data-testid="add-limit" className={goalPill} onClick={() => setAdding({})}>+ Add a limit</Button>}
      </div>
      {open.length > 0 && (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)]">
          {open.map((l) => <Row key={l.id} limit={l} pathway={pathway} today={today} readOnly={readOnly} onChange={onChange} />)}
        </ul>
      )}
      {lifted.map((l) => (
        <div key={l.id} data-testid="limit-lifted" className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
          <span>Lifted today: {limitName(l)}.</span>
          {!readOnly && <Button type="button" aria-label={`Put back: ${limitName(l)}`} className={goalPill} onClick={() => onChange((p) => restoreLimit(p, l.id, today))}>Put back</Button>}
        </div>
      ))}
      {suggestions.length > 0 && !adding && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--muted)]">Common after this surgery:</span>
          {suggestions.map((s) => <Button key={s.label} type="button" className={goalPill} onClick={() => setAdding(s.limit)}>+ {s.label}</Button>)}
        </div>
      )}
      {canAdd && tearNote && <p className="text-sm text-[var(--muted)]">{tearNote}</p>}
      {adding && canAdd && <AddLimit start={adding} pathway={pathway} today={today} onAdd={add} onClose={() => setAdding(null)} />}
    </div>
  );
}

function Row({ limit, pathway, today, readOnly, onChange }: { limit: PathwayLimit } & Parameters<typeof LimitsSection>[0]) {
  const ended = isEnded(limit, today);
  const name = limitName(limit);
  const when = ended
    ? `${limit.until === today ? 'Ends today' : `Ended ${formatDateDMY(limit.until!)}`}${weekOf(pathway, limit.until!)}`
    : `${untilText(limit).replace(/^u/, 'U')}${limit.until ? weekOf(pathway, limit.until) : ''}`;
  return (
    <li data-testid="limit" data-ended={ended ? 'true' : undefined} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 ${ended ? 'bg-[var(--amber-light)]' : ''}`}>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--ink)]">{name}</span>
        <span className={`block text-caption tabular-nums ${ended ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{when} · {SET_BY_LABEL[limit.setBy]}</span>
      </span>
      {!readOnly && (
        <span className="flex flex-wrap gap-2">
          {limit.setBy === 'protocol' && <Button type="button" aria-label={`Surgeon confirmed: ${name}`} className={goalPill} onClick={() => onChange((p) => confirmLimit(p, limit.id, today))}>Surgeon confirmed</Button>}
          {ended && <Button type="button" aria-label={`Extend 2 weeks: ${name}`} className={goalPill} onClick={() => onChange((p) => extendLimit(p, limit.id, today))}>Extend 2 weeks</Button>}
          <Button type="button" aria-label={`${ended ? 'Lift it' : 'End now'}: ${name}`} className={ended ? goalPillAccent : goalPill} onClick={() => onChange((p) => liftLimit(p, limit.id, today))}>
            {ended ? 'Lift it' : 'End now'}
          </Button>
        </span>
      )}
    </li>
  );
}

function AddLimit({ start, pathway, today, onAdd, onClose }: { start: Partial<NewLimit>; pathway: PathwayRecord; today: string; onAdd: (n: NewLimit) => string | null; onClose: () => void }) {
  const [kind, setKind] = useState<LimitKind>(start.kind ?? 'weight_bearing');
  const [text, setText] = useState(start.text ?? '');
  /** undefined = not chosen yet, null = until the surgeon reviews. */
  const [until, setUntil] = useState<string | null | undefined>(start.until);
  const [setBy, setSetBy] = useState<LimitSetBy>(start.setBy ?? 'surgeon');
  const [error, setError] = useState('');

  function save() {
    const err = onAdd({ kind, text, setBy, ...(until ? { until } : {}) });
    if (err) setError(err);
    else onClose();
  }
  const label = 'mb-1.5 text-sm font-semibold text-[var(--ink)]';
  return (
    <div data-testid="add-limit-form" className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-3">
      <div role="group" aria-label="Kind of limit" className="flex flex-wrap gap-2">
        {LIMIT_KINDS.map((k) => <Button key={k.kind} type="button" aria-pressed={kind === k.kind} className={goalChoice(kind === k.kind)} onClick={() => setKind(k.kind)}>{k.label}</Button>)}
      </div>
      <input
        aria-label="Limit"
        className={`${assessmentInputCls} !min-h-11 !bg-[var(--surface)]`}
        placeholder={LIMIT_KINDS.find((k) => k.kind === kind)!.placeholder}
        maxLength={120}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div>
        <p className={label}>Until</p>
        <div role="group" aria-label="Until" className="flex flex-wrap gap-2">
          {untilOptions(pathway, today).map((o) => <Button key={o.until} type="button" aria-pressed={until === o.until} className={goalChoice(until === o.until)} onClick={() => setUntil(o.until)}>{o.label}</Button>)}
          <Button type="button" aria-pressed={until === null} className={goalChoice(until === null)} onClick={() => setUntil(null)}>Surgeon review</Button>
        </div>
        <label className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
          or on a date
          <input
            type="date"
            aria-label="End date"
            min={addDays(today, 1)}
            value={until ?? ''}
            onChange={(e) => setUntil(e.target.value || undefined)}
            className={`${assessmentInputCls} !min-h-11 !w-44 !bg-[var(--surface)]`}
          />
        </label>
      </div>
      <div>
        <p className={label}>Set by</p>
        <div role="group" aria-label="Set by" className="flex flex-wrap gap-2">
          {(['surgeon', 'clinic', ...(start.setBy === 'protocol' ? ['protocol' as const] : [])] as const).map((s) => <Button key={s} type="button" aria-pressed={setBy === s} className={goalChoice(setBy === s)} onClick={() => setSetBy(s)}>{SET_BY_LABEL[s]}</Button>)}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-[var(--rust-text)]">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" data-testid="save-limit" disabled={!text.trim() || until === undefined} className={goalPillPrimary} onClick={save}>Add limit</Button>
        <Button type="button" className={goalPill} onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
