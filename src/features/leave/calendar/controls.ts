/** The Leave page's toolbar controls: the shared joined switch, filter chips and the round ‹ › / Today (32px, text-xs). */
export { segGroup as seg, segBtn } from '@/components/ui';
export const chip = (on: boolean) =>
  `inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${on ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'}`;
/** Round ‹ › and Today beside the title. */
export const navBtn =
  'inline-flex h-8 min-w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--paper)]';
