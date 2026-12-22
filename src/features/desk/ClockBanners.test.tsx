// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const perms = { isSharedDesk: true, hrOn: true };
const sa = { eligible: false, deskPinOnly: false, open: null, dayOff: false, shiftToday: null, lastToday: null, busy: false, error: null, clockIn: vi.fn(), clockOut: vi.fn(), stillHere: vi.fn() };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/SelfAttendance', () => ({ useSelfAttendance: () => sa }));
vi.mock('@/app/DeskPresence', () => ({
  useDeskPresence: () => ({ session: null, openSessions: [], refresh: vi.fn(), loading: false }),
}));
vi.mock('@/services/deskService', () => ({ deskService: {}, DeskError: class DeskError extends Error {} }));
vi.mock('./PinSheet', () => ({ PinSheet: () => null }));

import { DeskBar } from './DeskBar';
import { SelfClockBanner } from './SelfClockBanner';

afterEach(cleanup);

describe('one clock banner at a time', () => {
  it('on the shared desk only the DeskBar shows (the provider makes self-clock inert there)', () => {
    perms.isSharedDesk = true;
    sa.eligible = false;
    const { container } = render(<><DeskBar /><SelfClockBanner /></>);
    expect(container.textContent).toContain('Nobody has clocked in yet');
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('off the shared desk the SelfClockBanner shows alone and the DeskBar content is absent', () => {
    perms.isSharedDesk = false;
    sa.eligible = true;
    sa.open = {
      sessionId: 's1', source: 'login', startedAt: '2026-12-18T03:32:00.000Z', scheduledEndAt: '2026-12-18T11:30:00.000Z', snoozedUntil: null, offDay: false,
    } as never;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T13:00:00.000Z')); // well past shift end
    const { container } = render(<><DeskBar /><SelfClockBanner /></>);
    vi.useRealTimers();
    expect(container.textContent).toContain('Still working?');
    expect(container.textContent).not.toContain('Nobody has clocked in yet');
    expect(container.textContent).not.toContain('Front desk');
  });
});
