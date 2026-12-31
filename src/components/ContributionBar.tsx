import { useState } from 'react';
import { formatAmount, type Paise } from '@/domain/money';
import { segOption, segTrack } from '@/components/ui';
import { SERIES_COLORS } from '@/components/chartColors';

export interface Contributor {
  name: string;
  netPaise: number;
  billedPaise: number;
}

/** The colour of the n-th person, the same in the bar and beside their name over the charts. */
export const contributorColor = (i: number) => SERIES_COLORS[i] ?? 'var(--slate)';

/**
 * Each therapist's part of the clinic's revenue for the month, as one bar. Net is the default: a package's money
 * follows the sessions there, while billed puts the whole package on whoever billed it.
 */
export function ContributionBar({ people, label, selected, onSelect }: { people: Contributor[]; label?: string; selected?: string | null; onSelect?: (name: string) => void }) {
  const [basis, setBasis] = useState<'net' | 'billed'>('net');
  const amount = (p: Contributor) => (basis === 'net' ? p.netPaise : p.billedPaise);
  const total = people.reduce((sum, p) => sum + Math.max(0, amount(p)), 0);
  if (total <= 0) return null;
  // The colour belongs to the person, whichever way the bar is sorted.
  const rows = people
    .map((p, i) => ({ ...p, color: contributorColor(i), share: Math.max(0, amount(p)) / total }))
    .filter((p) => amount(p) !== 0)
    .sort((a, b) => b.share - a.share);

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4" aria-label="Contribution to revenue">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--ink)]">
          Contribution to revenue
          <span className="ml-2 text-xs font-normal text-[var(--muted)]">
            {label ? `${label}, ` : ''}
            {formatAmount((Math.round(total / 100) * 100) as Paise)}
          </span>
        </h3>
        <div className={segTrack} role="group" aria-label="Revenue shown as">
          {(['net', 'billed'] as const).map((b) => (
            <button key={b} type="button" className={segOption(basis === b)} aria-pressed={basis === b} onClick={() => setBasis(b)}>
              {b === 'net' ? 'Net' : 'Billed'}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex h-6 gap-0.5 overflow-hidden rounded-md" aria-hidden="true">
        {rows.map((p) => (
          <span key={p.name} style={{ width: `${p.share * 100}%`, background: p.color, opacity: selected && selected !== p.name ? 0.55 : 1 }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-1.5 gap-y-1">
        {rows.map((p) => (
          <li key={p.name}>
            <button
              type="button"
              className={`flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-[var(--ink)] ${selected === p.name ? 'bg-[var(--teal-light)] font-semibold' : 'hover:bg-[var(--paper)]'}`}
              aria-pressed={selected === p.name}
              onClick={() => onSelect?.(p.name)}
            >
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
              {p.name}
              <span className="font-num font-semibold tabular-nums">{Math.round(p.share * 100)}%</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-[var(--muted)]">
        {basis === 'net'
          ? 'Net: what the clinic keeps, with package sessions and shared visits credited to the therapist who gave them.'
          : 'Billed: the bill amount, with a package counted in full for the therapist who billed it.'}
      </p>
    </section>
  );
}
