import { useState, type ReactNode } from 'react';
import { Pill, PackageThread, TherapistPill, pillSmAccent, pillSmDue, pillSmOverdue } from '@/components/ui';
import { formatAmount, type Paise } from '@/domain/money';
import { formatDateDM } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { isPackageContinuation, paymentActions, paymentBadge } from '@/domain/paymentState';
import { useVisitColumnPrefs } from '@/app/useVisitColumnPrefs';
import type { PatientProfileBackTarget } from '@/app/router';

import type { VisitCardData, VisitSelectionProps } from './visit/types';
import { treatmentsDisplayText, patientIdentityLine } from './visit/formatters';
import { PatientNameBlock } from './visit/VisitPatientBlock';
import { SharedSplitLine, SharesRing } from './visit/VisitSharedSplit';
import { VisitServicesList, VisitSharesLine, VisitPlacePill, hasServiceDetails } from './visit/VisitServiceDetails';
import { PAYMENT_CHIP, PartnerCollectedPill, PaymentNote, VisitBillLink } from './visit/VisitPaymentDisplay';
import { isFullyPartnerCollected } from '@/domain/paymentMethods';
import { VisitNoteLink, VisitFeedbackLink } from './visit/VisitNotesFeedback';
import { VisitDetailsSheet } from './visit/VisitDetailsSheet';
import { missingVisitDetails } from '@/domain/visitDetails';
import { RowActionsMenu } from './visit/VisitRowActions';
import { VisitTable, VisitColumnPicker } from './visit/VisitTable';
import {
  AssistedVisitRow,
  type AssistedVisitDisplay,
} from '@/features/visits/AssistedVisitList';

// Re-export extracted types and components that other files import from here
export type { VisitCardData, VisitSelectionProps };
export {
  PAYMENT_CHIP,
  treatmentsDisplayText,
  patientIdentityLine,
  VisitNoteLink,
  VisitFeedbackLink,
  VisitColumnPicker,
};

/** Label + value rows for mobile cards — same field order as the optional table columns. */
export function CardDetailRow({
  label,
  children,
  clamp,
}: {
  label: string;
  children: ReactNode;
  clamp?: boolean;
}) {
  return (
    <div className="flex gap-2 text-xs leading-snug">
      <span className="w-[4.75rem] shrink-0 font-medium text-[var(--muted)]">{label}</span>
      <span className={`min-w-0 flex-1 text-[var(--ink)] ${clamp ? 'line-clamp-2' : ''}`}>
        {children}
      </span>
    </div>
  );
}

function VisitCardDetails({ data, onSplit, onAddDetails }: { data: VisitCardData; onSplit?: () => void; onAddDetails?: () => void }) {
  const missing = onAddDetails && data.canEdit && data.canViewNotes ? missingVisitDetails(data) : null;
  const hasSession = Boolean(data.sessionIndex && data.packageTotal);
  const hasDetails =
    data.serviceName ||
    data.therapistName ||
    data.condition ||
    data.treatmentNotes ||
    data.treatmentNames.length > 0 ||
    data.notePreview ||
    data.placeLabel ||
    missing ||
    hasSession;
  if (!hasDetails) return null;

  return (
    <div className="mt-1.5 space-y-1">
      {data.therapistName && (
        <CardDetailRow label="Therapist">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <TherapistPill>{data.therapistName}</TherapistPill>
            {data.details?.shares && (
              <SharesRing
                shares={data.details.shares}
                primaryId={data.therapistId}
                primaryName={data.therapistName}
                edited={data.creditsManual}
                services={data.details?.services}
                onEdit={data.canSplit && onSplit ? onSplit : undefined}
              />
            )}
            {data.hasSplit && data.sharedPct != null && (
              <SharedSplitLine
                pct={data.sharedPct}
                name={data.sharedTherapistName ?? 'colleague'}
              />
            )}
          </span>
        </CardDetailRow>
      )}
      {data.condition && <CardDetailRow label="Condition">{data.condition}</CardDetailRow>}
      {(data.treatmentNames.length > 0 || data.treatmentNotes) && (
        <CardDetailRow label="Treatments" clamp>
          {treatmentsDisplayText(data.treatmentNames, data.treatmentNotes)}
        </CardDetailRow>
      )}
      {missing && (
        <CardDetailRow label={missing === 'treatment' ? 'Treatments' : 'Condition'}>
          <button type="button" className={pillSmAccent} onClick={onAddDetails}>
            {missing === 'both' ? '+ Condition and treatment' : missing === 'condition' ? '+ Condition' : '+ Treatment'}
          </button>
        </CardDetailRow>
      )}
      {hasServiceDetails(data.details) && data.details.services.length > 0 ? (
        <CardDetailRow label="Services">
          <VisitServicesList
            services={data.details.services}
            trailing={data.placeLabel ? <VisitPlacePill label={data.placeLabel} /> : undefined}
          />
        </CardDetailRow>
      ) : data.serviceName ? (
        <CardDetailRow label="Service">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <span>{data.serviceName}</span>
            {data.placeLabel && <VisitPlacePill label={data.placeLabel} />}
          </span>
        </CardDetailRow>
      ) : (
        data.placeLabel && (
          <CardDetailRow label="Place">
            <VisitPlacePill label={data.placeLabel} />
          </CardDetailRow>
        )
      )}
      {data.notePreview && (
        <p className="truncate text-xs text-[var(--muted)]" title={data.notePreview}>
          ✎ {data.notePreview}
        </p>
      )}
      {data.details?.shares && (
        <CardDetailRow label="Share">
          <VisitSharesLine shares={data.details.shares} />
        </CardDetailRow>
      )}
      {hasSession && (
        <CardDetailRow label="Session">
          <span className="inline-flex items-center gap-1.5">
            <PackageThread sessionIndex={data.sessionIndex!} packageTotal={data.packageTotal!} />
            <span className="font-num text-[var(--muted)]">
              {data.sessionIndex}/{data.packageTotal}
            </span>
          </span>
        </CardDetailRow>
      )}
    </div>
  );
}

export function SharedVisitCard({
  data,
  showDate,
  showPatient,
  boxed = false,
  onInvoice,
  onTakePayment,
  onEditPatient,
  onEdit,
  onSplit,
  onDelete,
  onAskForFeedback,
  onResendFeedback,
  onAskForGoogleReview,
  canInvoice = true,
  canCollect = canInvoice,
  backTo,
  onAddDetails,
}: {
  data: VisitCardData;
  showDate: boolean;
  showPatient: boolean;
  /** Renders as its own bordered/shadowed card (the flat "Seen today" list)
   *  rather than a plain row (used inside an already-boxed date group, or a
   *  divide-y list a caller owns) — avoids nesting a box inside a box. */
  boxed?: boolean;
  onInvoice: () => void;
  onTakePayment?: () => void;
  onEditPatient?: () => void;
  onEdit?: () => void;
  onSplit?: () => void;
  onDelete: () => void;
  onAskForFeedback?: () => void;
  onResendFeedback?: () => void;
  onAskForGoogleReview?: () => void;
  canInvoice?: boolean;
  /** Recording a payment; defaults to `canInvoice`. A plan without invoicing still collects. */
  canCollect?: boolean;
  backTo?: PatientProfileBackTarget;
  /** Opens the small sheet for a missing condition or treatment. */
  onAddDetails?: () => void;
}) {
  const initials = showPatient
    ? data.patientName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('')
    : '';

  const bill = formatAmount(data.billPaise);
  const isInpatient = Boolean(data.inpatientBilling);
  const effectiveCanCollect = !isInpatient && (data.canCollect ?? canCollect);
  const actions = effectiveCanCollect ? paymentActions(data.paymentState) : [];
  const badge = paymentBadge({
    state: data.paymentState,
    billPaise: data.billPaise,
    collectedPaise: data.collectedPaise,
    visitDate: data.visitDate,
    issuedAt: data.issuedAt,
    isPackageSession: isPackageContinuation(data.sessionIndex, data.packageTotal),
  });
  const showCollect = effectiveCanCollect && actions.includes('take_payment');
  // Same freeze-on-invoice signal PaymentStatusDisplay's table cell shows —
  // added here for parity: this hand-rolled card block never carried it,
  // which was a pre-existing gap between the two, not a deliberate choice.
  const billingLocked = Boolean(data.invoiceId) && data.paymentState !== 'paid';

  const askBilling = !isInpatient && !canCollect && paymentActions(data.paymentState).length > 0;

  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {showPatient && (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-[11px] font-semibold text-[var(--teal)]">
              {initials || '?'}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {showPatient && (
              <PatientNameBlock data={data} onEditPatient={onEditPatient} backTo={backTo} />
            )}
            {showDate && (
              <div className={`text-xs text-[var(--muted)] ${showPatient ? 'mt-0.5' : ''}`}>
                {formatDateDM(data.visitDate)}
                {data.editedBy && (
                  <span className="ml-1" title={`Edited by ${data.editedBy}`}>
                    ✎
                  </span>
                )}
                {data.syncError && (
                  <span className="ml-1 text-[var(--rust)]" title={`Sync issue: ${data.syncError}`}>
                    ⚠
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-1 pl-2">
          {/* The bill's own facts sit under the amount, so the row of buttons below stays one line. */}
          <div className="flex flex-col items-end gap-0.5">
            {data.paymentState !== 'zero_session' && (
              <span className="font-num text-sm font-semibold tabular-nums text-[var(--ink)]">
                {bill}
              </span>
            )}
            <VisitBillLink data={data} />
            {data.packageInvoicePending && (
              <span
                className="whitespace-nowrap text-[10px] font-medium text-[var(--amber-strong)]"
                title="This session isn't on the package's invoice yet — amend the invoice to include it."
              >
                Not invoiced
              </span>
            )}
            {askBilling && (
              <span className="whitespace-nowrap text-[10px] font-medium text-[var(--muted)]">Ask billing</span>
            )}
          </div>
          <RowActionsMenu
            data={data}
            onEdit={onEdit}
            onSplit={onSplit}
            onDelete={onDelete}
            onInvoice={onInvoice}
            canInvoice={canInvoice}
            canCollect={canCollect}
          />
        </div>
      </div>

      <VisitCardDetails data={data} onSplit={onSplit} onAddDetails={onAddDetails} />
      <PaymentNote data={data} />

      {/* One line on a phone (owner, 2026-12-31); it wraps only where a very narrow screen can't hold it. */}
      <div data-testid="visit-card-actions" className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)] pt-2.5">
        {showCollect ? (
          <button
            type="button"
            className={badge.kind === 'overdue' ? pillSmOverdue : pillSmDue}
            onClick={onTakePayment}
            title={badge.title}
          >
            Collect {formatAmount(data.billPaise - data.collectedPaise)}
          </button>
        ) : data.inpatientBilling === 'partner_billed' ? (
          <Pill tone="slate">
            <span className="whitespace-nowrap" title="Logged for hospital / partner billing">
              Logged
            </span>
          </Pill>
        ) : data.inpatientBilling === 'stay_bill' && !data.invoiceId ? (
          <Pill tone="slate">
            <span className="whitespace-nowrap" title="Included on the inpatient stay / discharge bill">
              IP Bill
            </span>
          </Pill>
        ) : (
          <div className="flex items-center gap-1">
            {billingLocked && (
              <span className="text-xs" title="Billing locked — this visit is invoiced">
                🔒
              </span>
            )}
            {badge.kind === 'paid' && isFullyPartnerCollected(data.billPaise, data.partnerCollectedPaise) ? (
              <PartnerCollectedPill />
            ) : (
              <Pill tone={PAYMENT_CHIP[badge.kind].tone}>
                <span title={badge.title}>{badge.label}</span>
              </Pill>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <VisitNoteLink data={data} inline backTo={backTo} />
          <VisitFeedbackLink
            data={data}
            inline
            onAskForFeedback={onAskForFeedback}
            onResendFeedback={onResendFeedback}
            onAskForGoogleReview={onAskForGoogleReview}
          />
        </div>
      </div>
    </>
  );

  return boxed ? (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm">
      {content}
    </div>
  ) : (
    <div className="py-3">{content}</div>
  );
}

interface DateGroupedRows {
  label: string;
  rows: VisitCardData[];
  totalBillPaise: Paise;
}

/** Same today/this-week/this-month/last-month/earlier grouping the card
 *  view has always used — table mode drops the group headers in favor of
 *  a plain Date column, which is where a table naturally carries that
 *  same information. */
export function groupRowsByDate(rows: VisitCardData[], today: Date): DateGroupedRows[] {
  // Local Y/M/D, not toISOString(): that converts to UTC, which in IST puts
  // local midnight on the 1st into the previous day and files the last day of
  // the previous month under "This month".
  const toIso = toLocalDateStr;
  const todayStr = toIso(today);
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay());
  const startOfWeekStr = toIso(startOfWeek);
  const startOfMonthStr = toIso(new Date(today.getFullYear(), today.getMonth(), 1));
  const startOfLastMonthStr = toIso(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const endOfLastMonthStr = toIso(new Date(today.getFullYear(), today.getMonth(), 0));

  const buckets: Record<string, VisitCardData[]> = {
    today: [],
    'this-week': [],
    'this-month': [],
    'last-month': [],
    earlier: [],
  };
  for (const row of rows) {
    if (row.visitDate === todayStr) buckets.today.push(row);
    else if (row.visitDate >= startOfWeekStr && row.visitDate < todayStr)
      buckets['this-week'].push(row);
    else if (row.visitDate >= startOfMonthStr && row.visitDate < startOfWeekStr)
      buckets['this-month'].push(row);
    else if (row.visitDate >= startOfLastMonthStr && row.visitDate <= endOfLastMonthStr)
      buckets['last-month'].push(row);
    else buckets.earlier.push(row);
  }

  const labels: Record<string, string> = {
    today: 'Today',
    'this-week': 'This week',
    'this-month': 'This month',
    'last-month': 'Last month',
    earlier: 'Earlier',
  };
  const order = ['today', 'this-week', 'this-month', 'last-month', 'earlier'];
  const result: DateGroupedRows[] = [];
  for (const key of order) {
    if (buckets[key].length === 0) continue;
    result.push({
      label: labels[key],
      rows: buckets[key],
      totalBillPaise: buckets[key].reduce((sum, r) => sum + r.billPaise, 0),
    });
  }
  return result;
}

/**
 * Below tab: card list (grouped by date if `groupByDate` is set).
 * At tab: and up, a table with a per-user Columns picker.
 */
export function ResponsiveVisitList({
  rows,
  showDate,
  showPatient,
  groupByDate = false,
  onInvoice,
  onTakePayment,
  onEditPatient,
  onEdit,
  onSplit,
  onDelete,
  onAskForFeedback,
  onResendFeedback,
  onAskForGoogleReview,
  canInvoice = true,
  canCollect = canInvoice,
  selection,
  backTo,
  showColumnPicker = true,
  assistedRows = [],
  assistedPlacement = 'chronological',
  assistedCreditRight = false,
  columnRole,
}: {
  rows: VisitCardData[];
  showDate: boolean;
  showPatient: boolean;
  groupByDate?: boolean;
  onInvoice: (row: VisitCardData) => void;
  onTakePayment?: (row: VisitCardData) => void;
  onEditPatient?: (row: VisitCardData) => void;
  onEdit?: (row: VisitCardData) => void;
  onSplit?: (row: VisitCardData) => void;
  onDelete: (row: VisitCardData) => void;
  onAskForFeedback?: (row: VisitCardData) => void;
  onResendFeedback?: (row: VisitCardData) => void;
  onAskForGoogleReview?: (row: VisitCardData) => void;
  canInvoice?: boolean;
  canCollect?: boolean;
  /** Row checkboxes for bulk actions (e.g. Patient Profile's "select
   *  visits, issue one invoice"). Only wired up in the flat (non-grouped)
   *  card list and the table — grouped mode has no caller that needs it. */
  selection?: VisitSelectionProps;
  /** Where the patient name link's "← Back" should return to. Omit when
   *  showPatient is false, or when this list is the patient's own profile. */
  backTo?: PatientProfileBackTarget;
  showColumnPicker?: boolean;
  assistedRows?: AssistedVisitDisplay[];
  assistedPlacement?: 'chronological' | 'after';
  assistedCreditRight?: boolean;
  columnRole?: 'front_desk' | 'clinical';
}) {
  const { prefs, setPref } = useVisitColumnPrefs(columnRole);
  const [detailsFor, setDetailsFor] = useState<string | null>(null);

  type FlatEntry =
    | { kind: 'visit'; row: VisitCardData; date: string; order: number }
    | { kind: 'assisted'; item: AssistedVisitDisplay; date: string; order: number };

  const flatEntries: FlatEntry[] =
    assistedRows.length === 0
      ? rows.map((row, i) => ({ kind: 'visit', row, date: row.visitDate, order: i }))
      : assistedPlacement === 'after'
        ? [
            ...rows.map((row, i) => ({ kind: 'visit' as const, row, date: row.visitDate, order: i })),
            ...assistedRows.map((item, i) => ({
              kind: 'assisted' as const,
              item,
              date: item.visit.visitDate,
              order: rows.length + i,
            })),
          ]
        : [
            ...rows.map((row, i) => ({ kind: 'visit' as const, row, date: row.visitDate, order: i })),
            ...assistedRows.map((item, i) => ({
              kind: 'assisted' as const,
              item,
              date: item.visit.visitDate,
              order: rows.length + i,
            })),
          ].sort((a, b) => {
            const cmp = b.date.localeCompare(a.date);
            return cmp !== 0 ? cmp : a.order - b.order;
          });

  // For grouped-by-date mobile mode: attach assisted rows to their matching date group without
  // touching the group's visit count or bill total. Dates with only assisted rows get their own group.
  const assistedByDate = new Map<string, AssistedVisitDisplay[]>();
  for (const a of assistedRows) {
    const list = assistedByDate.get(a.visit.visitDate) ?? [];
    list.push(a);
    assistedByDate.set(a.visit.visitDate, list);
  }
  const dateGroups = groupByDate
    ? (() => {
        const primaryGroups = groupRowsByDate(rows, new Date()).map((g) => ({
          dateKey: g.rows[0]?.visitDate ?? g.label,
          label: g.label,
          rows: g.rows,
          totalBillPaise: g.totalBillPaise,
          assisted: assistedByDate.get(g.rows[0]?.visitDate ?? '') ?? [],
        }));
        const seenDates = new Set(primaryGroups.map((g) => g.dateKey));
        for (const [dateKey, list] of assistedByDate.entries()) {
          if (!seenDates.has(dateKey)) {
            primaryGroups.push({
              dateKey,
              label: formatDateDM(dateKey),
              rows: [],
              totalBillPaise: 0,
              assisted: list,
            });
          }
        }
        return primaryGroups.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      })()
    : [];

  return (
    <>
      <div className="tab:hidden">
        {groupByDate ? (
          dateGroups.map((group) => (
            <div
              key={group.dateKey}
              className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm last:mb-0"
            >
              <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--ink)]">
                {group.label}
                {group.rows.length > 0 ? (
                  <>
                    {' '}({group.rows.length} visit{group.rows.length === 1 ? '' : 's'})
                    <span className="ml-4 text-xs font-normal text-[var(--muted)]">
                      {formatAmount(group.totalBillPaise)}
                    </span>
                  </>
                ) : (
                  <span className="ml-2 text-xs font-normal text-[var(--muted)]">Assisted</span>
                )}
              </div>
              <div className="divide-y divide-[var(--border)] px-4">
                {group.rows.map((row) => (
                  <SharedVisitCard
                    key={row.visitId}
                    data={row}
                    showDate={showDate}
                    showPatient={showPatient}
                    onInvoice={() => onInvoice(row)}
                    onTakePayment={onTakePayment ? () => onTakePayment(row) : undefined}
                    onEditPatient={onEditPatient ? () => onEditPatient(row) : undefined}
                    onEdit={onEdit ? () => onEdit(row) : undefined}
                    onSplit={onSplit ? () => onSplit(row) : undefined}
                    onDelete={() => onDelete(row)}
                    onAskForFeedback={onAskForFeedback ? () => onAskForFeedback(row) : undefined}
                    onResendFeedback={onResendFeedback ? () => onResendFeedback(row) : undefined}
                    onAskForGoogleReview={
                      onAskForGoogleReview ? () => onAskForGoogleReview(row) : undefined
                    }
                    canInvoice={canInvoice}
                    canCollect={canCollect}
                    backTo={backTo}
                    onAddDetails={() => setDetailsFor(row.visitId)}
                  />
                ))}
                {group.assisted.map((item) => (
                  <div key={`assisted-${item.visit.visitId}`} className="-mx-4">
                    <AssistedVisitRow
                      visit={item.visit}
                      patientName={item.patientName}
                      ringColor={item.ringColor}
                      showPatient={showPatient}
                      showDate={showDate}
                      creditRight={assistedCreditRight}
                      backTo={backTo}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))
        ) : (
          /* Flat list inside a SectionCard — use dividers, not a card per row,
           * so we don't nest a box inside a box and waste horizontal space. */
          <div className="-mx-5 divide-y divide-[var(--border)]">
            {flatEntries.map((entry) => {
              if (entry.kind === 'assisted') {
                return (
                  <AssistedVisitRow
                    key={`assisted-${entry.item.visit.visitId}`}
                    visit={entry.item.visit}
                    patientName={entry.item.patientName}
                    ringColor={entry.item.ringColor}
                    showPatient={showPatient}
                    showDate={showDate}
                    creditRight={assistedCreditRight}
                    backTo={backTo}
                  />
                );
              }
              const row = entry.row;
              return (
              <div key={row.visitId} className="flex items-start gap-2 px-5">
                {selection && selection.isSelectable(row) && (
                  <input
                    type="checkbox"
                    checked={selection.selectedIds.has(row.visitId)}
                    onChange={() => selection.onToggle(row.visitId)}
                    className="mt-4 shrink-0 cursor-pointer"
                    aria-label={`Select visit on ${formatDateDM(row.visitDate)}`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <SharedVisitCard
                    data={row}
                    showDate={showDate}
                    showPatient={showPatient}
                    onInvoice={() => onInvoice(row)}
                    onTakePayment={onTakePayment ? () => onTakePayment(row) : undefined}
                    onEditPatient={onEditPatient ? () => onEditPatient(row) : undefined}
                    onEdit={onEdit ? () => onEdit(row) : undefined}
                    onSplit={onSplit ? () => onSplit(row) : undefined}
                    onDelete={() => onDelete(row)}
                    onAskForFeedback={onAskForFeedback ? () => onAskForFeedback(row) : undefined}
                    onResendFeedback={onResendFeedback ? () => onResendFeedback(row) : undefined}
                    onAskForGoogleReview={
                      onAskForGoogleReview ? () => onAskForGoogleReview(row) : undefined
                    }
                    canInvoice={canInvoice}
                    canCollect={canCollect}
                    backTo={backTo}
                    onAddDetails={() => setDetailsFor(row.visitId)}
                  />
                </div>
              </div>
              );
            })}
          </div>
        )}
        {flatEntries.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--muted)]">No visits to show.</p>
        )}
      </div>

      <div className="hidden tab:block">
        <VisitTable
          rows={rows}
          showDate={showDate}
          showPatient={showPatient}
          columnPrefs={prefs}
          onColumnPrefsChange={setPref}
          onInvoice={onInvoice}
          onTakePayment={onTakePayment}
          onEditPatient={onEditPatient}
          onEdit={onEdit}
          onSplit={onSplit}
          onDelete={onDelete}
          onAskForFeedback={onAskForFeedback}
          onResendFeedback={onResendFeedback}
          onAskForGoogleReview={onAskForGoogleReview}
          canInvoice={canInvoice}
          canCollect={canCollect}
          selection={selection}
          backTo={backTo}
          showColumnPicker={showColumnPicker}
          assistedRows={assistedRows}
          assistedPlacement={assistedPlacement}
          onAddDetails={(row) => setDetailsFor(row.visitId)}
        />
      </div>
      {detailsFor && <VisitDetailsSheet visitId={detailsFor} onClose={() => setDetailsFor(null)} />}
    </>
  );
}
