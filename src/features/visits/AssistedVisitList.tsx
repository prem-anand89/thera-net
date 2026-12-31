import { Link } from '@tanstack/react-router';
import { ShareRing } from '@/components/ShareRing';
import { td, tdNum } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { VISIT_OPTIONAL_COLUMN_ORDER, type VisitColumnKey } from '@/domain/types';
import type { PatientProfileBackTarget } from '@/app/router';
import type { AssistedVisit } from './assistedVisits';

/** What an assisted row's credit line reads: `Credit ₹N`, or `revenue not shared`. */
export function assistedShareText(sharePaise: number | null): string {
  if (sharePaise == null) return 'revenue not shared';
  return `Credit ${formatAmount(sharePaise)}`;
}

export interface AssistedVisitDisplay {
  visit: AssistedVisit;
  patientName: string;
  /** Helper's schedule colour (via `therapistColor(helper.id, helper.color)`). */
  ringColor: string;
}

/** Dashed, muted `Assisted` pill shared across cards, tables, and Today. */
export function AssistedPill() {
  return (
    <span className="inline-block whitespace-nowrap rounded-full border border-dashed border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]">
      Assisted
    </span>
  );
}

/** Ring fill percentage for an assisted visit: 100% if they delivered a service, else their helped %. */
function assistedRingPct(visit: AssistedVisit): number {
  if (visit.services.length > 0) return 100;
  return visit.helped[0]?.pct ?? 0;
}

/** Service summary lines for an assisted visit: `Assisted · <service>` and `<service> · Assisted · <pct>%`. */
export function assistedServiceLines(visit: AssistedVisit): string[] {
  return [
    ...visit.services.map((s) => `Assisted · ${s}`),
    ...visit.helped.map((h) => `${h.service} · Assisted · ${h.pct}%`),
  ];
}

/**
 * Read-only inline row for an assisted visit (mobile cards, flat lists, Today).
 * Deliberately no bill, payment status, Collect, "+ Note", or edit actions.
 */
export function AssistedVisitRow({
  visit,
  patientName,
  ringColor,
  showPatient = true,
  showDate = true,
  creditRight = false,
  backTo,
}: {
  visit: AssistedVisit;
  patientName: string;
  ringColor: string;
  showPatient?: boolean;
  showDate?: boolean;
  /** On Today (Workspace), show Credit ₹N aligned to the right alongside the Assisted pill. */
  creditRight?: boolean;
  backTo?: PatientProfileBackTarget;
}) {
  const lines = assistedServiceLines(visit);
  const shareLabel = assistedShareText(visit.sharePaise);
  const ringPct = assistedRingPct(visit);

  return (
    <div
      data-testid={`assisted-row-${visit.visitId}`}
      className="space-y-1 bg-[var(--paper)]/70 px-4 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {showPatient && (
            <Link
              to="/patients/$patientId"
              params={{ patientId: visit.patientId }}
              search={backTo ? { from: backTo } : undefined}
              className="truncate text-sm font-medium text-[var(--ink)] hover:underline"
            >
              {patientName}
            </Link>
          )}
          {showDate && (
            <span className="font-num text-xs text-[var(--muted)]">{formatDateDMOrYear(visit.visitDate)}</span>
          )}
          <AssistedPill />
        </div>
        {creditRight && (
          <span className="font-num text-xs font-medium text-[var(--muted)]">{shareLabel}</span>
        )}
      </div>

      {lines.length > 0 && (
        <div className="space-y-0.5 text-xs text-[var(--ink)]">
          {lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
        <ShareRing pct={ringPct} color={ringColor} size={18} />
        <span>with {visit.primaryName}</span>
        {!creditRight && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-num font-medium text-[var(--ink)]">{shareLabel}</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Read-only table row (`<tr>`) for an assisted visit inside `VisitTable`.
 * Bill column always shows `—`; Status column shows the dashed `Assisted` pill; no actions.
 */
export function AssistedVisitTableRow({
  visit,
  patientName,
  ringColor,
  showDate,
  showPatient,
  columnPrefs,
  hasSelection,
  showActionsColumn,
  backTo,
}: {
  visit: AssistedVisit;
  patientName: string;
  ringColor: string;
  showDate: boolean;
  showPatient: boolean;
  columnPrefs: Record<VisitColumnKey, boolean>;
  hasSelection: boolean;
  showActionsColumn: boolean;
  backTo?: PatientProfileBackTarget;
}) {
  const lines = assistedServiceLines(visit);
  const shareLabel = assistedShareText(visit.sharePaise);
  const ringPct = assistedRingPct(visit);

  return (
    <tr
      data-testid={`assisted-table-row-${visit.visitId}`}
      className="align-top bg-[var(--paper)]/80"
    >
      {hasSelection && <td className={td} />}
      {showDate && (
        <td className={`${td} font-num text-[var(--muted)]`}>{formatDateDMOrYear(visit.visitDate)}</td>
      )}
      {showPatient && (
        <td className={td}>
          <Link
            to="/patients/$patientId"
            params={{ patientId: visit.patientId }}
            search={backTo ? { from: backTo } : undefined}
            className="font-medium text-[var(--ink)] hover:underline"
          >
            {patientName}
          </Link>
        </td>
      )}
      {VISIT_OPTIONAL_COLUMN_ORDER.map((key) => {
        if (!columnPrefs[key]) return null;
        if (key === 'therapist') {
          return (
            <td key={key} className={`${td} text-xs text-[var(--muted)]`}>
              with {visit.primaryName}
            </td>
          );
        }
        if (key === 'service') {
          return (
            <td key={key} className={td}>
              <div className="space-y-0.5 text-sm text-[var(--ink)]">
                {lines.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                <ShareRing pct={ringPct} color={ringColor} size={18} />
                <span>with {visit.primaryName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-num font-medium text-[var(--ink)]">{shareLabel}</span>
              </div>
            </td>
          );
        }
        return (
          <td
            key={key}
            className={`${td} text-xs text-[var(--muted)] ${key === 'condition' || key === 'treatments' ? 'hidden desktop:table-cell' : ''}`}
          >
            —
          </td>
        );
      })}
      <td className={`${tdNum} text-[var(--muted)]`}>—</td>
      <td className={`sticky right-0 z-[1] border-l border-[var(--border)] bg-[var(--paper)] ${td}`}>
        <AssistedPill />
      </td>
      {showActionsColumn && <td className={td} />}
      <td className={td} />
    </tr>
  );
}
