/**
 * The open (editing) form of one history row, shared by the Core History section and FM Card 2 so the two never
 * drift apart: type, area, side (WHERE), date (WHEN, the partial-date line), detail (WHAT HAPPENED), remove;
 * outcome pills under the detail; Done.
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/Button';
import {
  COMPLAINT_AREA_GROUPS,
  COMPLAINT_AREAS,
  historyAreaFields,
} from '@/domain/assessment/complaintAreas';
import { COMPLAINT_AREA_KEYS, type ComplaintAreaKey } from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { assessmentInputCls, assessmentSelectCls } from './AssessmentControls';
import {
  HistoryOutcomeLine,
  HistoryRowToggle,
  HistorySidePills,
  type HistoryKindLabel,
} from './historyRowControls';
import { PartialDateLine } from './PartialDateLine';

export function HistoryEditRow({
  label,
  badge,
  badgeCls,
  kind,
  row,
  today,
  areaAriaLabel,
  areaOptionText = (k) => COMPLAINT_AREAS[k].label,
  olderText,
  detailPlaceholder,
  disabled,
  dateOpen,
  onDateOpenChange,
  onPatch,
  footer,
  onDone,
  onRemove,
}: {
  /** e.g. "Surgery 1": the prefix of every control's accessible name. */
  label: string;
  badge: string;
  badgeCls: string;
  kind: HistoryKindLabel;
  row: {
    date?: string;
    area?: ComplaintAreaKey;
    region?: string;
    side?: string;
    detail?: string;
    recovery?: string;
    status?: string;
    adherentScar?: boolean;
    residual?: readonly string[];
  };
  today: string;
  areaAriaLabel: string;
  areaOptionText?: (k: ComplaintAreaKey) => string;
  /** What an older, region-only row shows in the area list. */
  olderText?: string;
  detailPlaceholder: string;
  disabled?: boolean;
  dateOpen: boolean;
  onDateOpenChange: (open: boolean) => void;
  onPatch: (patch: Record<string, unknown>) => void;
  footer?: ReactNode;
  /** Shown only when given. */
  onDone?: () => void;
  onRemove?: () => void;
}) {
  const dateLabel = `${label} date`;
  return (
    <div className="flex flex-wrap items-center gap-2 tab:grid tab:grid-cols-[4rem_9rem_auto_6rem_minmax(0,1fr)_2rem] tab:items-center">
      <span
        className={`order-1 w-16 shrink-0 rounded-md px-2 py-0.5 text-center text-hint font-bold uppercase tracking-wide tab:col-start-1 tab:row-start-1 ${badgeCls}`}
      >
        {badge}
      </span>

      <select
        aria-label={areaAriaLabel}
        disabled={disabled}
        value={row.area ?? (row.region ? (row.region === 'Other' ? 'Other' : '__older') : '')}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '__older') return;
          // An area (the same 25 as the complaint) is stored with the exam region derived from it.
          onPatch(
            v === '' || v === 'Other'
              ? { area: undefined, region: v || undefined }
              : historyAreaFields(v as ComplaintAreaKey)
          );
        }}
        className={`${assessmentSelectCls} order-2 text-xs tab:order-2 tab:col-start-2 tab:row-start-1 tab:w-full`}
      >
        <option value="">Area…</option>
        {row.region && !row.area && row.region !== 'Other' && (
          <option value="__older" disabled>
            {olderText ?? regionLabel(row.region)} (older entry — pick an area)
          </option>
        )}
        {COMPLAINT_AREA_GROUPS.map((g) => (
          <optgroup key={g.key} label={g.label}>
            {COMPLAINT_AREA_KEYS.filter((k) => COMPLAINT_AREAS[k].group === g.key).map((k) => (
              <option key={k} value={k}>
                {areaOptionText(k)}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="Other">Other</option>
      </select>

      <span className="order-4 tab:order-3 tab:col-start-3 tab:row-start-1">
        <HistorySidePills
          label={label}
          value={row.side}
          disabled={disabled}
          onPick={(side) => onPatch({ side })}
        />
      </span>

      <Button
        type="button"
        disabled={disabled}
        aria-label={dateLabel}
        aria-expanded={dateOpen}
        onClick={() => onDateOpenChange(!dateOpen)}
        className={`order-5 font-num min-h-8 min-w-[96px] rounded-lg border px-2.5 py-1 text-left text-xs font-medium tabular-nums transition-colors disabled:opacity-60 tab:order-4 tab:col-start-4 tab:row-start-1 tab:w-full tab:min-w-0 ${
          dateOpen
            ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
        }`}
      >
        {row.date ? dmy(row.date) : 'Date…'}
      </Button>

      {dateOpen && (
        <div className="order-6 basis-full tab:order-7 tab:col-span-full tab:row-start-2">
          <PartialDateLine
            value={row.date}
            today={today}
            ariaLabel={dateLabel}
            onChange={(date) => onPatch({ date })}
            onClose={() => onDateOpenChange(false)}
          />
        </div>
      )}

      <input
        type="text"
        aria-label={`${label} detail`}
        disabled={disabled}
        value={row.detail ?? ''}
        onChange={(e) => onPatch({ detail: e.target.value || undefined })}
        placeholder={detailPlaceholder}
        className={`${assessmentInputCls} order-7 w-full basis-full min-w-0 text-xs tab:order-5 tab:col-start-5 tab:row-start-1 tab:w-full`}
      />

      {/* Under the detail: recovery / status pills and + Scar, then the residual tags on their own line. */}
      <div
        className={`order-8 flex basis-full flex-wrap items-end gap-2 [&>div]:min-w-0 [&>div]:flex-1 tab:order-8 tab:col-start-5 tab:col-span-2 ${dateOpen ? 'tab:row-start-3' : 'tab:row-start-2'}`}
      >
        <HistoryOutcomeLine
          kind={kind}
          label={label}
          recovery={row.recovery}
          status={row.status}
          scar={Boolean(row.adherentScar)}
          residual={row.residual ?? []}
          disabled={disabled}
          onPatch={onPatch}
        />
        {onDone && (
          <span className="ml-auto">
            <HistoryRowToggle label={label} editing onToggle={onDone} />
          </span>
        )}
      </div>

      {footer}

      {onRemove && (
        <Button
          type="button"
          aria-label={`Remove ${label.toLowerCase()}`}
          onClick={onRemove}
          className="order-3 ml-auto min-h-8 min-w-8 rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)] tab:order-8 tab:col-start-6 tab:row-start-1 tab:ml-0"
        >
          ✕
        </Button>
      )}
    </div>
  );
}
