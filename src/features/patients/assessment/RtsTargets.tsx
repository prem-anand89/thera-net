import { useState } from 'react';
import { Button } from '@/components/Button';
import type { RtsTargetStatus } from '@/domain/sports/aclTemplate';

/** Where the athlete stands against the return-to-sport criteria, folded to one line until the last phase asks for them. */
export function RtsTargets({ targets }: { targets: readonly RtsTargetStatus[] }) {
  const [open, setOpen] = useState(false);
  const met = targets.filter((t) => t.met).length;
  return (
    <div data-testid="rts-targets" className="mt-3">
      <Button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left hover:bg-[var(--paper)]"
      >
        <span>
          <span className="block text-sm font-semibold text-[var(--ink)]">Return-to-sport targets</span>
          <span className="block text-caption text-[var(--muted)]">{met} of {targets.length} at target</span>
        </span>
        <span className="text-label font-medium text-[var(--muted)]">{open ? 'Hide' : 'Show'}</span>
      </Button>
      {open && (
        <>
          <ul className="mt-1 divide-y divide-[var(--border)]">{targets.map((t) => <Target key={t.id} t={t} />)}</ul>
          <p className="mt-1 text-caption text-[var(--muted)]">Strength and hops are a percent of the other leg. The line marks the target.</p>
        </>
      )}
    </div>
  );
}

function Target({ t }: { t: RtsTargetStatus }) {
  const tested = t.latest !== undefined;
  const text = t.unit === '%' ? `${t.latest}%` : String(t.latest);
  return (
    <li data-testid={`rts-${t.id}`} data-met={t.met ? 'true' : undefined} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2 text-sm tab:grid-cols-[minmax(0,190px)_minmax(0,1fr)_minmax(150px,auto)]">
      <span className={tested ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink)]'}>{t.label}</span>
      {tested && t.bar ? (
        <span aria-hidden="true" className="relative col-span-2 row-start-2 h-2.5 rounded-full bg-[var(--teal-light)] tab:col-span-1 tab:row-start-1 tab:col-start-2">
          <span className={`block h-full rounded-full ${t.met ? 'bg-[var(--teal)]' : 'bg-[var(--teal-mid)]'}`} style={{ width: `${Math.min(100, Math.max(0, t.latest!))}%` }} />
          <span className="absolute -inset-y-1 w-0.5 bg-[var(--rust)]" style={{ left: `${t.target}%` }} />
        </span>
      ) : <span className="hidden tab:block" />}
      <span className="text-right tabular-nums">
        {tested
          ? <><span className="font-semibold text-[var(--ink)]">{text}{t.met ? ' ✓' : ''}</span> <span className="text-caption text-[var(--muted)]">{t.need}</span></>
          : <span className="text-caption text-[var(--muted)]">{t.waitingText ?? 'ready to test'}</span>}
      </span>
    </li>
  );
}
