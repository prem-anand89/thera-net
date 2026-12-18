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

  it('off the shared desk the DeskBar never shows, so the SelfClockBanner stands alone', () => {
    perms.isSharedDesk = false;
    sa.eligible = true;
    const { container } = render(<><DeskBar /><SelfClockBanner /></>);
    expect(container.textContent).not.toContain('Nobody has clocked in yet');
    expect(container.textContent).not.toContain('Front desk');
  });
});
