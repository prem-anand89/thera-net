/**
 * Controls shared by a History row in the Core History section and in FM Card 2, so the two never drift apart
 * (owner, 2026-12-03): one-tap side pills, recovery / past-pain status pills, "+ Scar", residual tags, type badge,
 * and the one-line summary a saved row reads as (pills only while the row is being edited).
 */
import { cleanAreas, COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import { RESIDUAL_TAGS } from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { historyOutcomePhrase, type HistoryTone } from '@/domain/assessment/sentences/history';
import { recoveryPatch } from '@/domain/fm/fmHistoryEdit';
import { ChipButton } from './AssessmentControls';

export type HistoryKindLabel = 'Surgery' | 'Injury' | 'Past pain';

/** The tinted type badge classes (Surgery teal, Injury amber, Past pain slate). */
export const HISTORY_BADGE_CLS: Readonly<Record<HistoryKindLabel, string>> = {
  Surgery: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  Injury: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  'Past pain': 'bg-[var(--slate-light)] text-[var(--slate)]',
};

const SIDES = [
  { value: 'Left', text: 'L' },
  { value: 'Right', text: 'R' },
  { value: 'Bilateral', text: 'Bil' },
  { value: 'N/A', text: 'N/A' },
] as const;

/** One-tap side: L · R · Bil · Central; tapping the chosen one clears it. */
export function HistorySidePills({
  label,
  value,
  disabled,
  onPick,
}: {
  /** e.g. "Surgery 1" — the group is named "<label> side". */
  label: string;
  value?: string;
  disabled?: boolean;
  onPick: (side: string | undefined) => void;
}) {
  return (
    <span
      role="group"
      aria-label={`${label} side`}
      className="inline-flex overflow-hidden rounded-md border border-[var(--border)]"
    >
      {SIDES.map((s) => (
        <button
          key={s.value}
          type="button"
          disabled={disabled}
          aria-pressed={value === s.value}
          aria-label={s.value}
          onClick={() => onPick(value === s.value ? undefined : s.value)}
          className={`h-7 min-w-7 px-1.5 text-xs font-bold ${value === s.value ? 'bg-[var(--teal)] text-white' : 'bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--teal-light)]'} disabled:opacity-60`}
        >
          {s.text}
        </button>
      ))}
    </span>
  );
}

const RECOVERY = [
  { value: 'Full', label: 'Recovered', tone: 'clear' },
  { value: 'Partial', label: 'Residual issues', tone: 'caution' },
  { value: 'Ongoing', label: 'Still symptomatic', tone: 'concern' },
] as const;
const PAIN_STATUS = [
  { value: 'Resolved', tone: 'clear' },
  { value: 'Ongoing intermittent', tone: 'caution' },
  { value: 'Ongoing constant', tone: 'concern' },
] as const;

/**
 * The outcome line of a row being edited, under the detail: recovery pills (Surgery / Injury) or status pills
 * (Past pain), then "Adherent scar" / "+ Scar" and, while something is left, the residual tags.
 *  - Surgery: Adherent scar is always offered.
 *  - Injury: a quiet dashed "+ Scar", shown as "Adherent scar" once chosen or while Residual issues / Still symptomatic is picked.
 * Once the row is done it reads as one summary line (`HistorySummaryLine`); Edit brings the pills back.
 */
export function HistoryOutcomeLine({
  kind,
  label,
  recovery,
  status,
  scar,
  residual,
  disabled,
  onPatch,
}: {
  kind: HistoryKindLabel;
  label: string;
  recovery?: string;
  status?: string;
  scar: boolean;
  residual: readonly string[];
  disabled?: boolean;
  onPatch: (patch: Record<string, unknown>) => void;
}) {
  const left = recovery === 'Partial' || recovery === 'Ongoing';
  if (kind === 'Past pain') {
    return (
      <div
        role="group"
        aria-label={`${label} status`}
        className="flex flex-wrap items-center gap-1"
      >
        {PAIN_STATUS.map((p) => (
          <ChipButton
            key={p.value}
            tone={p.tone}
            selected={status === p.value}
            disabled={disabled}
            onClick={() => onPatch({ status: status === p.value ? undefined : p.value })}
          >
            {p.value}
          </ChipButton>
        ))}
      </div>
    );
  }
  const scarFull = kind === 'Surgery' || scar || left;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div
        role="group"
        aria-label={`${label} recovery`}
        className="contents"
      >
        {RECOVERY.map((p) => (
          <ChipButton
            key={p.value}
            tone={p.tone}
            selected={recovery === p.value}
            disabled={disabled}
            onClick={() => onPatch(recoveryPatch(p.value, recovery))}
          >
            {p.label}
          </ChipButton>
        ))}
        {recovery === 'Unknown' && (
          <ChipButton selected disabled={disabled} onClick={() => onPatch({ recovery: undefined })}>
            Unknown
          </ChipButton>
        )}
      </div>
      <div
        role="group"
        aria-label={`${label} residual`}
        className="contents"
      >
        <ChipButton
          selected={scar}
          dashed={!scarFull}
          disabled={disabled}
          onClick={() => onPatch({ adherentScar: scar ? undefined : true })}
        >
          {scarFull ? 'Adherent scar' : '+ Scar'}
        </ChipButton>
        {/* A line break: what is left over reads apart from the recovery status. */}
        {left && <span aria-hidden="true" className="h-0 basis-full" />}
        {left &&
          RESIDUAL_TAGS.map((tag) => (
            <ChipButton
              key={tag}
              selected={residual.includes(tag)}
              disabled={disabled}
              onClick={() => {
                const next = residual.includes(tag)
                  ? residual.filter((t) => t !== tag)
                  : [...residual, tag];
                onPatch({ residual: next.length ? next : undefined });
              }}
            >
              {tag}
            </ChipButton>
          ))}
      </div>
    </div>
  );
}

const PHRASE_TONE: Readonly<Record<HistoryTone, string>> = {
  clear: 'text-[var(--moss-strong)]',
  caution: 'font-semibold text-[var(--amber-strong)]',
  concern: 'font-semibold text-[var(--rust-text)]',
  neutral: 'text-[var(--muted)]',
};

/**
 * A history row read as one line, worded as the note prints it (owner, 2026-12-03): "Distal radius fracture, ORIF —
 * healed with residual weakness; adherent scar". The colour sits in the words (amber something left, rust still
 * going on or a scar, green over); pills appear only while the row is being edited.
 */
export function HistorySummaryLine({
  detail,
  recovery,
  status,
  residual,
  scar,
}: {
  detail?: string;
  recovery?: string;
  status?: string;
  residual?: readonly string[];
  scar?: boolean;
}) {
  const outcome = historyOutcomePhrase({ recovery, status, residual });
  const text = (detail ?? '').trim();
  return (
    <span
      data-testid="history-summary-line"
      className="min-w-0 text-sm leading-snug text-[var(--ink)]"
    >
      {text ? (
        <span className="font-medium">{text}</span>
      ) : !outcome && !scar ? (
        <span className="text-[var(--muted)]">No detail</span>
      ) : null}
      {outcome && (
        <>
          {text ? ' — ' : ''}
          <span className={PHRASE_TONE[outcome.tone]}>{outcome.text}</span>
        </>
      )}
      {scar && (
        <>
          {text || outcome ? '; ' : ''}
          <span className="font-semibold text-[var(--rust-text)]">adherent scar</span>
        </>
      )}
    </span>
  );
}

/** "Edit" on a summary row and "Done" on a row being edited (owner, 2026-12-03). */
export function HistoryRowToggle({
  label,
  editing,
  disabled,
  onToggle,
}: {
  label: string;
  editing: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={editing ? `${label} done` : `Edit ${label}`}
      onClick={onToggle}
      className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-semibold disabled:opacity-50 ${
        editing
          ? 'bg-[var(--teal)] text-white hover:bg-[var(--teal-strong)]'
          : 'text-[var(--teal)] hover:bg-[var(--teal-light)]'
      }`}
    >
      {editing ? 'Done' : 'Edit'}
    </button>
  );
}

/** A row reads as a summary once it holds anything; an empty row (just added) opens for editing. */
export const historyRowHasContent = (r: {
  detail?: string;
  recovery?: string;
  status?: string;
  adherentScar?: boolean;
  scar?: boolean;
  date?: string;
  area?: string;
  region?: string;
}) =>
  Boolean(
    (r.detail ?? '').trim() ||
    r.recovery ||
    r.status ||
    r.adherentScar ||
    r.scar ||
    r.date ||
    r.area ||
    r.region
  );

const SIDE_SHORT: Readonly<Record<string, string>> = { Left: 'L', Right: 'R', Bilateral: 'Bil' };

/** Where a history row is, for its summary line: "Hand / fingers · R", in FM "DI Hand / fingers · R". */
export function HistoryWhere({
  area,
  region,
  side,
  segments,
}: {
  area?: string;
  region?: string;
  side?: string;
  /** FM Card 2 only: the FM segment codes ("CA", or "CX / PV" for an older region-only row). Core shows no codes. */
  segments?: readonly string[];
}) {
  const a = cleanAreas([area])[0];
  const code = segments?.join(' / ') ?? '';
  const s = side ? SIDE_SHORT[side] : undefined;
  const name = a
    ? COMPLAINT_AREAS[a].label
    : region && region !== 'Other'
      ? regionLabel(region)
      : region;
  if (!name && !s) return <span className="text-[var(--muted)]">—</span>;
  return (
    <span className="min-w-0 text-label">
      {code && <span className="font-num mr-1 font-semibold">{code}</span>}
      <span className="text-[var(--muted)]">
        {name}
        {s ? ` · ${s}` : ''}
      </span>
    </span>
  );
}
