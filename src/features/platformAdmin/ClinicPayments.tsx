import { useEffect, useRef, useState } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, ErrorNote, Field, inputCls, LoadingRows, pillSmAccent, pillSmNeutral, SectionCard, segBtn, segGroup, SheetDialog } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { currencySymbol, formatAmount } from '@/domain/money';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { dayOf } from './clinicStage';
import { platformAdminService, type AdminClinic, type ClinicMoney, type ClinicPayment, type PaidTier, type PaymentQuote, type PayMethod, type PayPeriod } from '@/services/platformAdminService';

const TIERS: PaidTier[] = ['solo', 'clinic', 'clinic_plus'];
export const METHODS: Record<PayMethod, string> = { upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card', cash: 'Cash', waived: 'Waived', credit: 'Credit only' };
const each = (paise: number, period: PayPeriod) => `${formatAmount(paise)} a ${period}`;
const WHY: Record<NonNullable<PaymentQuote['why']>, string> = {
  list: 'Current list price', request: 'List price on the day they requested it', launch: 'Launch price, kept by renewing on time', agreed: 'Their agreed price',
  notice: 'New price, after your notice', cheaper: 'Current list price, lower than before', late: 'Renewed late, so the current list price',
};
const HOLD: Record<NonNullable<PaymentQuote['hold']>, string> = {
  currency: 'This clinic does not use rupees. Enter the agreed price.', creator: 'It is not known who created this clinic, so half price may apply. Enter the price.',
  yearly_ended: 'The yearly launch price has ended. Enter the agreed price.', no_price: 'This plan has no list price. Enter the agreed price.',
};
const whole = (s: string) => (/^\d{1,8}$/.test(s.trim()) ? Number(s) * 100 : null);
const rupees = (paise: number) => String(Math.round(paise / 100));

function RecordPayment({ clinic, money, onClose, onSaved }: { clinic: AdminClinic; money: ClinicMoney; onClose: () => void; onSaved: () => Promise<void> }) {
  const asked = clinic.requests.find((r) => r.tier !== 'lite');
  const [tier, setTier] = useState<PaidTier>((asked?.tier as PaidTier | undefined) ?? money.agreed?.tier ?? (clinic.tier === 'lite' ? 'solo' : clinic.tier));
  const [period, setPeriod] = useState<PayPeriod>(asked?.billing === 'monthly' ? 'month' : asked?.billing === 'yearly' ? 'year' : (money.agreed?.period ?? 'year'));
  const [paidOn, setPaidOn] = useState(money.today);
  const [method, setMethod] = useState<PayMethod>('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState(clinic.contactEmail !== null);
  const [quote, setQuote] = useState<PaymentQuote | null>(null);
  // Null: as worked out. Typed values stay until the plan, the period or the day changes.
  const [typedPrice, setTypedPrice] = useState<string | null>(null);
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useRef(crypto.randomUUID());

  useEffect(() => {
    let gone = false;
    setQuote(null);
    setTypedPrice(null);
    setTypedAmount(null);
    if (!paidOn) return;
    platformAdminService.paymentQuote(clinic.id, tier, period, paidOn).then(
      (q) => {
        if (gone) return;
        setQuote(q);
        setError(null);
        if (q.pricePaise !== null && q.creditPaise >= q.pricePaise) setMethod('credit');
        else setMethod((m) => (m === 'credit' ? 'upi' : m));
      },
      (e) => !gone && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      gone = true;
    };
  }, [clinic.id, tier, period, paidOn]);

  const priceText = typedPrice ?? (quote?.pricePaise ? rupees(quote.pricePaise) : '');
  const price = whole(priceText);
  const free = method === 'waived' || method === 'credit';
  const due = price === null || !quote ? null : Math.max(price - quote.creditPaise, 0);
  const amountText = free ? '0' : (typedAmount ?? (due === null ? '' : rupees(due)));
  const amount = whole(amountText);
  const used = !quote || price === null || amount === null || method === 'waived' ? 0 : Math.min(quote.creditPaise, Math.max(price - amount, 0));
  const short = price === null || amount === null || free ? 0 : price - amount - used;

  async function save() {
    if (busy || !quote) return;
    if (!price) return setError('Enter the price in whole rupees.');
    if (amount === null || (amount === 0) !== free) return setError(free ? 'Enter the amount received.' : 'Enter the amount received. If no money came in, choose Waived or Credit only.');
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.recordPayment(clinic.id, { id: id.current, tier, period, pricePaise: price, amountPaise: amount, creditPaise: quote.creditPaise, method, paidOn, reference: free ? '' : reference.trim(), note: note.trim(), receipt });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      wide
      title={`Record payment: ${clinic.name}`}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !quote} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Record payment'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Plan" className={segGroup}>
            {TIERS.map((t) => (
              <button key={t} type="button" aria-pressed={tier === t} className={segBtn(tier === t)} onClick={() => setTier(t)}>
                {PLAN_TIER_LABELS[t]}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Period" className={segGroup}>
            {(['year', 'month'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={period === p} className={segBtn(period === p)} onClick={() => setPeriod(p)}>
                {p === 'year' ? 'Yearly' : 'Monthly'}
              </button>
            ))}
          </div>
        </div>
        <div role="status" className="min-h-28 space-y-1 rounded-xl bg-[var(--paper)] px-4 py-3 text-sm text-[var(--ink)]">
          {!quote ? (
            <p className="text-[var(--muted)]">Working out the price…</p>
          ) : (
            <>
              <p className="font-semibold">
                {PLAN_TIER_LABELS[tier]} until {formatDateDMY(quote.validUntil)}
                {quote.renewal && `, continuing from ${formatDateDMY(quote.startsOn)}`}
              </p>
              <p className="text-[var(--muted)]">
                {quote.hold ? HOLD[quote.hold] : typedPrice !== null && price !== quote.pricePaise ? `You changed the price. ${quote.why ? WHY[quote.why] : 'Worked out'}: ${formatAmount(quote.pricePaise!)}` : quote.why && WHY[quote.why]}
                {!quote.hold && quote.launch && quote.why !== 'launch' && (price ?? 0) <= (quote.pricePaise ?? 0) && '. This is the launch price: they keep it while they renew on time'}
              </p>
              {quote.creditPaise > 0 && (
                <p>
                  Credit: {formatAmount(quote.creditPaise)}. Used now: {formatAmount(used)}.{quote.creditPaise > used && ` Kept for later: ${formatAmount(quote.creditPaise - used)}.`}
                </p>
              )}
              {method === 'waived' && <p>No charge this time. The agreed price applies from the next payment.</p>}
              {short > 0 && <p className="font-medium text-[var(--amber-strong)]">{formatAmount(short)} less than the price. The next payment is still {price !== null && each(price, period)}.</p>}
              {short < 0 && <p className="font-medium text-[var(--amber-strong)]">{formatAmount(-short)} more than the price.</p>}
            </>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={`Agreed price a ${period} (${currencySymbol()})`}>
            <input type="text" inputMode="numeric" className={inputCls} value={priceText} disabled={!quote} onChange={(e) => setTypedPrice(e.target.value)} />
          </Field>
          <Field label={`Amount received (${currencySymbol()})`}>
            <input type="text" inputMode="numeric" className={inputCls} value={amountText} disabled={!quote || free} onChange={(e) => setTypedAmount(e.target.value)} />
          </Field>
          <Field label="Paid on">
            <input type="date" className={inputCls} max={money.today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="Payment method">
            <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {(Object.keys(METHODS) as PayMethod[]).filter((m) => m !== 'credit' || (quote && price !== null && quote.creditPaise >= price)).map((m) => (
                <option key={m} value={m}>
                  {METHODS[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reference number">
            <input type="text" className={inputCls} value={reference} disabled={free} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field label="Internal note">
            <input type="text" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {clinic.contactEmail ? (
          <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--teal)]" checked={receipt} onChange={(e) => setReceipt(e.target.checked)} />
            <span className="min-w-0 break-words">Email a receipt to {clinic.contactEmail}</span>
          </label>
        ) : (
          <p className="text-xs text-[var(--muted)]">No confirmed email, so no receipt can be sent.</p>
        )}
      </div>
    </SheetDialog>
  );
}

function paymentLine(p: ClinicPayment): string {
  const how = p.method === 'waived' ? 'Waived' : p.method === 'credit' ? `${formatAmount(p.creditPaise)} credit` : `${formatAmount(p.amountPaise)} by ${METHODS[p.method]}${p.creditPaise ? ` and ${formatAmount(p.creditPaise)} credit` : ''}`;
  return `${how} · ${PLAN_TIER_LABELS[p.tier]}${p.period ? `, 1 ${p.period}` : ''}`;
}

/** A clinic's agreed price, credit and payments. `money` null while loading. */
export function ClinicPayments({ clinic, money, onChanged }: { clinic: AdminClinic; money: ClinicMoney | null; onChanged: () => Promise<void> }) {
  const [recording, setRecording] = useState(false);
  const [undoing, setUndoing] = useState<ClinicPayment | null>(null);
  const [noticing, setNoticing] = useState(false);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(run: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await run();
      await onChanged();
      setUndoing(null);
      setReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const agreed = money?.agreed;
  const renewal = money?.renewal;
  const due = money?.noticeDue;
  const sent = money?.notices[0];
  return (
    <SectionCard
      title="Payments"
      action={
        <button type="button" className={pillSmAccent} disabled={!money || busy || money.payments.some((p) => p.checking)} onClick={() => setRecording(true)}>
          Record payment
        </button>
      }
    >
      {!money ? (
        <LoadingRows rows={2} />
      ) : (
        <div className="space-y-4">
          {!undoing && <ErrorNote message={error} />}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-[var(--muted)]">Agreed price</dt>
              <dd className="text-sm font-semibold text-[var(--ink)]">{agreed ? each(agreed.pricePaise, agreed.period) : 'Set at the first payment'}</dd>
              {agreed && <dd className="text-xs text-[var(--muted)]">{agreed.launch ? 'Launch price' : `Since ${formatDateDMY(agreed.since)}`}</dd>}
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Next renewal</dt>
              <dd className="text-sm font-semibold text-[var(--ink)]">{!agreed || !renewal || !clinic.paidUntil ? 'None' : renewal.pricePaise === null ? 'Enter a price' : renewal.pricePaise <= renewal.creditPaise ? 'Covered by credit' : formatAmount(renewal.pricePaise - renewal.creditPaise)}</dd>
              {agreed && renewal && clinic.paidUntil && <dd className="text-xs text-[var(--muted)]">{renewal.why === 'late' || !renewal.renewal ? `Ended ${formatDateDMY(clinic.paidUntil)}` : `Due ${formatDateDMY(clinic.paidUntil)}`}</dd>}
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Credit</dt>
              <dd className="text-sm font-semibold text-[var(--ink)]">{money.creditPaise ? formatAmount(money.creditPaise) : 'None'}</dd>
              {money.creditPaise > 0 && <dd className="text-xs text-[var(--muted)]">Comes off the next payment</dd>}
            </div>
          </dl>
          {agreed && money.payLink && clinic.paidUntil && (
            <div className="flex flex-wrap items-center gap-2">
              <a href={`/pay/${money.payLink}`} target="_blank" rel="noopener noreferrer" className={pillSmNeutral}>
                Renewal page
              </a>
              <button type="button" className={pillSmNeutral} onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/pay/${money.payLink}`).then(() => setCopied(true), () => {})}>
                {copied ? 'Link copied' : 'Copy renewal link'}
              </button>
              <span className="text-xs text-[var(--muted)]">Asks for payment from {agreed.period === 'month' ? 7 : 30} days before the end</span>
            </div>
          )}
          {due && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--amber-light)] px-3 py-2 text-sm text-[var(--amber-strong)]">
              <p>
                The list price is going up to {each(due.newPaise, due.period)}. This clinic keeps {formatAmount(due.oldPaise)} until you give 30 days’ notice.
              </p>
              <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => setNoticing(true)}>
                Send notice
              </button>
            </div>
          )}
          {!due && sent && (
            <p className="text-xs text-[var(--muted)]">
              Price notice, {formatAmount(sent.oldPaise)} to {formatAmount(sent.newPaise)}: {sent.emailedAt ? `emailed ${formatDateDMY(dayOf(sent.emailedAt))}, for renewals from ${formatDateDMY(sent.from)}` : sent.attempts > 0 ? 'not delivered yet, trying again' : 'being sent'}
            </p>
          )}
          {money.payments.length > 0 && (
            <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] text-sm">
              {money.payments.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className={`break-words ${p.undone ? 'text-[var(--muted)] line-through' : 'font-medium text-[var(--ink)]'}`}>{paymentLine(p)}</p>
                    <p className="text-xs break-words text-[var(--muted)]">
                      {[
                        `Paid ${formatDateDMY(p.paidOn)}`, p.reference && `Ref ${p.reference}`,
                        p.undone ? `Undone: ${p.undone}` : p.creditedPaise !== null ? `Ended early${p.creditedPaise ? `, ${formatAmount(p.creditedPaise)} became credit` : ''}` : `Until ${formatDateDMY(p.validUntil)}`, p.note, p.checking && 'Not checked yet', p.receipt === 'sent' && 'Receipt emailed', p.receipt === 'waiting' && 'Receipt not sent yet',
                      ].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {p.canUndo && (
                    <button type="button" className={`${pillSmNeutral} shrink-0`} disabled={busy} onClick={() => setUndoing(p)}>
                      Undo
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {recording && money && (
        <RecordPayment
          clinic={clinic}
          money={money}
          onClose={() => setRecording(false)}
          onSaved={async () => {
            await onChanged();
            setRecording(false);
          }}
        />
      )}
      {undoing && (
        <SheetDialog
          open
          title="Undo this payment?"
          onClose={() => {
            setUndoing(null);
            setError(null);
          }}
          busy={busy}
          error={error}
          footer={
            <>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => { setUndoing(null); setError(null); }}>
                Keep payment
              </button>
              <button type="button" className={btnPrimary} disabled={busy || !reason.trim()} onClick={() => void act(() => platformAdminService.undoPayment(undoing.id, reason.trim()))}>
                {busy ? 'Undoing…' : 'Undo payment'}
              </button>
            </>
          }
        >
          <div className="space-y-4 text-sm text-[var(--ink)]">
            <p className="font-semibold">{paymentLine(undoing)}</p>
            <p>The plan, end date, credit and agreed price go back to what they were before this payment. No money is moved: if you refund it, send it yourself.</p>
            <Field label="Reason">
              <input type="text" className={inputCls} value={reason} placeholder="Refunded, or entered by mistake" onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
        </SheetDialog>
      )}
      <ConfirmDialog
        open={noticing}
        title="Send the price notice?"
        message={due ? `${clinic.contactEmail ?? 'The main contact'} gets an email: ${each(due.oldPaise, due.period)} becomes ${each(due.newPaise, due.period)} from the first renewal on or after ${formatDateDMY(due.from)}.` : ''}
        confirmLabel="Send notice"
        onCancel={() => setNoticing(false)}
        onConfirm={() => {
          setNoticing(false);
          if (due) void act(() => platformAdminService.sendPriceNotices({ [clinic.id]: due.newPaise }));
        }}
      />
    </SectionCard>
  );
}
