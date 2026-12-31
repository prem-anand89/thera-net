import { useState } from 'react';
import { Button } from '@/components/Button';
import { ChipButton, FieldRow, revealChipSmCls } from './AssessmentControls';

/**
 * "Rest normal": after noting what is wrong, marks the other movements or muscles of the region in one go. It lists exactly
 * what it will write, and anything not tested can be taken off first, because the note says each one was examined.
 */
export function RestNormal({ names, normal, onMark }: {
  /** Still empty, by the name shown. */
  names: readonly string[];
  /** "full" / "5/5". */
  normal: string;
  onMark: (names: string[]) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [off, setOff] = useState<readonly string[]>([]);
  if (names.length === 0) return null;
  const picked = names.filter((n) => !off.includes(n));
  if (!asking) {
    return (
      <Button type="button" className={revealChipSmCls} onClick={() => { setOff([]); setAsking(true); }}>
        Rest normal
      </Button>
    );
  }
  return (
    <div role="group" aria-label={`Rest ${normal}`} data-testid="rest-normal" className="w-full space-y-2 rounded-lg bg-[var(--teal-mist)] px-3 py-2.5">
      <p className="text-label text-[var(--ink)]">These go in the note as tested and {normal}. Take off any you didn&apos;t test.</p>
      <div className="flex flex-wrap gap-1.5">
        {names.map((n) => (
          <ChipButton key={n} selected={!off.includes(n)} onClick={() => setOff((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]))}>
            {n}
          </ChipButton>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ChipButton selected disabled={picked.length === 0} onClick={() => { onMark(picked); setAsking(false); }}>
          Mark {picked.length} as {normal}
        </ChipButton>
        <Button type="button" className="px-1.5 py-1 text-xs font-medium text-[var(--teal-strong)] hover:underline" onClick={() => setAsking(false)}>Cancel</Button>
      </div>
    </div>
  );
}

/** Rows that say only "normal", on one line until someone wants to change one. */
export function NormalLine({ label, names, onEdit, onClear }: { label: string; names: readonly string[]; onEdit: () => void; onClear: () => void }) {
  const link = 'px-1 py-0.5 text-xs font-medium text-[var(--teal-strong)] hover:underline';
  return (
    <FieldRow label={label} testId="normal-line">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--ink)]">
        <span>{names.join(', ')}</span>
        <Button type="button" className={link} onClick={onEdit}>Change</Button>
        <Button type="button" className={link} onClick={onClear}>Clear</Button>
      </p>
    </FieldRow>
  );
}
