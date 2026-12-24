import { describe, expect, it } from 'vitest';
import type { LeaveRequest } from './leave';
import { changedAfter, dayRatePaise, lossItems, lossNote, noLongerLost } from './lossOfPay';
import type { LossDay, PayAdjustment } from './payAdjustments';

const NOV = { year: 2026, month: 11 };
const DEC = { year: 2026, month: 12 };
const SALARY = 4200000;

const span = (from: number, to: number, ym = '2026-11') => Array.from({ length: to - from + 1 }, (_, i) => `${ym}-${String(from + i).padStart(2, '0')}`);
const leave = (dates: string[], over: Partial<LeaveRequest> = {}): LeaveRequest => ({
  id: 'l1', clinicId: 'c', therapistId: 't1', staffId: null, leaveType: 'unpaid', startDate: dates[0], endDate: dates[dates.length - 1], days: dates.length,
  dayList: dates.map((date) => ({ date, part: 'full' })), reason: null, status: 'approved', requestedBy: null, decidedBy: null,
  decidedAt: '2026-11-10T06:00:00.000Z', createdAt: '2026-11-09T06:00:00.000Z', updatedAt: '2026-11-10T06:00:00.000Z', ...over,
});
const row = (days: LossDay[] | null, over: Partial<PayAdjustment> = {}): PayAdjustment => ({
  id: 'a1', clinicId: 'c', therapistId: 't1', year: 2026, month: 11, kind: 'loss_of_pay', amountPaise: 1, note: null, days, deleted: false, updatedAt: 'x', ...over,
});
const items = (over: Partial<Parameters<typeof lossItems>[0]> = {}) =>
  lossItems({ therapistId: 't1', month: NOV, salaryPaise: SALARY, leave: [], absentDates: [], taken: [], ...over });
const unpaid = (date: string, part: LossDay['part'] = 'full'): LossDay => ({ date, part, why: 'unpaid' });
const absent = (date: string): LossDay => ({ date, part: 'full', why: 'absent' });

describe('lossItems', () => {
  it('one day is the fixed pay divided by the calendar days in that month, in whole rupees', () => {
    const got = items({ leave: [leave(['2026-11-12', '2026-11-13'])], absentDates: ['2026-11-21'] });
    expect(got.map((i) => [i.why, i.count, i.amountPaise])).toEqual([['unpaid', 2, 280000], ['absent', 1, 140000]]);
    expect(got[0].days).toEqual([unpaid('2026-11-12'), unpaid('2026-11-13')]);
    expect(dayRatePaise(SALARY, NOV)).toBe(140000);
    expect(items({ month: DEC, leave: [leave(['2026-12-03'])] })[0].amountPaise).toBe(135500);
  });

  it('a half day is half a day', () => {
    const got = items({ leave: [leave(['2026-11-12'], { dayList: [{ date: '2026-11-12', part: 'am' }] })] });
    expect(got[0]).toMatchObject({ count: 0.5, amountPaise: 70000 });
  });

  it('a whole month without pay is exactly the fixed pay', () => {
    expect(items({ leave: [leave(span(1, 30))] })[0].amountPaise).toBe(SALARY);
    expect(items({ month: DEC, leave: [leave(span(1, 31, '2026-12'))] })[0].amountPaise).toBe(SALARY);
  });

  it('a leave across two months gives each month its own days at its own rate', () => {
    const l = leave(['2026-11-28', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(items({ leave: [l] })[0]).toMatchObject({ count: 2, amountPaise: 280000 });
    expect(items({ month: DEC, leave: [l] })[0]).toMatchObject({ count: 2, amountPaise: 271000 });
  });

  it('only approved unpaid leave of this therapist counts', () => {
    const d = ['2026-11-12'];
    expect(items({ leave: [
      leave(d, { status: 'pending' }), leave(d, { status: 'cancelled' }), leave(d, { leaveType: 'casual' }), leave(d, { leaveType: 'sick' }),
      leave(d, { leaveType: 'earned' }), leave(d, { therapistId: 't2' }), leave(d, { therapistId: null, staffId: 't1' }),
    ] })).toEqual([]);
  });

  it('a day already deducted is not offered again, whichever month took it', () => {
    const l = leave(['2026-11-12', '2026-11-13']);
    expect(items({ leave: [l], taken: [row([unpaid('2026-11-13')], { month: 12 })] })[0].days).toEqual([unpaid('2026-11-12')]);
    expect(items({ leave: [l], taken: [row([unpaid('2026-11-12'), unpaid('2026-11-13')])] })).toEqual([]);
    expect(items({ absentDates: ['2026-11-21'], taken: [row([absent('2026-11-21')])] })).toEqual([]);
    // Someone else's row, and one typed by hand, take nothing.
    expect(items({ leave: [l], taken: [row([unpaid('2026-11-12')], { therapistId: 't2' }), row(null)] })[0].count).toBe(2);
  });

  it('a morning already deducted leaves the afternoon of a full day', () => {
    const got = items({ leave: [leave(['2026-11-12'])], taken: [row([unpaid('2026-11-12', 'am')])] });
    expect(got[0]).toMatchObject({ days: [unpaid('2026-11-12', 'pm')], count: 0.5, amountPaise: 70000 });
  });

  it('nothing is offered without fixed pay', () => {
    expect(items({ salaryPaise: 0, leave: [leave(['2026-11-12'])] })).toEqual([]);
  });

  it('items come in date order', () => {
    expect(items({ leave: [leave(['2026-11-12'])], absentDates: ['2026-11-21', '2026-11-03'] }).map((i) => i.days[0].date)).toEqual(['2026-11-03', '2026-11-12', '2026-11-21']);
  });
});

describe('changedAfter', () => {
  const lockedAt = '2026-12-01T09:00:00+05:30'; // 03:30 UTC
  it('keeps unpaid leave touched after the lock and drops the rest', () => {
    const late = leave(['2026-11-27'], { id: 'late', updatedAt: '2026-12-01T03:31:00.000Z' });
    const early = leave(['2026-11-12'], { id: 'early', updatedAt: '2026-12-01T03:29:00.000Z' });
    const got = changedAfter(items({ leave: [late, early], absentDates: ['2026-11-21'] }), lockedAt);
    expect(got.map((i) => i.days[0].date)).toEqual(['2026-11-27']);
  });
  it('falls back to when it was decided', () => {
    const l = leave(['2026-11-27'], { updatedAt: undefined, decidedAt: '2026-12-02T00:00:00.000Z' });
    expect(changedAfter(items({ leave: [l] }), lockedAt)).toHaveLength(1);
  });
});

describe('noLongerLost', () => {
  const l = leave(['2026-11-12', '2026-11-13']);
  it('is quiet while the days are still unpaid leave or absences', () => {
    expect(noLongerLost([unpaid('2026-11-12'), absent('2026-11-21')], 't1', [l], ['2026-11-21'])).toEqual([]);
  });
  it('names the days of a cancelled leave, and an absence since corrected', () => {
    expect(noLongerLost([unpaid('2026-11-12')], 't1', [{ ...l, status: 'cancelled' }], [])).toEqual([unpaid('2026-11-12')]);
    expect(noLongerLost([absent('2026-11-21')], 't1', [], [])).toEqual([absent('2026-11-21')]);
  });
  it('an absence that became unpaid leave is still lost, and so is unpaid leave that became an absence', () => {
    expect(noLongerLost([absent('2026-11-12')], 't1', [l], [])).toEqual([]);
    expect(noLongerLost([unpaid('2026-11-21')], 't1', [], ['2026-11-21'])).toEqual([]);
  });
  it('a full day deducted for leave since cut to a half day is named', () => {
    expect(noLongerLost([unpaid('2026-11-12')], 't1', [{ ...l, dayList: [{ date: '2026-11-12', part: 'am' }] }], [])).toEqual([unpaid('2026-11-12')]);
  });
  it('without attendance, nothing is said about a day that could be an absence', () => {
    expect(noLongerLost([absent('2026-11-21'), unpaid('2026-11-12')], 't1', [], null)).toEqual([]);
  });
});

describe('lossNote', () => {
  it('says how many days, why, and which', () => {
    expect(lossNote([unpaid('2026-11-12'), unpaid('2026-11-13'), absent('2026-11-21')])).toBe('2 days unpaid leave, 12–13 Nov; 1 day absent, 21 Nov');
    expect(lossNote([unpaid('2026-11-12'), unpaid('2026-11-16'), unpaid('2026-11-17')])).toBe('3 days unpaid leave, 12 Nov, 16–17 Nov');
    expect(lossNote([unpaid('2026-11-12', 'am')])).toBe('½ day unpaid leave, 12 Nov (morning)');
    expect(lossNote([unpaid('2026-11-30'), unpaid('2026-12-01', 'pm')])).toBe('1½ days unpaid leave, 30 Nov, 1 Dec (afternoon)');
  });
});
