/** Sport tests on paper, in the same dress as the note's Movement & strength table: a band per kind of test, one line each. */
import { Fragment } from 'react';
import type { TestPrintRow } from '@/domain/sports/printRows';
import { groupTests } from '@/domain/sports/printRows';

export interface SportsResultsHeads { right: string; left: string; difference: string }

export function SportsResultsTable({ rows, heads, complaintSide, testId = 'print-tests' }: {
  rows: readonly TestPrintRow[];
  heads?: Partial<SportsResultsHeads>;
  complaintSide?: 'R' | 'L';
  testId?: string;
}) {
  // Only ACL has agreed targets; without one there is no Target or Result column, and nothing reads as pass or fail.
  const judged = rows.some((r) => r.target);
  const span = judged ? 6 : 5;
  const th = 'py-1.5 font-semibold';
  const side = (s: 'R' | 'L', label: string) => (
    <span className="inline-flex items-center justify-end gap-1">
      {complaintSide === s && <span aria-label="main complaint side" className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--teal)]" />}
      {label}
    </span>
  );
  return (
    <div className="ap-mx">
      <table className="w-full border-collapse text-[11px] leading-[1.4]" data-testid={testId}>
        <thead>
          <tr className="border-b border-[var(--border)] text-[9.5px] uppercase tracking-[0.07em] text-[var(--muted)]">
            <th className={`${th} pr-[18px] text-left`}>Test</th>
            <th className={`${th} w-[1%] min-w-[58px] whitespace-nowrap text-right`}>{side('R', heads?.right ?? 'R')}</th>
            <th className={`${th} w-[1%] min-w-[58px] whitespace-nowrap pl-[18px] text-right`}>{side('L', heads?.left ?? 'L')}</th>
            <th className={`${th} w-[1%] whitespace-nowrap pl-[24px] text-left`}>{heads?.difference ?? (judged ? 'Symmetry' : 'Difference')}</th>
            {judged && <th className={`${th} w-[1%] whitespace-nowrap pl-[24px] text-left`}>Target</th>}
            <th className={`${th} ${judged ? 'w-[1%] whitespace-nowrap pl-[24px]' : 'w-[12%]'} text-left`}>{judged ? 'Result' : ''}</th>
          </tr>
        </thead>
        <tbody>
          {groupTests(rows).map((g) => (
            <Fragment key={g.title}>
              <tr className="ap-reg bg-[var(--teal-mist)]">
                <td colSpan={span} className="border-y border-l-2 border-[var(--teal-light)] border-l-[var(--teal)] py-1 pl-1.5 pr-2 text-[9.5px] font-bold uppercase tracking-[0.1em] text-[var(--teal-deep)]">{g.title}</td>
              </tr>
              {g.rows.map((r, i) => (
                <tr key={`${r.test}-${i}`} className="break-inside-avoid border-b border-[var(--border)]/70 align-top">
                  <td className="py-1.5 pr-[18px] font-medium text-[var(--ink)]">
                    {r.test}
                    {r.note && <span className="block text-[10px] font-normal text-[var(--muted)]">{r.note}</span>}
                  </td>
                  {r.right || r.left ? (
                    <>
                      <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{r.right ?? '—'}</td>
                      <td className="whitespace-nowrap py-1.5 pl-[18px] text-right tabular-nums">{r.left ?? '—'}</td>
                    </>
                  ) : (
                    <td colSpan={2} className="py-1.5 text-center tabular-nums">{r.single || '—'}</td>
                  )}
                  <td className={`whitespace-nowrap py-1.5 pl-[24px] tabular-nums ${r.wide ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>{r.difference ?? ''}</td>
                  {judged && <td className="whitespace-nowrap py-1.5 pl-[24px] text-[var(--muted)]">{r.target ?? ''}</td>}
                  <td className={`whitespace-nowrap py-1.5 text-left ${judged ? 'pl-[24px]' : ''} ${r.poor ? 'font-semibold text-[var(--rust)]' : ''}`}>{judged ? r.result ?? '' : ''}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
