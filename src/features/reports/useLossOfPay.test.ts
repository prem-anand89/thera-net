// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { LeavePerson } from '@/features/leave/useLeavePeople';

const listApproved = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
const listLossOfPay = vi.fn();
const monthStatus = vi.fn();
let perms = { canManageHr: true };
const clinic = { id: 'c1', name: 'C', timezone: 'Asia/Kolkata', hrEnabled: true };
const people: LeavePerson[] = [
  { key: 't:1', label: 'Meera', therapistId: '1', kind: 'therapist', color: '', userId: null, workingOn: (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? [] : [{ start: 540, end: 1020 }]), closedOn: () => false },
];
let shown = people;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: () => shown }));
vi.mock('@/services/leaveService', () => ({ leaveService: { listApproved: (...a: unknown[]) => listApproved(...a) } }));
vi.mock('@/services/attendanceService', () => ({ attendanceService: { day: (...a: unknown[]) => day(...a), tracking: (...a: unknown[]) => tracking(...a) } }));
vi.mock('@/services', () => ({ therapistPayService: { listLossOfPay: (...a: unknown[]) => listLossOfPay(...a), monthStatus: (...a: unknown[]) => monthStatus(...a) } }));

import { useLossOfPay } from './useLossOfPay';

const NOV = { year: 2026, month: 11 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-04T18:00:00Z'));
  perms = { canManageHr: true };
  shown = people;
  listApproved.mockReset().mockResolvedValue([]);
  day.mockReset().mockResolvedValue([]);
  tracking.mockReset().mockResolvedValue([{ kind: 'therapist', personId: '1', tracked: true, explicit: false, firstSessionDay: '2026-11-02' }]);
  listLossOfPay.mockReset().mockResolvedValue([]);
  monthStatus.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useLossOfPay', () => {
  it('reads nothing when the person does not manage HR, or HR is off', async () => {
    perms = { canManageHr: false };
    const { result } = renderHook(() => useLossOfPay(NOV));
    await act(async () => undefined);
    expect(result.current.status).toBe('off');
    for (const f of [listApproved, day, tracking, listLossOfPay, monthStatus]) expect(f).not.toHaveBeenCalled();
  });

  it('gives the absences of the attendance register, and null for someone not on the roster', async () => {
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.absentDates('1')).toEqual(['2026-11-02', '2026-11-03', '2026-11-04']);
    expect(result.current.absentDates('gone')).toBeNull();
    // Leave is read from the month before too, so late leave can be offered here.
    expect(listApproved).toHaveBeenCalledWith('c1', '2026-10-01', '2026-11-30');
  });

  it('says when the month before was locked, and nothing when it is open', async () => {
    monthStatus.mockResolvedValue({ status: 'locked', lockedAt: '2026-11-01T05:00:00Z' });
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(monthStatus).toHaveBeenCalledWith('c1', 2026, 10);
    expect(result.current.lastMonth).toEqual({ month: { year: 2026, month: 10 }, lockedAt: '2026-11-01T05:00:00Z' });
    monthStatus.mockResolvedValue({ status: 'open', lockedAt: '2026-11-01T05:00:00Z' });
    await act(async () => result.current.reload());
    expect(result.current.lastMonth).toBeNull();
  });

  it('leave that cannot be read is an error, never an empty list', async () => {
    listApproved.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('attendance that cannot be read still offers leave, and says so', async () => {
    day.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.absencesRead).toBe(false);
    expect(result.current.absentDates('1')).toBeNull();
  });

  it('never shows one month its neighbour’s answer', async () => {
    const { result, rerender } = renderHook(({ m }) => useLossOfPay(m), { initialProps: { m: NOV } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    listApproved.mockReturnValue(new Promise(() => undefined));
    rerender({ m: { year: 2026, month: 12 } });
    expect(result.current.status).toBe('loading');
  });

  it('a re-read asked for on the last month (a deduction still saving) reads the month now shown', async () => {
    const { result, rerender } = renderHook(({ m }) => useLossOfPay(m), { initialProps: { m: NOV } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const old = result.current.reload;
    rerender({ m: { year: 2026, month: 12 } });
    await act(async () => old());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(listApproved).toHaveBeenLastCalledWith('c1', '2026-11-01', '2026-12-31');
  });

  it('reads again when leave changes', async () => {
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => { window.dispatchEvent(new Event('thera:leave-changed')); });
    await waitFor(() => expect(listApproved).toHaveBeenCalledTimes(2));
  });

  it('offers no absences when the hours that applied then cannot be read', async () => {
    shown = people.map((p) => ({ ...p, pastHours: 'failed' as const }));
    const { result } = renderHook(() => useLossOfPay(NOV));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.absencesRead).toBe(false);
    expect(result.current.absentDates('1')).toBeNull();
  });
});
