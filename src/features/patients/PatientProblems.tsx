/** The patient's problems on the Patient Profile: each with its own status and pain scores. Read-only: set in the notes. */
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Pill, linkChip } from '@/components/ui';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import type { Problem } from '@/domain/problems';

/** Scores listed under Details; the header line keeps first → last. */
const SCORES_SHOWN = 6;

export function PatientProblems({ problems }: { problems: readonly Problem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  if (problems.length === 0) return null;
  const settled = problems.filter((p) => p.status === 'settled').length;
  const active = problems.length - settled;
  const shown = problems.filter((p) => p.status === 'active' || showSettled || active === 0);

  return (
    <section
      aria-label="Problems"
      className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-sm font-semibold text-[var(--ink)]">Problems</h2>
        {settled > 0 && active > 0 && (
          <Button type="button" aria-expanded={showSettled} className={linkChip} onClick={() => setShowSettled((v) => !v)}>
            {showSettled ? 'Hide settled' : `Settled (${settled})`}
          </Button>
        )}
      </div>
      <ul className="mt-1 divide-y divide-[var(--border)]">
        {shown.map((p) => {
          const first = p.pain[0];
          const last = p.pain[p.pain.length - 1];
          const began = [p.onset?.toLowerCase(), p.since].filter(Boolean).join(', ');
          return (
            <li key={p.key} data-testid="patient-problem" className="py-2.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--ink)]">
                    {p.label}
                    <Pill tone={p.status === 'active' ? 'green' : 'slate'}>{p.status === 'active' ? 'Active' : 'Settled'}</Pill>
                  </span>
                  <span className="text-[var(--muted)]">
                    {[
                      p.main && active > 1 ? 'Main problem' : '',
                      `${p.lastFrom === 'session' ? 'Last treated' : 'Assessed'} ${formatDateDMOrYear(p.lastOn)}`,
                      last ? `Pain\u00a0${p.pain.length > 1 ? `${first.value}\u00a0→\u00a0` : ''}${last.value}` : '',
                      p.linkedTo ? `Linked to ${p.linkedTo.label}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                {(p.pain.length > 1 || began) && (
                  <Button
                    type="button"
                    aria-expanded={open === p.key}
                    aria-label={`${p.label} details`}
                    className={`${linkChip} shrink-0`}
                    onClick={() => setOpen((k) => (k === p.key ? null : p.key))}
                  >
                    {open === p.key ? 'Close' : 'Details'}
                  </Button>
                )}
              </div>
              {open === p.key && (
                <div className="mt-2 space-y-1.5 text-[var(--ink)]">
                  {p.pain.length > 1 && (
                    <ul className="flex flex-wrap gap-1.5" aria-label={`${p.label} pain scores`}>
                      {p.pain.slice(-SCORES_SHOWN).map((s, i) => (
                        <li key={i} className="font-num rounded-md bg-[var(--paper)] px-2 py-1">
                          <strong>{s.value}</strong> <span className="text-[var(--muted)]">{formatDateDMOrYear(s.date)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {began && <p>Began: {began}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
