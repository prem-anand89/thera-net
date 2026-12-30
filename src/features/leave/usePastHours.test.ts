// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { monthDates, buildRegister } from '@/features/team/attendance/monthRegister';
import type { Clinic } from '@/domain/types';

const past = vi.fn();
const staffList = vi.fn();
const WEEK = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5 };
const hours = (...days: number[]) => Object.fromEntries(days.map((d) => [d, [[540, 1020]]]));
let therapists = [{ id: 'a', name: 'Asha', active: true, careLocations: ['clinic'], workingHours: hours(1, 2, 3, 4, 5) }];

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn: () => unknown) => fn() }));
vi.mock('@/services/hoursHistoryService', () => ({ HOURS_START_CHANGED_EVENT: 'start-changed', hoursHistoryService: { list: (...a: unknown[]) => past(...a) } }));
vi.mock('@/services', () => ({
  clinicStaffService: { list: (...a: unknown[]) => staffList(...a), mine: async () => null },
  repos: {
    therapists: { list: () => therapists },
    shiftTemplates: { list: () => TEMPLATES },
    clinicClosedDates: { listByClinic: () => CLOSED },
  },
}));
const TEMPLATES = [{ id: 'am', startMinute: 480, endMinute: 720, active: true }];
const CLOSED: unknown[] = [];

import { useLeavePeople } from './useLeavePeople';

const clinic = { id: 'c1', timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17, closedWeekdays: [0], careLocations: ['clinic'] } as unknown as Clinic;
const now = new Date('2026-12-19T10:00:00Z');
const day = (n: keyof typeof WEEK) => `2026-10-${String(4 + WEEK[n]).padStart(2, '0')}`; // 5 Oct 2026 is a Monday

beforeEach(() => {
  therapists = [{ id: 'a', name: 'Asha', active: true, careLocations: ['clinic'], workingHours: hours(1, 2, 3, 4, 5) }];
  past.mockReset().mockResolvedValue([]);
  staffList.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

const people = async (state?: string) => {
  const r = renderHook(() => useLeavePeople(clinic, true, { pastHours: true }));
  await waitFor(() => expect(r.result.current?.length).toBeGreaterThan(0));
  await waitFor(() => expect(r.result.current![0].pastHours).toBe(state));
  return r.result;
};
const october = (list: NonNullable<ReturnType<typeof useLeavePeople>>) =>
  buildRegister({
    year: 2026, month: 10, zone: 'Asia/Kolkata', today: '2026-12-19', now, sessions: [], leaveDaysByPerson: new Map(),
    people: list.map((p) => ({ key: p.key, name: p.label, kind: p.kind, personId: 'a', tracked: true, firstSessionDay: '2026-09-01', workingOn: p.workingOn, closedOn: p.closedOn })),
  }).rows[0].totals.absentDays;

describe('useLeavePeople with past hours', () => {
  it('days added in December do not add absences in October', async () => {
    const inOctober = (...d: number[]) => monthDates(2026, 10).filter((x) => d.includes(new Date(`${x}T00:00:00Z`).getUTCDay())).length;
    expect(october((await people()).current!)).toBe(inOctober(1, 2, 3, 4, 5));
    cleanup();
    past.mockResolvedValue([{ kind: 'therapist', subjectId: 'a', before: '2026-12-10', value: { workingHours: hours(1, 2, 3), careLocations: ['clinic'] } }]);
    const list = (await people()).current!;
    expect(october(list)).toBe(inOctober(1, 2, 3));
    expect(list[0].workingOn('2026-12-11')).toEqual([{ start: 540, end: 1020 }]); // Friday, after the change
  });

  it("someone on the clinic's hours keeps the clinic's old hours and open days", async () => {
    therapists = [{ ...therapists[0], workingHours: null as never }];
    past.mockResolvedValue([{ kind: 'clinic', subjectId: 'c1', before: '2026-12-01', value: { bookingStartHour: 8, bookingEndHour: 12, operatingHours: null, closedWeekdays: [0, 3], departmentHours: null } }]);
    const [p] = (await people()).current!;
    expect(p.workingOn(day('mon'))).toEqual([{ start: 480, end: 720 }]);
    expect(p.closedOn(day('wed'))).toBe(true);
    expect(p.closedOn('2026-12-02')).toBe(false);
    expect(p.workingOn('2026-12-02')).toEqual([{ start: 540, end: 1020 }]);
  });

  it('support staff: their old week, on a shift type with its old times, also one deleted since', async () => {
    therapists = [];
    staffList.mockResolvedValue([{ id: 's', name: 'Ramesh', active: true, deleted: false, userId: null, shiftSchedule: { mon: { kind: 'off' }, tue: { kind: 'template', templateId: 'am' } } }]);
    past.mockResolvedValue([
      { kind: 'staff', subjectId: 's', before: '2026-11-01', value: { shiftSchedule: { mon: { kind: 'template', templateId: 'gone' }, tue: { kind: 'template', templateId: 'am' } } } },
      { kind: 'shift', subjectId: 'am', before: '2026-12-01', value: { startMinute: 420, endMinute: 660 } },
      { kind: 'shift', subjectId: 'gone', before: '9999-12-31', value: { startMinute: 840, endMinute: 1140 } },
    ]);
    const [p] = (await people()).current!;
    expect(p.workingOn(day('mon'))).toEqual([{ start: 840, end: 1140 }]);
    expect(p.workingOn(day('tue'))).toEqual([{ start: 420, end: 660 }]);
    expect(p.workingOn('2026-12-14')).toEqual([]);
    expect(p.workingOn('2026-12-15')).toEqual([{ start: 480, end: 720 }]);
  });

  it('says so when past hours cannot be read, and reads again when a start day is moved', async () => {
    past.mockRejectedValue(new Error('offline'));
    const result = await people('failed');
    past.mockResolvedValue([]);
    act(() => void window.dispatchEvent(new Event('start-changed')));
    await waitFor(() => expect(result.current![0].pastHours).toBeUndefined());
  });

  it('does not read them unless asked', async () => {
    const { result } = renderHook(() => useLeavePeople(clinic, true));
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(past).not.toHaveBeenCalled();
    expect(result.current![0].pastHours).toBeUndefined();
  });
});
