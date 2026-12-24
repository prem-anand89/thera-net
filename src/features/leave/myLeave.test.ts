import { describe, expect, it } from 'vitest';
import type { LeaveDay, LeaveRequest } from '@/domain/leave';
import { backOn, leaveMarks, shiftMonth, splitLeave, startsIn } from './myLeave';

const leave = (id: string, status: LeaveRequest['status'], dayList: LeaveDay[]): LeaveRequest =>
  ({ id, status, leaveType: 'casual', startDate: dayList[0].date, endDate: dayList[dayList.length - 1].date, dayList }) as LeaveRequest;
const full = (...dates: string[]): LeaveDay[] => dates.map((date) => ({ date, part: 'full' }));
const today = '2026-12-18';

describe('splitLeave', () => {
  it('keeps running leave, late answers and declined future leave in Coming up; the rest is earlier', () => {
    const { upcoming, earlier } = splitLeave(
      [
        leave('later', 'approved', full('2026-12-28')),
        leave('running', 'approved', full('2026-12-17', '2026-12-18')),
        leave('unanswered', 'pending', full('2026-12-10')),
        leave('declined', 'rejected', full('2026-12-24')),
        leave('withdrawn', 'withdrawn', full('2026-12-29')),
        leave('old-no', 'rejected', full('2026-12-02')),
        leave('past', 'approved', full('2026-12-03')),
      ],
      today
    );
    expect(upcoming.map((r) => r.id)).toEqual(['unanswered', 'running', 'declined', 'later']);
    expect(earlier.map((r) => r.id)).toEqual(['withdrawn', 'past', 'old-no']);
  });
});

describe('leaveMarks', () => {
  it('runs one band over a day off inside a leave, without counting that day', () => {
    const m = leaveMarks([leave('a', 'approved', full('2026-12-26', '2026-12-28'))]);
    expect(m.get('2026-12-26')).toMatchObject({ part: 'full', before: false, after: true });
    expect(m.get('2026-12-27')).toMatchObject({ part: null, before: true, after: true });
    expect(m.get('2026-12-28')).toMatchObject({ part: 'full', before: true, after: false });
  });

  it('joins a morning and an afternoon into a full day, and leaves out declined leave', () => {
    const m = leaveMarks([
      leave('a', 'approved', [{ date: '2026-12-21', part: 'am' }]),
      leave('b', 'pending', [{ date: '2026-12-21', part: 'pm' }]),
      leave('c', 'rejected', full('2026-12-22')),
    ]);
    expect(m.get('2026-12-21')).toMatchObject({ part: 'full', waiting: true });
    expect(m.has('2026-12-22')).toBe(false);
  });
});

describe('wording and dates', () => {
  it('says when leave starts', () => {
    const at = (s: string, e = s) => startsIn({ startDate: s, endDate: e }, today);
    expect([at('2026-12-23'), at('2026-12-19'), at(today), at('2026-12-17', '2026-12-19'), at('2026-12-17')]).toEqual(['in 5 days', 'tomorrow', 'today', 'now', null]);
  });

  it('finds the next working day, and none after a morning off', () => {
    const person = { workingOn: (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() === 0 ? [] : [{ start: 540, end: 1080 }]), closedOn: (d: string) => d === '2026-12-28' };
    expect(backOn(leave('a', 'approved', full('2026-12-26')), person)).toBe('2026-12-29');
    expect(backOn(leave('a', 'approved', [{ date: '2026-12-26', part: 'am' }]), person)).toBeNull();
    expect(backOn(leave('a', 'approved', full('2026-12-26')), { workingOn: () => [], closedOn: () => false })).toBeNull();
  });

  it('moves over a year end', () => {
    expect([shiftMonth('2026-12', 1), shiftMonth('2027-01', -1)]).toEqual(['2027-01', '2026-12']);
  });
});
