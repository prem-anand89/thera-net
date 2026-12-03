/**
 * Controls shared by a History row in the Core History section and in FM Card 2, so the two never drift apart
 * (owner, 2026-12-03): one-tap side pills, recovery / past-pain status pills, "+ Scar", residual tags, type badge.
 */
import { useState } from 'react';
import { RESIDUAL_TAGS } from '@/domain/assessment/payload';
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
    <span role="group" aria-label={`${label} side`} className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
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
 * The outcome line of a row, under the detail: recovery pills (Surgery / Injury) or status pills (Past pain), then
 * "Adherent scar" / "+ Scar" and, while something is left, the residual tags.
 *  - Surgery: Adherent scar is always offered.
 *  - Injury: a quiet dashed "+ Scar", shown as "Adherent scar" once chosen or while Residual issues / Still symptomatic is picked.
 * Once an outcome is marked the pills fold into one summary line (owner, 2026-12-03): the outcome badge, any residual
 * tags, the scar chip (still tappable) and Edit. Residual issues / Still symptomatic stay open for the tags until
 * Done; a row opened with its tags already chosen starts folded.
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
  const [editing, setEditing] = useState(false);
  const [acked, setAcked] = useState(left && residual.length > 0);
  const marked = kind === 'Past pain' ? Boolean(status) : Boolean(recovery);
  const folded = marked && !editing && (kind === 'Past pain' || !left || acked);

  if (kind === 'Past pain') {
    if (folded) {
      const p = PAIN_STATUS.find((x) => x.value === status);
      return (
        <div className="flex flex-wrap items-center gap-1" data-testid="history-outcome-summary">
          <ChipButton tone={p?.tone ?? 'neutral'} selected disabled={disabled} onClick={() => setEditing(true)}>
            {status}
          </ChipButton>
          <EditLink label={label} disabled={disabled} onClick={() => setEditing(true)} />
        </div>
      );
    }
    return (
      <div role="group" aria-label={`${label} status`} className="flex flex-wrap items-center gap-1">
        {PAIN_STATUS.map((p) => (
          <ChipButton
            key={p.value}
            tone={p.tone}
            selected={status === p.value}
            disabled={disabled}
            onClick={() => {
              onPatch({ status: status === p.value ? undefined : p.value });
              if (status !== p.value) setEditing(false);
            }}
          >
            {p.value}
          </ChipButton>
        ))}
      </div>
    );
  }
  const scarFull = kind === 'Surgery' || scar || left;
  const scarChip = (
    <ChipButton selected={scar} dashed={!scarFull} disabled={disabled} onClick={() => onPatch({ adherentScar: scar ? undefined : true })}>
      {scarFull ? 'Adherent scar' : '+ Scar'}
    </ChipButton>
  );
  if (folded) {
    const r = RECOVERY.find((x) => x.value === recovery);
    return (
      <div className="flex flex-wrap items-center gap-1" data-testid="history-outcome-summary">
        <ChipButton tone={r?.tone ?? 'neutral'} selected disabled={disabled} onClick={() => setEditing(true)}>
          {r?.label ?? recovery}
        </ChipButton>
        {residual.map((t) => (
          <span key={t} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11.5px] text-[var(--muted)]">
            {t}
          </span>
        ))}
        {scarChip}
        <EditLink label={label} disabled={disabled} onClick={() => setEditing(true)} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div role="group" aria-label={`${label} recovery`} className="flex flex-wrap items-center gap-1">
        {RECOVERY.map((p) => (
          <ChipButton
            key={p.value}
            tone={p.tone}
            selected={recovery === p.value}
            disabled={disabled}
            onClick={() => {
              onPatch(recoveryPatch(p.value, recovery));
              if (recovery !== p.value) {
                setAcked(false);
                // Recovered folds at once; Residual issues / Still symptomatic stay open for the tags.
                setEditing(p.value === 'Partial' || p.value === 'Ongoing');
              }
            }}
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
      <div role="group" aria-label={`${label} residual`} className="flex flex-wrap items-center gap-1">
        {scarChip}
        {left &&
          RESIDUAL_TAGS.map((tag) => (
            <ChipButton
              key={tag}
              selected={residual.includes(tag)}
              disabled={disabled}
              onClick={() => {
                const next = residual.includes(tag) ? residual.filter((t) => t !== tag) : [...residual, tag];
                onPatch({ residual: next.length ? next : undefined });
              }}
            >
              {tag}
            </ChipButton>
          ))}
      </div>
      {recovery && (
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label} outcome done`}
          onClick={() => {
            setAcked(true);
            setEditing(false);
          }}
          className="min-h-7 rounded-full px-2.5 text-xs font-semibold text-[var(--teal)] hover:underline disabled:opacity-50"
        >
          Done ✓
        </button>
      )}
    </div>
  );
}

function EditLink({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`Edit ${label} outcome`}
      onClick={onClick}
      className="min-h-7 rounded-full px-2 text-xs font-semibold text-[var(--teal)] hover:underline disabled:opacity-50"
    >
      Edit
    </button>
  );
}
