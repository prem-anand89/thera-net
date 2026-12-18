// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const perms = { isSharedDesk: true, hrOn: true };
vi.mock('./usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('./clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
const current = vi.fn();
const openSessions = vi.fn();
vi.mock('@/services/deskService', () => ({ deskService: { current: (...a: unknown[]) => current(...a), openSessions: (...a: unknown[]) => openSessions(...a) } }));

import { DeskPresenceProvider, getCurrentDeskStaffId, useDeskPresence } from './DeskPresence';

function Probe() {
  const { session } = useDeskPresence();
  return <div>{session ? session.name : 'none'}</div>;
}

const sess = { sessionId: 's', staffId: 'st1', name: 'Ravi', startedAt: 'x', scheduledEndAt: null, snoozedUntil: null };

beforeEach(() => {
  perms.isSharedDesk = true;
  perms.hrOn = true;
  current.mockReset().mockResolvedValue(sess);
  openSessions.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

describe('DeskPresenceProvider', () => {
  it('fetches on the shared desk, tracks the staff id, and clears it on unmount', async () => {
    const { unmount } = render(<DeskPresenceProvider><Probe /></DeskPresenceProvider>);
    await act(async () => {});
    expect(screen.getByText('Ravi')).toBeTruthy();
    expect(getCurrentDeskStaffId()).toBe('st1');
    unmount();
    expect(getCurrentDeskStaffId()).toBeNull();
  });

  it('is inert off the shared desk', async () => {
    perms.isSharedDesk = false;
    render(<DeskPresenceProvider><Probe /></DeskPresenceProvider>);
    await act(async () => {});
    expect(screen.getByText('none')).toBeTruthy();
    expect(current).not.toHaveBeenCalled();
    expect(getCurrentDeskStaffId()).toBeNull();
  });

  it('ignores a stale response that resolves after a newer one', async () => {
    let first!: (v: unknown) => void;
    current.mockReset();
    current.mockImplementationOnce(() => new Promise((r) => { first = r; }));
    current.mockResolvedValue({ ...sess, name: 'Newer', staffId: 'st2' });
    const { rerender } = render(<DeskPresenceProvider><Probe /></DeskPresenceProvider>);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByText('Newer')).toBeTruthy();
    await act(async () => {
      first(sess);
    });
    rerender(<DeskPresenceProvider><Probe /></DeskPresenceProvider>);
    expect(screen.getByText('Newer')).toBeTruthy();
    expect(getCurrentDeskStaffId()).toBe('st2');
  });
});
