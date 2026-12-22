// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';

const mine = vi.fn();
const list = vi.fn();

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (fn: () => unknown) => {
    const v = fn();
    return v;
  },
}));
vi.mock('@/services', () => ({
  clinicStaffService: { mine: (...a: unknown[]) => mine(...a), list: (...a: unknown[]) => list(...a) },
  repos: {
    therapists: { list: () => [] },
    shiftTemplates: { list: () => [] },
    clinicClosedDates: { listByClinic: () => [] },
  },
}));

import { useLeavePeople } from './useLeavePeople';
import type { Clinic } from '@/domain/types';

const clinic = { id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata' } as unknown as Clinic;
const staff = {
  id: 's1', clinicId: 'c1', userId: 'u1', name: 'Ramesh', roleKind: 'front_desk', phone: null, joinedDate: null,
  shiftSchedule: { mon: { kind: 'custom', startMinute: 540, endMinute: 1020 } }, active: true, deleted: false, updatedAt: '',
};

beforeEach(() => {
  mine.mockReset();
  list.mockReset();
});
afterEach(cleanup);

describe('useLeavePeople own staff record', () => {
  it('adds the caller own staff person when includeOwnStaff and the roster is unreadable', async () => {
    mine.mockResolvedValue(staff);
    const { result } = renderHook(() => useLeavePeople(clinic, false, { includeOwnStaff: true }));
    await waitFor(() => expect(result.current?.length).toBe(1));
    const p = result.current![0];
    expect(p.key).toBe('s:s1');
    expect(p.userId).toBe('u1');
    expect(p.kind).toBe('staff');
    expect(p.color).toBe('var(--slate)');
    expect(p.workingOn('2026-12-21')).toEqual([{ start: 540, end: 1020 }]);
    expect(list).not.toHaveBeenCalled();
  });

  it('adds nobody when the caller has no staff row', async () => {
    mine.mockResolvedValue(null);
    const { result } = renderHook(() => useLeavePeople(clinic, false, { includeOwnStaff: true }));
    await waitFor(() => expect(result.current).toBeDefined());
    expect(result.current).toEqual([]);
  });

  it('does not look up the own record without the option', async () => {
    const { result } = renderHook(() => useLeavePeople(clinic, false));
    await waitFor(() => expect(result.current).toEqual([]));
    expect(mine).not.toHaveBeenCalled();
  });
});
