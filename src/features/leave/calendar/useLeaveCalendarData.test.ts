// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor, act } from '@testing-library/react';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '../useLeavePeople';

const listRange = vi.fn();
const balances = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
vi.mock('@/services/leaveService', () => ({ leaveService: { listRange: (...a: unknown[]) => listRange(...a), balances: (...a: unknown[]) => balances(...a) } }));
vi.mock('@/services/attendanceService', () => ({ attendanceService: { day: (...a: unknown[]) => day(...a), tracking: (...a: unknown[]) => tracking(...a) } }));
const people: LeavePerson[] = [
  { key: 't:1', label: 'Sama', therapistId: '1', kind: 'therapist', color: '#468adb', userId: null, workingOn: (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? [] : [{ start: 540, end: 1020 }]), closedOn: () => false },
  { key: 't:2', label: 'Kiran', therapistId: '2', kind: 'therapist', color: '#ee7c4e', userId: null, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
  { key: 's:9', label: 'Ravi', staffId: '9', kind: 'staff', color: 'var(--slate)', userId: null, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false },
];
vi.mock('../useLeavePeople', () => ({ useLeavePeople: () => people }));

import { useLeaveCalendarData } from './useLeaveCalendarData';

const clinic = { id: 'c1', name: 'C', timezone: 'Asia/Kolkata', hrEnabled: true, minTherapistsIn: 2 } as unknown as Clinic;
const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
const approved = { id: 'r1', status: 'approved', therapistId: '1', staffId: null, leaveType: 'casual', startDate: '2026-12-16', endDate: '2026-12-16', days: 1, dayList: [{ date: '2026-12-16', part: 'full' }], updatedAt: 'u' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
  listRange.mockReset().mockResolvedValue([approved]);
  balances.mockReset().mockResolvedValue([]);
  day.mockReset().mockResolvedValue([]);
  tracking.mockReset().mockResolvedValue([
    { kind: 'therapist', personId: '2', tracked: true, explicit: false, firstSessionDay: '2026-12-14' },
    { kind: 'therapist', personId: '1', tracked: true, explicit: false, firstSessionDay: null },
  ]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useLeaveCalendarData', () => {
  it('loads the visible range and returns items, cover and the short days', async () => {
    tracking.mockResolvedValueOnce([]); // nobody tracked: no absences, so only leave lowers the count
    const { result } = renderHook(() => useLeaveCalendarData(clinic, days));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(listRange).toHaveBeenCalledWith('c1', '2026-12-14', '2026-12-18');
    expect(result.current.items.filter((i) => i.kind === 'leave')).toHaveLength(1);
    expect(result.current.cover.find((c) => c.date === '2026-12-16')).toMatchObject({ inNow: 1 });
    expect(result.current.short).toEqual(['2026-12-16']);
  });

  it('a tracked person who never clocked in has no absences; one who started and missed a workday has exactly that', async () => {
    const { result } = renderHook(() => useLeaveCalendarData(clinic, days));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const abs = result.current.absences;
    expect(abs.every((a) => a.personKey === 't:2')).toBe(true);
    expect(abs.map((a) => a.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
    expect(result.current.items.filter((i) => i.kind === 'absent')).toHaveLength(5);
    // Someone absent was not in: 2 therapists working, 1 absent.
    expect(result.current.cover.find((c) => c.date === '2026-12-15')).toMatchObject({ inNow: 1 });
  });

  it('an attendance error still gives a ready calendar with no absences', async () => {
    day.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useLeaveCalendarData(clinic, days));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.absences).toEqual([]);
    expect(result.current.items.some((i) => i.kind === 'leave')).toBe(true);
  });

  it('a leave error is an error state', async () => {
    listRange.mockRejectedValue(new Error('nope'));
    const { result } = renderHook(() => useLeaveCalendarData(clinic, days));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBeTruthy();
  });

  it('reloads on the leave-changed event', async () => {
    const { result } = renderHook(() => useLeaveCalendarData(clinic, days));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => {
      window.dispatchEvent(new Event('thera:leave-changed'));
    });
    await waitFor(() => expect(listRange).toHaveBeenCalledTimes(2));
  });
});
