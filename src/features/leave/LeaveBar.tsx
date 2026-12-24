import { leaveLeft, type LeaveBalance } from '@/domain/leave';

/** Two days or fewer left. */
export const leaveIsLow = (b: LeaveBalance) => leaveLeft(b) <= 2;

/** A year of one leave type as a thin line: solid = days left, striped = waiting for an answer, empty = taken or booked. */
export function LeaveBar({ b, className = '' }: { b: LeaveBalance; className?: string }) {
  const pct = (n: number) => `${b.entitled > 0 ? Math.min(100, (n / b.entitled) * 100) : 0}%`;
  const color = leaveIsLow(b) ? 'var(--amber)' : 'var(--teal)';
  return (
    <span aria-hidden="true" className={`flex h-1 overflow-hidden rounded-full bg-[var(--border)] ${className}`}>
      <span style={{ width: pct(leaveLeft(b)), backgroundColor: color }} />
      <span style={{ width: pct(b.pending), background: `repeating-linear-gradient(90deg, ${color} 0 3px, var(--surface) 3px 6px)` }} />
    </span>
  );
}
