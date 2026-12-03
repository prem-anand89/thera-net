/**
 * An FM card's header: Core's section look (light teal band, numbered badge, teal title) without folding
 * (owner, 2026-12-03: the FM tables stay open; no collapsed summaries).
 */
import type { ReactNode } from 'react';

export function FmCardHeader({
  number,
  title,
  hint,
  action,
}: {
  number: number;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="-mx-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[var(--teal-mist)] px-3.5 py-2 tab:-mx-4 tab:px-4">
      <span className="font-num inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--teal-light)] text-label font-semibold tabular-nums text-[var(--teal-strong)]">
        {number}
      </span>
      <h3 className="font-display text-base font-semibold leading-tight text-[var(--teal-strong)] tab:text-lg">
        {title}
      </h3>
      {hint && <span className="text-xs text-[var(--muted)]">{hint}</span>}
      {action && <span className="ml-auto">{action}</span>}
    </div>
  );
}
