/** Pills of the condition card and the test day: a full tap area on touch, compact with a mouse. */
const base =
  'inline-flex min-h-9 items-center justify-center gap-1 rounded-full border px-3.5 text-label font-medium transition-colors disabled:opacity-50 pointer-coarse:min-h-11';
export const goalPill = `${base} border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]`;
export const goalPillAccent = `${base} border-[var(--teal)] bg-[var(--surface)] text-[var(--teal-strong)] hover:bg-[var(--teal-light)]`;
export const goalPillPrimary = `${base} border-[var(--teal)] bg-[var(--teal)] font-semibold text-white hover:bg-[var(--teal-strong)]`;
/** One of a set of choices. */
export const goalChoice = (on: boolean): string =>
  `${base} ${on ? 'border-[var(--teal-mid)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'}`;
