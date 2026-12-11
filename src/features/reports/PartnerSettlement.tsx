import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, reportService, settlementService } from '@/services';
import { partnerName } from '@/domain/paymentMethods';
import { useClinic } from '@/app/clinicContext';
import { formatAmount } from '@/domain/money';
import type { Paise } from '@/domain/money';
import { monthName, formatDateDM, type FyMonth } from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels, type SettlementPayment } from '@/domain/types';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';
import { partnerCutLabel } from '@/domain/split';
import { settlementBalance, type SettlementBalance } from '@/domain/partnerSettlement';
import { btnPrimary, btnSecondary, inputCls, Field, RupeeInput, SectionCard, ErrorNote } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';

/** The partner settlement for one month, across every place (payments are recorded per month, not per place). */
export function PartnerSettlementPanel({ month }: { month: FyMonth }) {
  const clinic = useClinic();
  const labels = clinicShareLabels(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);
  const clinicDepts = clinicDepartments(clinic);
  const multiPlace = clinicDepts.length > 1;
  const report = useLiveQuery(() => reportService.monthly(clinic.id, month), [clinic.id, month.year, month.month]);
  const collection = useLiveQuery(
    () => dashboardService.monthlyCollection(clinic.id, month),
    [clinic.id, month.year, month.month]
  );
  const partnerByPlace = useLiveQuery(
    async () =>
      partnerSplit && multiPlace
        ? Promise.all(
            clinicDepts.map(async (d) => ({
              place: d,
              partnerSharePaise: (await reportService.monthly(clinic.id, month, d)).total.partnerSharePaise,
            }))
          )
        : null,
    [clinic.id, month.year, month.month, partnerSplit, multiPlace, clinicDepts.join()]
  );
  // A 0% TDS rate leaves the split in place, but with nothing withheld "Post-Tax" no longer describes the figure.
  const showPostTax = partnerSplit && (report?.total.tdsPaise ?? 0) > 0;
  if (!partnerSplit) return null;
  return (
    <SettlementCard
      clinicId={clinic.id}
      month={month}
      balance={
        report && collection
          ? settlementBalance({
              partnerCollects: Boolean(clinic.partnerCollects),
              totalPartnerSharePaise: report.total.partnerSharePaise,
              totalPostTaxPaise: report.total.postTaxPaise,
              visits: collection.settlementVisits,
            })
          : null
      }
      partnerCollects={Boolean(clinic.partnerCollects)}
      partnerCollectedPaise={collection?.partnerCollectedPaise ?? 0}
      partnerCollectedVisits={collection?.partnerCollectedVisitCount ?? 0}
      byPlace={
        partnerByPlace?.map((p) => ({
          label: DEPARTMENT_LABELS[p.place],
          partnerSharePaise: p.partnerSharePaise,
          cut: partnerCutLabel(clinic, p.place),
        })) ?? null
      }
      labels={labels}
      showPostTax={showPostTax}
    />
  );
}

/**
 * A partner hospital rarely pays a month's settlement as one lump sum — an
 * advance plus a final tranche is typical, sometimes with an unrelated
 * deduction explained only in a note on that specific payment. Recording
 * one editable amount/date/notes per month (the old model) forced every
 * later tranche to overwrite the one before it, so a clinic reconciling a
 * month with two real payments had nowhere to keep the first one's own
 * date/note once the second was entered. Each tranche is now its own row;
 * "received" for the month is their sum (settlementService.totalReceived).
 */
function SettlementCard({
  clinicId,
  month,
  balance,
  partnerCollects,
  partnerCollectedPaise,
  partnerCollectedVisits,
  labels,
  showPostTax,
  byPlace,
}: {
  clinicId: string;
  month: FyMonth;
  /** Who owes whom this month, from who actually holds each visit's money. Null while it loads. */
  balance: SettlementBalance | null;
  /** The partner collects patients' payments and owes the clinic its share; otherwise the clinic collects and owes the partner theirs. */
  partnerCollects: boolean;
  partnerCollectedPaise: Paise;
  partnerCollectedVisits: number;
  labels: { own: string; partner: string };
  /** At 0% TDS the expected figure is still the clinic's computed share,
   *  just nothing was actually withheld from it — "Post Tax" would overstate
   *  that. */
  showPostTax: boolean;
  /** Each place's partner share this month, when the clinic sees patients in more than one place. */
  byPlace?: { label: string; partnerSharePaise: Paise; cut: string }[] | null;
}) {
  const payments = useLiveQuery(
    () => settlementService.listPayments(clinicId, month.year, month.month),
    [clinicId, month.year, month.month]
  );
  const [editing, setEditing] = useState<SettlementPayment | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalReceivedPaise = (payments ?? []).reduce((sum, p) => sum + p.amountReceivedPaise, 0);
  // Normally partnerCollects decides the direction; visits settled the other way can flip it.
  const clinicPays = balance ? balance.clinicPays : !partnerCollects;
  const crossing = (balance?.crossVisitCount ?? 0) > 0;
  // Receiving: positive variance = they paid more than expected. Paying: what is still to pay.
  const variancePaise =
    payments && balance ? (clinicPays ? balance.duePaise - totalReceivedPaise : totalReceivedPaise - balance.duePaise) : null;
  const partner = partnerName(useClinic());

  async function remove(id: string) {
    setError(null);
    try {
      await settlementService.deletePayment(id);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  return (
    <SectionCard title={`${labels.partner} settlement — ${monthName(month.month)} ${month.year}`}>
      <p className="text-sm text-[var(--muted)]">
        {partnerCollects
          ? `Expected from ${partner} (computed ${showPostTax ? `Post Tax ${labels.own}` : `${labels.own} Share`}):`
          : `${labels.partner} share to pay (computed):`}{' '}
        <span className="font-medium text-[var(--ink)]">
          {balance ? formatAmount(balance.usualPaise) : '—'}
        </span>
      </p>
      {byPlace && byPlace.length > 1 && (
        <p data-testid="settlement-by-place" className="text-xs text-[var(--muted)]">
          All places this month:{' '}
          {byPlace.map((p, i) => (
            <span key={p.label}>
              {i > 0 && ' · '}
              {p.label} <span className="font-num text-[var(--ink)]">{formatAmount(p.partnerSharePaise)}</span> ({p.cut})
            </span>
          ))}
        </p>
      )}
      {partnerCollectedPaise > 0 && (
        <p className="text-sm text-[var(--muted)]">
          Collected by {partner} this month:{' '}
          <span className="font-medium text-[var(--ink)]">{formatAmount(partnerCollectedPaise)}</span> (
          {partnerCollectedVisits} visit{partnerCollectedVisits === 1 ? '' : 's'})
        </p>
      )}
      {balance && crossing && (
        <div data-testid="settlement-net">
          {partnerCollects && (
            <p className="text-sm text-[var(--muted)]">
              Collected at your desk this month:{' '}
              <span className="font-medium text-[var(--ink)]">{formatAmount(balance.crossCollectedPaise)}</span> ({balance.crossVisitCount} visit
              {balance.crossVisitCount === 1 ? '' : 's'})
            </p>
          )}
          <p className="text-sm text-[var(--muted)]">
            Adjustment for {balance.crossVisitCount} visit{balance.crossVisitCount === 1 ? '' : 's'}{' '}
            {partnerCollects ? 'you collected' : `${partner} collected`}:{' '}
            <span className="font-medium text-[var(--ink)]">−{formatAmount(balance.adjustmentPaise)}</span>
          </p>
          <p className="mt-1 text-sm font-medium text-[var(--ink)]">
            {clinicPays ? `Net to pay ${partner}` : `Net due from ${partner}`}: {formatAmount(balance.duePaise)}
          </p>
        </div>
      )}

      {payments && payments.length > 0 && (
        <div className="mt-3 divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
          {payments.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-medium text-[var(--ink)]">
                  {formatAmount(p.amountReceivedPaise)}
                </span>
                {p.receivedDate && (
                  <span className="ml-2 text-[var(--muted)]">{formatDateDM(p.receivedDate)}</span>
                )}
                {p.notes && <span className="ml-2 truncate text-[var(--muted)]">— {p.notes}</span>}
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--teal)] hover:underline"
                  onClick={() => setEditing(p)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--rust)] hover:underline"
                  onClick={() => void remove(p.id)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 text-sm font-medium text-[var(--ink)]">
        {clinicPays ? `Total paid to ${partner}` : 'Total received'}: {formatAmount(totalReceivedPaise as Paise)}
      </p>
      {variancePaise != null && (
        <p
          className={`text-sm font-medium ${variancePaise === 0 ? 'text-[var(--moss)]' : 'text-[var(--rust)]'}`}
        >
          {clinicPays ? 'Still to pay' : 'Variance'}:{' '}
          {!clinicPays && variancePaise >= 0 ? '+' : ''}
          {formatAmount(variancePaise as Paise)}
        </p>
      )}

      <div className="mt-3">
        {adding || editing ? (
          <SettlementPaymentForm
            clinicId={clinicId}
            month={month}
            existing={editing}
            paying={clinicPays}
            onDone={() => {
              setAdding(false);
              setEditing(null);
            }}
          />
        ) : (
          <button type="button" className={btnSecondary} onClick={() => setAdding(true)}>
            + Record a payment
          </button>
        )}
      </div>
      <ErrorNote message={error} />
    </SectionCard>
  );
}

/** Add-or-edit form for one settlement tranche — a separate small component
 *  so its own draft state (amount/date/notes being typed) doesn't leak into
 *  SettlementCard's list-rendering state. */
function SettlementPaymentForm({
  clinicId,
  month,
  existing,
  paying,
  onDone,
}: {
  clinicId: string;
  month: FyMonth;
  existing: SettlementPayment | null;
  /** The clinic pays the partner (it collected the patients' money); otherwise the partner pays the clinic. */
  paying: boolean;
  onDone: () => void;
}) {
  const [amountPaise, setAmountPaise] = useState<Paise | null>(existing?.amountReceivedPaise ?? null);
  const [receivedDate, setReceivedDate] = useState(existing?.receivedDate ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const input = {
        amountReceivedPaise: amountPaise ?? 0,
        receivedDate: receivedDate || null,
        notes: notes || null,
      };
      if (existing) {
        await settlementService.editPayment(existing, input);
      } else {
        await settlementService.addPayment(clinicId, month.year, month.month, input);
      }
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--paper)] p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label={paying ? 'Amount paid' : 'Amount received'}>
          <RupeeInput valuePaise={amountPaise} onChange={setAmountPaise} />
        </Field>
        <Field label={paying ? 'Paid on' : 'Received date'}>
          <input
            type="date"
            className={inputCls}
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
          />
        </Field>
        <Field label="Notes">
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" disabled={busy} className={btnPrimary} onClick={() => void submit()}>
          {existing ? 'Save changes' : 'Add payment'}
        </button>
        <button type="button" className={btnSecondary} onClick={onDone}>
          Cancel
        </button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
