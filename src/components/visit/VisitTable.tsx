import { useState, type CSSProperties } from 'react';
import {
  VISIT_COLUMN_LABELS,
  VISIT_OPTIONAL_COLUMN_ORDER,
  type VisitColumnKey,
} from '@/domain/types';
import { formatAmount } from '@/domain/money';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { PackageThread, pillSmAccent, th, thNum, td, tdNum, TherapistPill } from '@/components/ui';
import { missingVisitDetails } from '@/domain/visitDetails';
import type { PatientProfileBackTarget } from '@/app/router';

import type { VisitCardData, VisitSelectionProps } from './types';
import { treatmentsDisplayText } from './formatters';
import { PatientNameBlock } from './VisitPatientBlock';
import { SharedSplitLine, SharesRing } from './VisitSharedSplit';
import { VisitServicesList, VisitPlacePill, hasServiceDetails } from './VisitServiceDetails';
import { PaymentStatusDisplay } from './VisitPaymentDisplay';
import { NoteCell } from './VisitNotesFeedback';
import { RowActionsMenu } from './VisitRowActions';
import {
  AssistedVisitTableRow,
  type AssistedVisitDisplay,
} from '@/features/visits/AssistedVisitList';

/** Every visit-table `<td>` shares the row's `--td-bg` (set on `<tr>`)
 *  so sticky cells stripe and hover the same as the rest of the row. */
const VISIT_ROW_CELL_BG = 'bg-[var(--td-bg)] group-hover:bg-[var(--teal-light)]';

export function VisitColumnPicker({
  columnPrefs,
  onColumnPrefsChange,
  className,
}: {
  columnPrefs: Record<VisitColumnKey, boolean>;
  onColumnPrefsChange: (key: VisitColumnKey, visible: boolean) => void;
  className?: string;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <div className={`relative ${className ?? ''}`}>
      <button
        type="button"
        className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)]"
        onClick={() => setPickerOpen((o) => !o)}
      >
        Columns ▾
      </button>
      {pickerOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setPickerOpen(false)} />
          <div className="absolute right-0 top-full z-20 mt-1 min-w-40 rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg">
            {VISIT_OPTIONAL_COLUMN_ORDER.map((key) => (
              <label
                key={key}
                className="flex items-center gap-2 px-1 py-1 text-xs text-[var(--ink)]"
              >
                <input
                  type="checkbox"
                  checked={columnPrefs[key]}
                  onChange={(e) => onColumnPrefsChange(key, e.target.checked)}
                />
                {VISIT_COLUMN_LABELS[key]}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Table rendering of the same VisitCardData rows the card uses — the
 *  Columns picker and every action here reads from the same data shape and
 *  callbacks as SharedVisitCard, so Seen Today and Ledger can share this
 *  one implementation rather than maintaining two column sets. */
export function VisitTable({
  rows,
  showDate,
  showPatient,
  columnPrefs,
  onColumnPrefsChange,
  onInvoice,
  onTakePayment,
  onEditPatient,
  onEdit,
  onSplit,
  onDelete,
  onAskForFeedback,
  onResendFeedback,
  onAskForGoogleReview,
  canInvoice,
  canCollect = canInvoice,
  selection,
  backTo,
  showColumnPicker = true,
  assistedRows = [],
  assistedPlacement = 'chronological',
  onAddDetails,
}: {
  rows: VisitCardData[];
  showDate: boolean;
  showPatient: boolean;
  columnPrefs: Record<VisitColumnKey, boolean>;
  onColumnPrefsChange: (key: VisitColumnKey, visible: boolean) => void;
  onInvoice: (row: VisitCardData) => void;
  onTakePayment?: (row: VisitCardData) => void;
  onEditPatient?: (row: VisitCardData) => void;
  onEdit?: (row: VisitCardData) => void;
  onSplit?: (row: VisitCardData) => void;
  onDelete: (row: VisitCardData) => void;
  onAskForFeedback?: (row: VisitCardData) => void;
  onResendFeedback?: (row: VisitCardData) => void;
  onAskForGoogleReview?: (row: VisitCardData) => void;
  canInvoice: boolean;
  canCollect?: boolean;
  selection?: VisitSelectionProps;
  backTo?: PatientProfileBackTarget;
  showColumnPicker?: boolean;
  assistedRows?: AssistedVisitDisplay[];
  assistedPlacement?: 'chronological' | 'after';
  /** Opens the small sheet for a missing condition or treatment. */
  onAddDetails?: (row: VisitCardData) => void;
}) {
  // The Actions column holds the note link and the feedback links. When nobody on screen may use either (front desk with
  // patient messages off), an empty column would only take width, so it is left out.
  const showActionsColumn = rows.some((r) => r.canViewNotes || r.canAskForFeedback);

  type TableEntry =
    | { kind: 'visit'; row: VisitCardData; date: string; order: number }
    | { kind: 'assisted'; item: AssistedVisitDisplay; date: string; order: number };

  const mergedEntries: TableEntry[] =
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
  return (
    <div>
      {showColumnPicker && (
        <div className="flex justify-end pb-2">
          <VisitColumnPicker
            columnPrefs={columnPrefs}
            onColumnPrefsChange={onColumnPrefsChange}
          />
        </div>
      )}

      {/* overflow-y-visible is deliberate, not decorative: setting only
          overflow-x leaves overflow-y at its browser-computed default of
          'auto' too (per the CSS overflow spec), which silently turns this
          into a vertical clipping container — cutting off the row-actions
          dropdown on the last row instead of letting it render past the
          table's edge. */}
      <div className="overflow-x-auto overflow-y-visible">
        <table className="min-w-full divide-y divide-[var(--border)]">
          <thead className="bg-[var(--paper)]">
            <tr>
              {selection && <th className={th}></th>}
              {showDate && <th className={th}>Date</th>}
              {showPatient && <th className={th}>Patient</th>}
              {VISIT_OPTIONAL_COLUMN_ORDER.map(
                (key) =>
                  columnPrefs[key] && (
                    <th
                      key={key}
                      className={`${th} ${key === 'condition' || key === 'treatments' ? 'hidden desktop:table-cell' : ''}`}
                    >
                      {VISIT_COLUMN_LABELS[key]}
                    </th>
                  )
              )}
              <th className={thNum}>Bill</th>
              {/* Sticky, not just another scrolling column — with 4 optional
                  columns on by default this table routinely runs wider than
                  the viewport (min-width: full at every breakpoint down to
                  `tab:`), and Status is the one thing worth seeing without
                  scrolling all the way over: whether a visit still needs
                  collecting. Its own background (matching the row's
                  alternating/hover state below) is required, not
                  decorative — a sticky cell with no opaque bg lets the
                  columns scrolling underneath show through. */}
              <th
                className={`sticky right-0 z-[1] border-l border-[var(--border)] bg-[var(--paper)] ${th}`}
              >
                Status
              </th>
              {showActionsColumn && <th className={th}>Actions</th>}
              <th className={th}></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {mergedEntries.map((entry, i) => {
              if (entry.kind === 'assisted') {
                return (
                  <AssistedVisitTableRow
                    key={`assisted-${entry.item.visit.visitId}`}
                    visit={entry.item.visit}
                    patientName={entry.item.patientName}
                    ringColor={entry.item.ringColor}
                    showDate={showDate}
                    showPatient={showPatient}
                    columnPrefs={columnPrefs}
                    hasSelection={Boolean(selection)}
                    showActionsColumn={showActionsColumn}
                    backTo={backTo}
                  />
                );
              }
              const row = entry.row;
              const missing = onAddDetails && row.canEdit && row.canViewNotes ? missingVisitDetails(row) : null;
              const addDetails = (label: string, className = '') => (
                <button
                  type="button"
                  className={`${pillSmAccent} ${className}`}
                  aria-label={`${label} for ${row.patientName}`}
                  onClick={() => onAddDetails!(row)}
                >
                  {label}
                </button>
              );
              return (
              <tr
                key={row.visitId}
                className="group align-top bg-[var(--td-bg)] hover:bg-[var(--teal-light)]"
                style={
                  { '--td-bg': i % 2 === 1 ? 'var(--paper)' : 'var(--surface)' } as CSSProperties
                }
              >
                {selection && (
                  <td className={`${td} ${VISIT_ROW_CELL_BG}`}>
                    {selection.isSelectable(row) && (
                      <input
                        type="checkbox"
                        checked={selection.selectedIds.has(row.visitId)}
                        onChange={() => selection.onToggle(row.visitId)}
                        className="cursor-pointer"
                        aria-label={`Select visit on ${formatDateDMOrYear(row.visitDate)}`}
                      />
                    )}
                  </td>
                )}
                {showDate && (
                  <td className={`${td} ${VISIT_ROW_CELL_BG}`}>
                    {formatDateDMOrYear(row.visitDate)}
                    {row.editedBy && (
                      <span
                        className="ml-1 text-[var(--muted)]"
                        title={`Edited by ${row.editedBy}`}
                      >
                        ✎
                      </span>
                    )}
                    {row.syncError && (
                      <span
                        className="ml-1 text-[var(--rust)]"
                        title={`Sync issue: ${row.syncError}`}
                      >
                        ⚠
                      </span>
                    )}
                  </td>
                )}
                {showPatient && (
                  <td className={`${td} ${VISIT_ROW_CELL_BG}`}>
                    <PatientNameBlock
                      data={row}
                      onEditPatient={onEditPatient ? () => onEditPatient(row) : undefined}
                      backTo={backTo}
                    />
                  </td>
                )}
                {VISIT_OPTIONAL_COLUMN_ORDER.map((key) => {
                  if (!columnPrefs[key]) return null;
                  switch (key) {
                    case 'service':
                      return (
                        <td key={key} className={`${td} ${VISIT_ROW_CELL_BG} min-w-[8rem]`}>
                          {hasServiceDetails(row.details) && row.details.services.length > 0 ? (
                            <VisitServicesList
                              services={row.details.services}
                              max={2}
                              trailing={row.placeLabel ? <VisitPlacePill label={row.placeLabel} /> : undefined}
                            />
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{row.serviceName}</span>
                              {row.placeLabel && <span className="shrink-0"><VisitPlacePill label={row.placeLabel} /></span>}
                            </div>
                          )}
                          {row.notePreview && (
                            <div className="mt-1 max-w-[16rem] truncate text-xs text-[var(--muted)]" title={row.notePreview}>
                              ✎ {row.notePreview}
                            </div>
                          )}
                          {row.sessionIndex && row.packageTotal && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                              <PackageThread
                                sessionIndex={row.sessionIndex}
                                packageTotal={row.packageTotal}
                              />
                              <span className="font-num">
                                {row.sessionIndex}/{row.packageTotal}
                              </span>
                            </div>
                          )}
                        </td>
                      );
                    case 'therapist':
                      return (
                        <td key={key} className={`${td} ${VISIT_ROW_CELL_BG}`}>
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <TherapistPill>{row.therapistName}</TherapistPill>
                            {row.details?.shares && (
                              <SharesRing
                                shares={row.details.shares}
                                primaryId={row.therapistId}
                                primaryName={row.therapistName}
                                edited={row.creditsManual}
                                services={row.details?.services}
                                onEdit={row.canSplit && onSplit ? () => onSplit(row) : undefined}
                              />
                            )}
                            {row.hasSplit && row.sharedPct != null && (
                              <SharedSplitLine
                                pct={row.sharedPct}
                                name={row.sharedTherapistName ?? 'colleague'}
                              />
                            )}
                          </div>
                        </td>
                      );
                    case 'condition':
                      return (
                        <td key={key} className={`${td} ${VISIT_ROW_CELL_BG} hidden desktop:table-cell`}>
                          {missing === 'both' || missing === 'condition' ? (
                            addDetails('+ Condition')
                          ) : (
                            <div className="line-clamp-2 max-w-[11rem]" title={row.condition ?? undefined}>
                              {row.condition ?? '—'}
                            </div>
                          )}
                        </td>
                      );
                    case 'treatments':
                      return (
                        <td key={key} className={`${td} ${VISIT_ROW_CELL_BG} hidden desktop:table-cell`}>
                          {missing === 'both' || missing === 'treatment' ? (
                            addDetails('+ Treatment')
                          ) : (
                            <div
                              className="line-clamp-2 max-w-[200px]"
                              title={treatmentsDisplayText(row.treatmentNames, row.treatmentNotes) || undefined}
                            >
                              {treatmentsDisplayText(row.treatmentNames, row.treatmentNotes)}
                            </div>
                          )}
                        </td>
                      );
                  }
                })}
                <td className={`${tdNum} ${VISIT_ROW_CELL_BG}`}>{formatAmount(row.billPaise)}</td>
                <td
                  className={`sticky right-0 z-[1] border-l border-[var(--border)] align-top ${td} ${VISIT_ROW_CELL_BG}`}
                >
                  <PaymentStatusDisplay
                    data={row}
                    onTakePayment={onTakePayment ? () => onTakePayment(row) : undefined}
                    canInvoice={canInvoice}
                    canCollect={canCollect}
                  />
                </td>
                {showActionsColumn && (
                  <td className={`${td} ${VISIT_ROW_CELL_BG}`}>
                    <NoteCell
                      data={row}
                      backTo={backTo}
                      onAskForFeedback={onAskForFeedback ? () => onAskForFeedback(row) : undefined}
                      onResendFeedback={onResendFeedback ? () => onResendFeedback(row) : undefined}
                      onAskForGoogleReview={
                        onAskForGoogleReview ? () => onAskForGoogleReview(row) : undefined
                      }
                    />
                    {/* An upright iPad has no Condition or Treatments column to hold the button. */}
                    {missing && <div className="mt-1 desktop:hidden">{addDetails('+ Details')}</div>}
                  </td>
                )}
                <td className={`${td} ${VISIT_ROW_CELL_BG}`}>
                  <RowActionsMenu
                    data={row}
                    onEdit={onEdit ? () => onEdit(row) : undefined}
                    onSplit={onSplit ? () => onSplit(row) : undefined}
                    onDelete={() => onDelete(row)}
                    onInvoice={() => onInvoice(row)}
                    canInvoice={canInvoice}
                    canCollect={canCollect}
                  />
                </td>
              </tr>
              );
            })}
            {mergedEntries.length === 0 && (
              <tr>
                <td
                  colSpan={
                    (selection ? 1 : 0) +
                    (showDate ? 1 : 0) +
                    (showPatient ? 1 : 0) +
                    VISIT_OPTIONAL_COLUMN_ORDER.filter((key) => columnPrefs[key]).length +
                    (showActionsColumn ? 4 : 3)
                  }
                  className="px-3 py-8 text-center text-sm text-[var(--muted)]"
                >
                  No visits to show.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
