/** The Leave page's toolbar controls, one look for every switch and filter chip (32px tall, the type scale's text-xs). */
export const seg = 'inline-flex overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]';
export const segBtn = (on: boolean) =>
  `inline-flex min-h-8 items-center px-3 text-xs font-semibold ${on ? 'bg-[var(--teal)] text-white' : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'}`;
export const chip = (on: boolean) =>
  `inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${on ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'}`;
/** Round ‹ › and Today beside the title. */
export const navBtn =
  'inline-flex h-8 min-w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--paper)]';
