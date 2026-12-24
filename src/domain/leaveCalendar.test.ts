import { describe, expect, it } from 'vitest';
import type { LeaveDay, LeaveRequest, LeaveType } from './leave';
import {
  absenceItems, clipToRange, coverFor, itemsFromRequests, layoutPersonBars, layoutWeekBars, leaveTypeCode, leaveTypeWord, monthSummary, monthWeeks, shortDays, staleLeave, summaryText,
  type CalendarItem,
} from './leaveCalendar';

const item = (o: Partial<CalendarItem> = {}): CalendarItem => ({ id: 'i', personKey: 't:1', kind: 'leave', start: '2026-12-22', end: '2026-12-22', part: 'full', waiting: false, ...o });
const req = (o: Partial<LeaveRequest> & { dayList: LeaveDay[] }): LeaveRequest => ({
  id: 'r', clinicId: 'c', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: o.dayList[0].date, endDate: o.dayList[o.dayList.length - 1].date,
  days: o.dayList.length, reason: null, status: 'approved', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', ...o,
});
const full = (...dates: string[]): LeaveDay[] => dates.map((date) => ({ date, part: 'full' as const }));
const three = [{ key: 't:1', worksOn: () => true }, { key: 't:2', worksOn: () => true }, { key: 't:3', worksOn: () => true }];

describe('type codes', () => {
  it('follow the country', () => {
    expect(leaveTypeCode('unpaid', true)).toBe('LOP');
    expect(leaveTypeCode('earned', false)).toBe('AL');
    expect(leaveTypeWord('comp_off', true)).toBe('Comp off');
    expect(leaveTypeWord('casual', false)).toBe('Personal');
  });
});

describe('itemsFromRequests', () => {
  it('keeps approved and pending, trims to the counted days, and reads a single half day', () => {
    const rows = [
      req({ id: 'a', dayList: full('2026-12-23', '2026-12-24') , startDate: '2026-12-21', endDate: '2026-12-26' }),
      req({ id: 'b', status: 'pending', dayList: [{ date: '2026-12-22', part: 'am' }] }),
      req({ id: 'c', status: 'rejected', dayList: full('2026-12-22') }),
    ];
    const out = itemsFromRequests(rows, () => 't:1');
    expect(out.map((x) => x.id)).toEqual(['a', 'b']);
    expect(out[0]).toMatchObject({ start: '2026-12-23', end: '2026-12-24', part: 'full', waiting: false });
    expect(out[1]).toMatchObject({ part: 'am', waiting: true });
  });
});

describe('monthWeeks', () => {
  it('December 2026 has 5 Monday-first weeks, starting with a blank Monday', () => {
    const w = monthWeeks('2026-12');
    expect(w).toHaveLength(5);
    expect(w[0][0]).toBeNull();
    expect(w[0][1]).toBe('2026-12-01');
    expect(w[4][3]).toBe('2026-12-31');
    expect(w[4][4]).toBeNull();
  });
});

describe('layoutWeekBars', () => {
  it('a leave crossing Sunday is one bar per week with continuation marks', () => {
    const it1 = item({ start: '2026-12-24', end: '2026-12-29' });
    const [a] = layoutWeekBars(monthWeeks('2026-12')[3], [it1]);
    expect(a).toMatchObject({ col0: 3, col1: 6, contLeft: false, contRight: true });
    const [b] = layoutWeekBars(monthWeeks('2026-12')[4], [it1]);
    expect(b).toMatchObject({ col0: 0, col1: 1, contLeft: true, contRight: false });
  });
  it('two leaves on the same day take different lanes', () => {
    const bars = layoutWeekBars(monthWeeks('2026-12')[3], [item({ id: 'a', start: '2026-12-23', end: '2026-12-24' }), item({ id: 'b', start: '2026-12-23', end: '2026-12-23' })]);
    expect(new Set(bars.map((x) => x.lane)).size).toBe(2);
  });
  it('leaves that do not overlap share a lane; absences come after leave', () => {
    const bars = layoutWeekBars(monthWeeks('2026-12')[3], [
      item({ id: 'x', kind: 'absent', start: '2026-12-21', end: '2026-12-21' }),
      item({ id: 'a', start: '2026-12-21', end: '2026-12-22' }),
      item({ id: 'b', start: '2026-12-24', end: '2026-12-24' }),
    ]);
    expect(bars.find((x) => x.item.id === 'a')!.lane).toBe(0);
    expect(bars.find((x) => x.item.id === 'b')!.lane).toBe(0);
    expect(bars.find((x) => x.item.id === 'x')!.lane).toBe(1);
  });
  it('an item outside the week is left out', () => {
    expect(layoutWeekBars(monthWeeks('2026-12')[0], [item({ start: '2026-12-22', end: '2026-12-22' })])).toEqual([]);
  });
});

describe('clipToRange', () => {
  it('a leave across the month edge is clipped, not dropped', () => {
    expect(clipToRange(item({ start: '2026-12-30', end: '2027-01-02' }), '2026-12-01', '2026-12-31')).toMatchObject({ start: '2026-12-30', end: '2026-12-31' });
    expect(clipToRange(item({ start: '2027-01-02', end: '2027-01-03' }), '2026-12-01', '2026-12-31')).toBeNull();
  });
});

describe('layoutPersonBars', () => {
  it('morning and afternoon leave on one day sit side by side', () => {
    const bars = layoutPersonBars(['2026-12-22'], [item({ id: 'am', part: 'am' }), item({ id: 'pm', part: 'pm' })]);
    expect(bars.map((b) => [b.col0, b.col1])).toEqual([[0, 1], [1, 2]]);
  });
  it('a full multi-day leave spans two columns a day and is clipped to the days shown', () => {
    const days = ['2026-12-21', '2026-12-22', '2026-12-23'];
    const [b] = layoutPersonBars(days, [item({ start: '2026-12-20', end: '2026-12-22' })]);
    expect([b.col0, b.col1]).toEqual([0, 4]);
  });
});

describe('coverFor', () => {
  it('counts therapists only; waiting lowers only the after-approval number; half days count 0.5', () => {
    const items = [item({ id: 'a', personKey: 't:1', start: '2026-12-23', end: '2026-12-23' }), item({ id: 'b', personKey: 't:2', start: '2026-12-23', end: '2026-12-23', part: 'am', waiting: true })];
    expect(coverFor(['2026-12-23'], three, items)[0]).toEqual({ date: '2026-12-23', inNow: 2, ifApproved: 1.5 });
  });
  it('someone not working that day is not counted, and someone absent was not in', () => {
    const t = [{ key: 't:1', worksOn: () => false }, { key: 't:2', worksOn: () => true }, { key: 't:3', worksOn: () => true }];
    expect(coverFor(['d'], t, [item({ kind: 'absent', personKey: 't:2', start: 'd', end: 'd' })])[0]).toEqual({ date: 'd', inNow: 1, ifApproved: 1 });
  });
});

describe('shortDays', () => {
  it('no minimum, no short days', () => {
    expect(shortDays([{ date: 'd', inNow: 1, ifApproved: 0 }], null)).toEqual([]);
    expect(shortDays([{ date: 'd', inNow: 3, ifApproved: 2 }], 3)).toEqual(['d']);
  });
});

describe('absenceItems', () => {
  it('become one-day absent items', () => {
    expect(absenceItems([{ personKey: 's:9', date: '2026-12-17' }])).toEqual([expect.objectContaining({ id: 'absent:s:9:2026-12-17', kind: 'absent', start: '2026-12-17', end: '2026-12-17' })]);
  });
});

describe('month summary', () => {
  const types: LeaveType[] = ['earned'];
  it('counts only days inside the month, by type, plus waiting and absent', () => {
    const el = req({ id: 'e', leaveType: types[0], dayList: full('2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02') });
    const cl = req({ id: 'c', leaveType: 'casual', status: 'pending', dayList: [{ date: '2026-12-10', part: 'am' }] });
    const items = [...itemsFromRequests([el, cl], () => 't:1'), ...absenceItems([{ personKey: 't:1', date: '2026-12-17' }])];
    const s = monthSummary('t:1', '2026-12', items, true);
    expect(s).toEqual({ byType: [{ code: 'EL', days: 2 }], waitingDays: 0.5, absentDays: 1 });
  });
  it('text', () => {
    expect(summaryText({ byType: [{ code: 'CL', days: 2 }, { code: 'SL', days: 0.5 }], waitingDays: 1, absentDays: 0 })).toEqual({ main: 'CL 2 · SL ½', waiting: '+1 to approve', absent: null });
    expect(summaryText({ byType: [], waitingDays: 0, absentDays: 1 })).toEqual({ main: 'No leave', waiting: null, absent: '1 absent' });
    expect(summaryText({ byType: [{ code: 'CL', days: 2.5 }], waitingDays: 0, absentDays: 0 }).main).toBe('CL 2½');
  });
});

describe('staleLeave', () => {
  // Kiran works Mon–Sat 9 to 5; the off day moved from Wednesday to Thursday after the leave was asked for.
  const offThu = { key: 't:t1', workingOn: (d: string) => (new Date(`${d}T00:00:00`).getDay() === 4 || new Date(`${d}T00:00:00`).getDay() === 0 ? [] : [{ start: 540, end: 1020 }]), closedOn: () => false };
  const asked = req({ dayList: full('2027-01-05', '2027-01-07', '2027-01-08', '2027-01-09'), startDate: '2027-01-05', endDate: '2027-01-09', updatedAt: 'u1' });

  it('recounts a leave whose days no longer match the shift', () => {
    const out = staleLeave([asked], [offThu], '2027-01-01');
    expect(out).toHaveLength(1);
    expect(out[0].days.map((d) => d.date)).toEqual(['2027-01-05', '2027-01-06', '2027-01-08', '2027-01-09']);
    expect(out[0].before).toBe(4);
    expect(out[0].after).toBe(4);
  });

  it('leaves out a leave whose days all match', () => {
    const ok = req({ dayList: full('2027-01-05', '2027-01-06', '2027-01-08', '2027-01-09'), startDate: '2027-01-05', endDate: '2027-01-09' });
    expect(staleLeave([ok], [offThu], '2027-01-01')).toEqual([]);
  });

  it('never changes days before today', () => {
    const out = staleLeave([asked], [offThu], '2027-01-07');
    expect(out[0].days.map((d) => d.date)).toEqual(['2027-01-05', '2027-01-08', '2027-01-09']);
    expect(out[0].after).toBe(3);
  });

  it('skips leave that has ended, closed requests and people not on the roster', () => {
    expect(staleLeave([asked], [offThu], '2027-01-10')).toEqual([]);
    expect(staleLeave([{ ...asked, status: 'rejected' }], [offThu], '2027-01-01')).toEqual([]);
    expect(staleLeave([asked], [], '2027-01-01')).toEqual([]);
  });

  it('keeps the half of a single-day half-day leave', () => {
    const half = req({ dayList: [{ date: '2027-01-07', part: 'am' }], startDate: '2027-01-07', endDate: '2027-01-07' });
    const out = staleLeave([half], [offThu], '2027-01-01');
    expect(out[0].days).toEqual([]);
    expect(out[0].after).toBe(0);
    const onWed = req({ dayList: [{ date: '2027-01-06', part: 'pm' }], startDate: '2027-01-06', endDate: '2027-01-06' });
    expect(staleLeave([onWed], [offThu], '2027-01-01')).toEqual([]);
  });
});
