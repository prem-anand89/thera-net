// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';

const rpc = vi.fn();
let perms = { hrOn: true, isSharedDesk: false };
let session: { user: { id: string } } | null = { user: { id: 'u1' } };
let off = false;
const clinic = { id: 'c1', timezone: 'Asia/Kolkata' };
const metaStore = new Map<string, { key: string; value: string }>();

vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));
vi.mock('@/lib/db', () => ({
  db: { meta: { get: async (k: string) => metaStore.get(k), put: async (e: { key: string; value: string }) => void metaStore.set(e.key, e) } },
}));
const me = {
  key: 't:1',
  label: 'A',
  therapistId: 't1',
  userId: 'u1',
  workingOn: () => (off ? [] : [{ start: 9 * 60, end: 17 * 60 }]),
  closedOn: () => false,
};
const leavePeople = vi.fn((..._a: unknown[]) => [me]);
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: (...a: unknown[]) => leavePeople(...a) }));

import { SelfPresence } from './useSelfPresence';

beforeEach(() => {
  cleanup();
  rpc.mockReset();
  rpc.mockResolvedValue({ error: null });
  metaStore.clear();
  perms = { hrOn: true, isSharedDesk: false };
  session = { user: { id: 'u1' } };
  off = false;
  vi.useRealTimers();
});

describe('useSelfPresence', () => {
  it('calls the RPC once and not again the same day', async () => {
    const a = render(<SelfPresence />);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1].p_clinic).toBe('c1');
    await waitFor(() => expect(metaStore.size).toBe(1));
    a.unmount();
    render(<SelfPresence />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('does not call on a day off', async () => {
    off = true;
    render(<SelfPresence />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
  });
  it('does not call for the shared desk', async () => {
    perms = { hrOn: true, isSharedDesk: true };
    render(<SelfPresence />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
  });
  it('does not load the own-staff record when HR is off or on the shared desk', async () => {
    perms = { hrOn: false, isSharedDesk: false };
    leavePeople.mockClear();
    render(<SelfPresence />);
    expect(leavePeople.mock.calls.every((c) => (c[2] as { includeOwnStaff: boolean }).includeOwnStaff === false)).toBe(true);
    cleanup();
    perms = { hrOn: true, isSharedDesk: true };
    leavePeople.mockClear();
    render(<SelfPresence />);
    expect(leavePeople.mock.calls.every((c) => (c[2] as { includeOwnStaff: boolean }).includeOwnStaff === false)).toBe(true);
    cleanup();
    perms = { hrOn: true, isSharedDesk: false };
    leavePeople.mockClear();
    render(<SelfPresence />);
    expect((leavePeople.mock.calls[0][2] as { includeOwnStaff: boolean }).includeOwnStaff).toBe(true);
  });
  it('does not call with HR off', async () => {
    perms = { hrOn: false, isSharedDesk: false };
    render(<SelfPresence />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
  });
  it('a failed call leaves no key, and the next open retries', async () => {
    rpc.mockResolvedValueOnce({ error: { message: 'offline' } });
    const a = render(<SelfPresence />);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(metaStore.size).toBe(0);
    a.unmount();
    render(<SelfPresence />);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(metaStore.size).toBe(1));
  });
  it('keys the day and shift by the clinic zone, not the device zone, around midnight', async () => {
    // 2026-12-18 19:00 UTC is 2026-12-19 00:30 in Kolkata, still the 18th in UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T19:00:00Z'));
    render(<SelfPresence />);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0][1].p_scheduled_start).toBe('2026-12-19T03:30:00.000Z');
    expect([...metaStore.keys()]).toEqual(['self-presence:c1:u1:2026-12-19']);
  });
});
