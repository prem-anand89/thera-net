// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const usePeople = vi.fn();

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ hrOn: true }) }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-18' }));
vi.mock('./useLeavePeople', () => ({ useLeavePeople: (...a: unknown[]) => usePeople(...a) }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: vi.fn().mockResolvedValue([]), withdraw: vi.fn() } }));
vi.mock('./LeaveSheet', () => ({ LeaveSheet: () => null }));

import { MyLeavePage } from './MyLeavePage';

afterEach(cleanup);

describe('MyLeavePage', () => {
  it('lets a support-staff login ask for leave and asks for their own staff record', async () => {
    usePeople.mockReturnValue([{ key: 's:s1', label: 'Ramesh', staffId: 's1', userId: 'u1', workingOn: () => [], closedOn: () => false }]);
    render(<MyLeavePage />);
    expect(await screen.findByText('Ask for leave')).toBeTruthy();
    expect(screen.queryByText(/only for therapists/i)).toBeNull();
    expect(usePeople).toHaveBeenCalledWith(expect.anything(), false, { includeOwnStaff: true });
  });

  it('explains when the login is on neither roster', async () => {
    usePeople.mockReturnValue([]);
    render(<MyLeavePage />);
    expect(await screen.findByText(/Ask an admin or manager to record leave for you/)).toBeTruthy();
  });
});
