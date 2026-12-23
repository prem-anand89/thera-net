import { pillSmNeutral } from '@/components/ui';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveRequest } from '@/domain/leave';

type Tone = 'done' | 'waiting' | 'no';
const DOT: Record<Tone, string> = {
  done: 'bg-[var(--teal)] text-white',
  waiting: 'border-[1.5px] border-dashed border-[var(--amber)] bg-[var(--amber-light)]',
  no: 'bg-[var(--rust)] text-white',
};
const WORDS: Record<Tone, string> = { done: 'text-[var(--ink)]', waiting: 'font-medium text-[var(--amber-strong)]', no: 'font-medium text-[var(--rust-text)]' };

/** Where a request has got to: asked, then the answer (or that it is still waiting). */
function progress(r: LeaveRequest, byManager: boolean, dayOf: (iso: string) => string): { tone: Tone; text: string }[] {
  const on = (iso: string | null | undefined) => (iso ? ` ${dayOf(iso)}` : '');
  const answer: { tone: Tone; text: string } =
    r.status === 'pending'
      ? { tone: 'waiting', text: 'Waiting for your manager' }
      : r.status === 'rejected'
        ? { tone: 'no', text: `Not approved${on(r.decidedAt)}` }
        : { tone: 'done', text: `Approved${on(r.decidedAt)}` };
  if (byManager) return r.status === 'approved' ? [{ tone: 'done', text: `Recorded by your manager${on(r.createdAt)}` }] : [{ tone: 'done', text: `Asked for you${on(r.createdAt)}` }, answer];
  return [{ tone: 'done', text: `Asked${on(r.createdAt)}` }, answer];
}

/** One request that is coming up: the date, what it is, how far it has got, and what can still be done. */
export function MyLeaveRequest({
  request: r,
  india,
  byManager,
  when,
  back,
  dayOf,
  onChange,
  onWithdraw,
}: {
  request: LeaveRequest;
  india: boolean;
  /** Recorded by someone else for this person. */
  byManager: boolean;
  /** "in 5 days"; null when it is over. */
  when: string | null;
  /** "Mon 4 Jan", the next working day. */
  back: string | null;
  /** A moment as a clinic day, "18 Dec". */
  dayOf: (iso: string) => string;
  onChange?: () => void;
  onWithdraw?: () => void;
}) {
  const start = new Date(`${r.startDate}T12:00:00Z`);
  const steps = progress(r, byManager, dayOf);
  const off = r.status !== 'rejected';
  return (
    <li className="flex gap-4 py-4 first:pt-2 last:pb-1">
      <span aria-hidden="true" className={`flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-xl ${off ? 'bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'bg-[var(--paper)] text-[var(--muted)]'}`}>
        <span className="font-num font-display text-lg font-semibold leading-tight">{start.getUTCDate()}</span>
        <span className="text-hint">{start.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {leaveRangeLabel(r.startDate, r.endDate)}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
          </h3>
          {off && when && <span className="text-xs text-[var(--muted)]">{when === 'now' ? 'On now' : when.charAt(0).toUpperCase() + when.slice(1)}</span>}
        </div>
        <p className="text-label text-[var(--muted)]">
          {leaveTypeLabel(r.leaveType, india)}
          {off && back && `, back ${back}`}
        </p>
        <ol aria-label="Progress" className="mt-2.5 flex flex-col gap-1.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
          {steps.map((s, i) => (
            <li key={s.text} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true" className="hidden h-px w-8 bg-[var(--border)] sm:block" />}
              <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-caption leading-none ${DOT[s.tone]}`}>
                {s.tone === 'done' ? '✓' : s.tone === 'no' ? '✕' : ''}
              </span>
              <span className={WORDS[s.tone]}>{s.text}</span>
            </li>
          ))}
        </ol>
        {r.status === 'rejected' && r.decisionNote && <p className="mt-2 text-label text-[var(--ink)]">“{r.decisionNote}”</p>}
        {(onChange || onWithdraw) && (
          <div className="mt-3 flex gap-2">
            {onChange && (
              <button type="button" className={pillSmNeutral} onClick={onChange}>
                Change
              </button>
            )}
            {onWithdraw && (
              <button type="button" className={pillSmNeutral} onClick={onWithdraw}>
                Withdraw
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
