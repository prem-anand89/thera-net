import { linkChip } from '@/components/ui';
import { DEFAULT_SHIFT_DRAFT, switchMode, type ShiftDraft, type ShiftMode } from './shiftDraft';
import { minutesToTimeInput, timeInputToMinutes } from './shiftUtils';

const MODES: { value: ShiftMode; label: string; hint: string }[] = [
  { value: 'continuous', label: 'One stretch', hint: 'With an optional lunch' },
  { value: 'split', label: 'Split', hint: 'Two sessions, 2 hours or more apart' },
];

/** Start and end the same for a moment, as a time wheel turns: the lunch stays on screen, and saving waits. */
const EMPTY_LUNCH = -1;

const boxCls = 'min-h-11 w-full max-w-[140px] rounded-lg border px-2 text-base sm:text-sm';
const plainCls = `${boxCls} border-[var(--border)] bg-[var(--surface)]`;
const lunchCls = `${boxCls} border-[var(--amber-strong)]/30 bg-[var(--amber-light)] text-[var(--amber-strong)]`;

/** "9:00 AM to 1:00 PM" as two time boxes, as in the Custom times of the shift sheet. */
function Times({ label, from, to, names, amber = false, onRemove, onChange }: { label: string; from: number; to: number; names: [string, string]; amber?: boolean; onRemove?: () => void; onChange: (from: number, to: number) => void }) {
  const cls = amber ? lunchCls : plainCls;
  // A cleared box gives no time: keep the last one.
  const read = (text: string, then: (m: number) => void) => text && then(timeInputToMinutes(text));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className={`text-label font-medium ${amber ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{label}</span>
        {onRemove && (
          <button type="button" className="inline-flex min-h-8 items-center text-xs font-medium text-[var(--rust)] hover:underline" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input type="time" aria-label={names[0]} className={cls} value={minutesToTimeInput(from)} onChange={(e) => read(e.target.value, (m) => onChange(m, to))} />
        <span className="text-xs text-[var(--muted)]">to</span>
        <input type="time" aria-label={names[1]} className={cls} value={minutesToTimeInput(to)} onChange={(e) => read(e.target.value, (m) => onChange(from, m))} />
      </div>
    </div>
  );
}

/**
 * The times of a shift type, in the two ways clinics run: one stretch with an optional lunch, or a split shift of two
 * sessions. The same panel as Custom times, for adding and editing; `shiftDraft.ts` holds the rules and what is stored.
 */
export function ShiftTimesEditor({ draft, onChange }: { draft: ShiftDraft; onChange: (next: ShiftDraft) => void }) {
  const patch = (p: Partial<ShiftDraft>) => onChange({ ...draft, ...p });
  const addLunch = () => {
    const length = Math.min(60, Math.max(15, Math.floor((draft.end - draft.start) / 4 / 15) * 15));
    const usual = DEFAULT_SHIFT_DRAFT.lunchStart;
    const fits = usual > draft.start && usual + length < draft.end;
    patch({ lunchMinutes: length, lunchStart: fits ? usual : Math.round((draft.start + (draft.end - draft.start - length) / 2) / 15) * 15 });
  };
  return (
    <div className="space-y-2" data-testid="shift-times-editor">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="How the day runs">
        {MODES.map((m) => {
          const on = draft.mode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(switchMode(draft, m.value))}
              className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm ${
                on ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)] ring-1 ring-[var(--teal)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-[var(--muted)]">{MODES.find((m) => m.value === draft.mode)!.hint}</p>
      <div className="space-y-3 rounded-xl bg-[var(--paper)] p-3">
        {draft.mode === 'continuous' ? (
          <>
            <Times label="Works" from={draft.start} to={draft.end} names={['Shift starts', 'Shift ends']} onChange={(start, end) => patch({ start, end })} />
            {draft.lunchMinutes !== 0 ? (
              <Times
                label="Lunch"
                amber
                from={draft.lunchStart}
                to={draft.lunchStart + (draft.lunchMinutes === EMPTY_LUNCH ? 0 : draft.lunchMinutes)}
                names={['Lunch starts', 'Lunch ends']}
                onRemove={() => patch({ lunchMinutes: 0 })}
                // Moving the start keeps the length, so a lunch moves in one go.
                onChange={(from, to) => patch(from !== draft.lunchStart ? { lunchStart: from } : { lunchMinutes: to - from || EMPTY_LUNCH })}
              />
            ) : (
              <button type="button" className={linkChip} onClick={addLunch}>
                + Add a lunch
              </button>
            )}
          </>
        ) : (
          <>
            <Times label="First session" from={draft.s1Start} to={draft.s1End} names={['First session starts', 'First session ends']} onChange={(s1Start, s1End) => patch({ s1Start, s1End })} />
            <Times label="Second session" from={draft.s2Start} to={draft.s2End} names={['Second session starts', 'Second session ends']} onChange={(s2Start, s2End) => patch({ s2Start, s2End })} />
          </>
        )}
      </div>
    </div>
  );
}
