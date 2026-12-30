import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { btnPrimary, btnSecondary, Field, inputCls, LoadingRows, Pill, pillSmDanger, pillSmNeutral, RupeeInput, SheetDialog } from '@/components/ui';
import { clinicTimezone } from '@/domain/clinicRegion';
import { formatAppointmentWhen } from '@/domain/appointmentWhen';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';
import { paymentLines, type PaymentLine } from '@/domain/paymentLines';
import { paymentMethodLabel, paymentMethodOptions, paymentReferenceField } from '@/domain/paymentMethods';
import type { PatientAdvance, PaymentChange, PaymentMethod, PaymentSnapshot, UUID } from '@/domain/types';
import { db } from '@/lib/db';
import { toFriendlyMessage } from '@/lib/errors';
import { useToday } from '@/lib/useToday';
import { refundedPaise } from '@/services/advanceService';
import { paymentChangeService, type MoneyDetails } from '@/services/paymentChangeService';
import { usePaymentHistory } from './usePaymentHistory';

/** The payments of one visit (with the rest of its bill), or one patient's advances. */
export type PaymentsOf = { visitId: UUID } | { patientId: UUID };

type Act = 'correct' | 'move' | 'refund' | 'remove';
interface Doing {
  act: Act;
  title: string;
  ids: UUID[];
  /** The stored amount: what the server checks against. Negative when a refund is taken out. */
  seenPaise: Paise;
  start: MoneyDetails;
  maxPaise?: Paise;
  amountLocked?: boolean;
  note?: ReactNode;
  visitId?: UUID;
  advance?: PatientAdvance;
}

const ACTION_WORD: Record<Act, string> = { correct: 'Save correction', move: 'Move payment', refund: 'Record refund', remove: 'Remove' };

/**
 * Everything taken on a visit or as an advance, what was done about it since, and the ways to put a mistake right.
 * Admin and front desk only (the server checks it too).
 */
export function PaymentsSheet({ of, patientName, onClose }: { of: PaymentsOf; patientName: string; onClose: () => void }) {
  const clinic = useClinic();
  const [doing, setDoing] = useState<Doing | null>(null);
  const visitId = 'visitId' in of ? of.visitId : undefined;
  const advancesOf = 'patientId' in of ? of.patientId : undefined;

  const data = useLiveQuery(async () => {
    if (advancesOf) {
      const all = await db.patient_advances.where('patientId').equals(advancesOf).filter((a) => a.clinicId === clinic.id && !a.deleted).toArray();
      const used = new Map<UUID, Paise>();
      for (const p of await db.payments.where('advanceId').anyOf(all.map((a) => a.id)).toArray())
        used.set(p.advanceId!, (used.get(p.advanceId!) ?? 0) + p.amountPaise);
      return { visits: [], payments: [], advances: all, used, patientId: advancesOf };
    }
    const visit = await db.visits.get(visitId!);
    if (!visit) return null;
    const visits = visit.invoiceId
      ? await db.visits.where('invoiceId').equals(visit.invoiceId).filter((v) => !v.deleted).toArray()
      : [visit];
    const payments = await db.payments.where('visitId').anyOf(visits.map((v) => v.id)).toArray();
    return { visits, payments, advances: [], used: new Map<UUID, Paise>(), patientId: visit.patientId };
  }, [clinic.id, visitId, advancesOf]);

  const visitIds = useMemo(() => (data?.visits ?? []).map((v) => v.id), [data]);
  const history = usePaymentHistory(data ? (advancesOf ? { patientId: advancesOf } : { visitIds }) : null);
  const lines = useMemo(() => paymentLines(data?.payments ?? []), [data]);
  const billed = (data?.visits ?? []).reduce((n, v) => n + v.actualBillPaise, 0);
  const collected = (data?.payments ?? []).reduce((n, p) => n + p.amountPaise, 0);
  const method = (m: PaymentMethod) => paymentMethodLabel(m, clinic);

  if (doing) {
    return (
      <ChangeForm
        doing={doing}
        patientId={data?.patientId ?? ''}
        onBack={() => setDoing(null)}
        onDone={() => {
          setDoing(null);
          history.reload();
        }}
      />
    );
  }

  const dueAfterRefund = (
    <p>The amount you give back will show as due again. If the patient no longer has to pay it, lower the bill too.</p>
  );

  const lineActions = (l: PaymentLine) => {
    const seen = { ids: l.ids, seenPaise: l.amountPaise, start: { amountPaise: l.amountPaise, method: l.method, date: l.receivedDate, notes: l.notes ?? '' } };
    if (l.fromAdvance)
      return (
        <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...seen, act: 'remove', title: 'Put back on the advance', note: <p>The {formatAmount(l.amountPaise)} goes back on the patient's advance, and the visit is due again.</p> })}>
          Put back on advance
        </button>
      );
    const left = l.amountPaise - l.refundedPaise;
    const over = Math.max(0, collected - billed);
    const several = l.ids.length > 1;
    return (
      <>
        <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...seen, act: 'correct', title: 'Correct payment', amountLocked: several, note: several ? <p>This payment covers {l.ids.length} visits, so its amount can't be edited here. To change the amount, remove it and take it again.</p> : undefined })}>
          Correct
        </button>
        {!several && l.refundedPaise === 0 && (
          <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...seen, act: 'move', title: 'Move to another visit', visitId: l.visitIds[0] })}>
            Move
          </button>
        )}
        {left > 0 && (
          <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...seen, act: 'refund', title: 'Refund', maxPaise: left, start: { ...seen.start, amountPaise: over > 0 ? Math.min(over, left) : left, date: '', notes: '' }, note: over > 0 ? undefined : dueAfterRefund })}>
            Refund
          </button>
        )}
        {l.refundedPaise === 0 && (
          <button type="button" className={pillSmDanger} onClick={() => setDoing({ ...seen, act: 'remove', title: 'Remove payment', note: <p>Only for a payment that was never received. If the money came in and went back, use Refund.</p> })}>
            Remove
          </button>
        )}
      </>
    );
  };

  const deposits = (data?.advances ?? []).filter((a) => !a.refundOf).sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));

  return (
    <SheetDialog
      open
      title={advancesOf ? 'Advances' : 'Payments'}
      onClose={onClose}
      footer={<button type="button" className={btnSecondary} onClick={onClose}>Close</button>}
    >
      <div className="space-y-4 text-sm text-[var(--ink)]">
        <p className="text-[var(--muted)]">
          {patientName}
          {data && !advancesOf && (
            <>
              {' '}· {formatAmount(billed)} billed · {formatAmount(collected)} collected
              {data.visits.length > 1 && ` · ${data.visits.length} visits on one bill`}
            </>
          )}
        </p>
        {data === undefined && <LoadingRows />}
        {data && !advancesOf && lines.length === 0 && <p className="text-[var(--muted)]">No payment on this visit now.</p>}
        {data && advancesOf && deposits.length === 0 && <p className="text-[var(--muted)]">No advance on file now.</p>}
        <ul className="space-y-3">
          {lines.map((l) => (
            <Entry
              key={l.key}
              amountPaise={l.amountPaise}
              words={`${l.fromAdvance ? 'From advance' : method(l.method)} · ${formatDateDMY(l.receivedDate)}${l.ids.length > 1 ? ` · across ${l.ids.length} visits` : ''}`}
              notes={l.fromAdvance ? null : l.notes}
              actions={lineActions(l)}
            >
              {l.refunds.map((r) => (
                <RefundRow
                  key={r.ids[0]}
                  words={`${method(r.method)} · ${formatDateDMY(r.receivedDate)}`}
                  amountPaise={r.amountPaise}
                  onRemove={() =>
                    setDoing({
                      act: 'remove', title: 'Remove refund', ids: r.ids, seenPaise: -r.amountPaise,
                      start: { amountPaise: r.amountPaise, method: r.method, date: r.receivedDate, notes: r.notes ?? '' },
                      note: <p>Only for a refund that did not happen.</p>,
                    })
                  }
                />
              ))}
            </Entry>
          ))}
          {deposits.map((a) => {
            const used = data?.used.get(a.id) ?? 0;
            const back = refundedPaise(a.id, data?.advances ?? []);
            const left = a.amountPaise - used - back;
            const base = { ids: [a.id], seenPaise: a.amountPaise, advance: a, start: { amountPaise: a.amountPaise, method: a.method, date: a.receivedDate, notes: a.notes ?? '' } };
            return (
              <Entry
                key={a.id}
                amountPaise={a.amountPaise}
                words={`${method(a.method)} · ${formatDateDMY(a.receivedDate)} · ${formatAmount(used)} used · ${formatAmount(left)} left`}
                notes={a.notes}
                actions={
                  <>
                    <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...base, act: 'correct', title: 'Correct advance' })}>Correct</button>
                    {left > 0 && (
                      <button type="button" className={pillSmNeutral} onClick={() => setDoing({ ...base, act: 'refund', title: 'Refund advance', maxPaise: left, start: { ...base.start, amountPaise: left, date: '', notes: '' } })}>Refund</button>
                    )}
                    {used + back === 0 && (
                      <button type="button" className={pillSmDanger} onClick={() => setDoing({ ...base, act: 'remove', title: 'Remove advance', note: <p>Only for an advance that was never received. If the money came in and went back, use Refund.</p> })}>Remove</button>
                    )}
                  </>
                }
              >
                {(data?.advances ?? []).filter((r) => r.refundOf === a.id).map((r) => (
                  <RefundRow key={r.id} words={`${method(r.method)} · ${formatDateDMY(r.receivedDate)}`} amountPaise={-r.amountPaise} />
                ))}
              </Entry>
            );
          })}
        </ul>
        <History entries={history.entries} failed={history.failed} timeZone={clinicTimezone(clinic)} method={method} />
      </div>
    </SheetDialog>
  );
}

function Entry({ amountPaise, words, notes, actions, children }: { amountPaise: Paise; words: string; notes: string | null; actions: ReactNode; children?: ReactNode }) {
  return (
    <li className="rounded-lg border border-[var(--border)] p-3">
      <div className="font-num font-semibold">{formatAmount(amountPaise)}</div>
      <div className="text-xs text-[var(--muted)]">{words}</div>
      {notes && <div className="mt-0.5 break-words text-xs text-[var(--muted)]">{notes}</div>}
      {children}
      <div className="mt-2 flex flex-wrap gap-2">{actions}</div>
    </li>
  );
}

function RefundRow({ words, amountPaise, onRemove }: { words: string; amountPaise: Paise; onRemove?: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <Pill tone="rust">Refunded {formatAmount(amountPaise)}</Pill>
      <span className="text-[var(--muted)]">{words}</span>
      {onRemove && <button type="button" className={pillSmNeutral} onClick={onRemove}>Remove refund</button>}
    </div>
  );
}

const KIND_WORD: Record<PaymentChange['kind'], string> = { corrected: 'Corrected', moved: 'Moved', removed: 'Removed', refunded: 'Refunded' };

function History({ entries, failed, timeZone, method }: { entries: PaymentChange[] | undefined; failed: boolean; timeZone: string; method: (m: PaymentMethod) => string }) {
  // One act on a payment spread over several visits is several rows with one request id.
  const acts = useMemo(() => {
    const byRequest = new Map<UUID, PaymentChange[]>();
    for (const e of entries ?? []) byRequest.set(e.requestId, [...(byRequest.get(e.requestId) ?? []), e]);
    return [...byRequest.values()];
  }, [entries]);
  if (failed) return <p className="text-xs text-[var(--muted)]">Past changes show when you are online.</p>;
  if (acts.length === 0) return null;
  const total = (rows: PaymentChange[], side: 'before' | 'after') => rows.reduce((n, r) => n + (r[side]?.amountPaise ?? 0), 0);
  const say = (rows: PaymentChange[], side: 'before' | 'after') => {
    const s = rows[0]![side] as PaymentSnapshot;
    return [formatAmount(Math.abs(total(rows, side))), method(s.method), formatDateDMY(s.receivedDate), s.notes].filter(Boolean).join(', ');
  };
  return (
    <section aria-label="Changes" className="space-y-2 border-t border-[var(--border)] pt-3">
      <h3 className="text-xs font-semibold text-[var(--muted)]">Changes</h3>
      <ul className="space-y-2 text-xs">
        {acts.map((rows) => {
          const e = rows[0]!;
          return (
            <li key={e.requestId}>
              <span className="font-medium">
                {e.kind === 'removed' && e.before.refund ? 'Refund removed' : e.kind === 'removed' && e.before.advance ? 'Put back on advance' : KIND_WORD[e.kind]}
              </span>{' '}
              {e.kind === 'refunded' ? say(rows, 'after') : say(rows, 'before')}
              {e.kind === 'corrected' && <> to {say(rows, 'after')}</>}
              {e.kind === 'moved' && e.before.visitDate && e.after?.visitDate && <> from the visit on {formatDateDMY(e.before.visitDate)} to the visit on {formatDateDMY(e.after.visitDate)}</>}
              <div className="break-words text-[var(--muted)]">
                {e.reason} · {e.byName ?? 'Staff'}, {formatAppointmentWhen(e.at, timeZone)}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ChangeForm({ doing, patientId, onBack, onDone }: { doing: Doing; patientId: UUID; onBack: () => void; onDone: () => void }) {
  const clinic = useClinic();
  const today = useToday();
  const { act, start, advance } = doing;
  // The same id for every try of this change, so a lost answer can't do it twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState<Paise | null>(start.amountPaise);
  const [method, setMethod] = useState<PaymentMethod>(start.method);
  const [date, setDate] = useState(start.date || today);
  const [notes, setNotes] = useState(start.notes);
  const [reason, setReason] = useState('');
  const [toVisit, setToVisit] = useState<UUID | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const methods = paymentMethodOptions(clinic);
  const options = methods.some((m) => m.value === method) ? methods : [...methods, { value: method, label: paymentMethodLabel(method, clinic) }];
  const field = paymentReferenceField(method);
  const editsMoney = act === 'correct' || act === 'refund';
  const unchanged = act === 'correct' && amount === start.amountPaise && method === start.method && date === start.date && notes.trim() === start.notes.trim();
  const ready = Boolean(reason.trim()) && !unchanged && (!editsMoney || (amount != null && amount > 0)) && (act !== 'move' || toVisit !== null);

  async function save() {
    if (act === 'refund' && doing.maxPaise != null && amount! > doing.maxPaise) {
      setError(`Up to ${formatAmount(doing.maxPaise)} can be refunded.`);
      return;
    }
    setBusy(true);
    setError(null);
    const to: MoneyDetails = { amountPaise: amount ?? 0, method, date, notes: field ? notes : '' };
    const seen = { ids: doing.ids, amountPaise: doing.seenPaise };
    try {
      if (advance) await paymentChangeService.changeAdvance(requestId, advance, act as 'correct' | 'remove' | 'refund', act === 'remove' ? null : to, reason);
      else if (act === 'correct') await paymentChangeService.correct(requestId, seen, to, reason);
      else if (act === 'refund') await paymentChangeService.refund(requestId, seen, to, reason);
      else if (act === 'move') await paymentChangeService.move(requestId, seen, toVisit!, reason);
      else await paymentChangeService.remove(requestId, seen, reason);
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title={doing.title}
      onClose={onBack}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onBack} disabled={busy}>Back</button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy || !ready}>{busy ? 'Saving…' : ACTION_WORD[act]}</button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-[var(--ink)]">
        {!editsMoney && (
          <p className="font-medium">
            {formatAmount(start.amountPaise)} · {paymentMethodLabel(start.method, clinic)} · {formatDateDMY(start.date)}
          </p>
        )}
        {doing.note && <div className="text-[var(--muted)]">{doing.note}</div>}
        {editsMoney && (
          <>
            <Field label={act === 'refund' ? 'Amount given back' : 'Amount received'} hint={act === 'refund' ? `Up to ${formatAmount(doing.maxPaise!)}` : undefined}>
              <RupeeInput valuePaise={amount} onChange={setAmount} disabled={doing.amountLocked} />
            </Field>
            <Field label={act === 'refund' ? 'Given back by' : 'Method'}>
              <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {options.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </Field>
            {field && (
              <Field label={field.label}>
                <input className={inputCls} placeholder={field.placeholder} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            )}
            <Field label={act === 'refund' ? 'Date given back' : 'Date received'}>
              <input type="date" className={inputCls} max={today} value={date} onChange={(e) => setDate(e.target.value || today)} />
            </Field>
          </>
        )}
        {act === 'move' && <VisitPicker amountPaise={start.amountPaise} exceptVisitId={doing.visitId!} patientId={patientId} value={toVisit} onChange={setToVisit} />}
        <Field label="Reason (kept on the record)">
          <textarea className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={act === 'refund' ? 'e.g. Treatment stopped early' : 'e.g. Wrong method entered'} />
        </Field>
      </div>
    </SheetDialog>
  );
}

/** How many visits the picker lists before asking for a name. */
const VISITS_SHOWN = 8;

function VisitPicker({ amountPaise, exceptVisitId, patientId, value, onChange }: { amountPaise: Paise; exceptVisitId: UUID; patientId: UUID; value: UUID | null; onChange: (id: UUID | null) => void }) {
  const clinic = useClinic();
  const [query, setQuery] = useState('');
  const owing = useLiveQuery(() => paymentChangeService.visitsOwing(clinic.id, amountPaise, exceptVisitId, patientId), [clinic.id, amountPaise, exceptVisitId, patientId]);
  const q = query.trim().toLowerCase();
  // This patient's own visits first; another patient's only once their name or ID is typed.
  const matches = (owing ?? []).filter((o) => (q ? o.patientName.toLowerCase().includes(q) || o.mrno.toLowerCase().includes(q) : o.visit.patientId === patientId));
  const shown = matches.slice(0, VISITS_SHOWN);
  // A visit that is no longer listed must not stay chosen out of sight.
  const gone = value !== null && !shown.some((o) => o.visit.id === value);
  useEffect(() => {
    if (gone) onChange(null);
  }, [gone, onChange]);
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-medium text-[var(--muted)]">Visit it was for (owes at least {formatAmount(amountPaise)})</legend>
      <input className={inputCls} aria-label="Find another patient" placeholder="Another patient? Type a name or ID" value={query} onChange={(e) => setQuery(e.target.value)} />
      {owing === undefined && <LoadingRows rows={2} />}
      {owing && shown.length === 0 && (
        <p className="text-xs text-[var(--muted)]">{q ? 'No visit with that much due for this name.' : 'This patient has no other visit with that much due.'}</p>
      )}
      {shown.map((o) => (
        <label key={o.visit.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-[var(--border)] px-3 py-2">
          <input type="radio" name="to-visit" checked={value === o.visit.id} onChange={() => onChange(o.visit.id)} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{o.patientName} · {o.mrno}</span>
            <span className="text-xs text-[var(--muted)]">{formatDateDMY(o.visit.visitDate)} · {formatAmount(o.duePaise)} due</span>
          </span>
        </label>
      ))}
      {matches.length > shown.length && <p className="text-xs text-[var(--muted)]">{matches.length - shown.length} more. Type more of the name to narrow it down.</p>}
    </fieldset>
  );
}
