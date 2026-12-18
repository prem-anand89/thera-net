// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let perms = { hrOn: true, isSharedDesk: true };
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => <a href={to} {...rest}>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('./clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'City Clinic', bookingStartHour: 9, bookingEndHour: 17 }) }));
vi.mock('./usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('./registerServiceWorker', () => ({ checkForUpdateAndReload: vi.fn() }));
vi.mock('@/features/me/useMyTherapist', () => ({ useMyTherapist: () => undefined }));
vi.mock('./useEntitlements', () => ({ useEntitlements: () => ({ can: () => false }) }));
vi.mock('./SelfAttendance', () => ({ useSelfAttendance: () => ({ eligible: false, deskPinOnly: false, open: null, dayOff: false, lastToday: null, busy: false, error: null, clockIn: vi.fn(), clockOut: vi.fn(), stillHere: vi.fn() }) }));
vi.mock('@/features/me/useMySchedule', () => ({ useMySchedule: () => undefined }));
vi.mock('@/features/setup/SetupProgressBar', () => ({ SetupProgressBar: () => null }));
vi.mock('@/features/setup/useSetupProgress', () => ({ useSetupProgress: () => undefined }));
vi.mock('@/features/notifications/useInstallState', () => ({ useInstallState: () => ({ standalone: true, iosSafari: false, canPromptInstall: false, promptInstall: vi.fn() }) }));
vi.mock('@/features/notifications/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('@/features/me/MyAccountSheet', () => ({ MyAccountSheet: () => null }));
vi.mock('@/features/me/MyNotificationsSheet', () => ({ MyNotificationsSheet: () => null }));
vi.mock('@/components/schedule/ShiftRequestSheet', () => ({ ShiftRequestSheet: () => null }));
vi.mock('@/components/ChangePasswordDialog', () => ({ ChangePasswordDialog: () => null }));
vi.mock('@/components/HelpFeedbackDialog', () => ({ HelpFeedbackDialog: () => null }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('./signOut', () => ({ signOutSafely: vi.fn() }));
vi.mock('@/services', () => ({ clinicStaffService: { mine: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/features/desk/DeskLeaveSheet', () => ({ DeskLeaveSheet: ({ open }: { open: boolean }) => (open ? <div>desk leave sheet</div> : null) }));

import { AccountMenu } from './AccountMenu';

function openMenu() {
  render(<AccountMenu displayName="Ritu" fallbackName="ritu" role="front_desk" setDisplayName={async () => {}} clinicId="c1" hasPasswordIdentity />);
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
}

afterEach(cleanup);

describe('AccountMenu Ask for leave for…', () => {
  it('shows for the shared desk with HR on and opens the sheet', () => {
    perms = { hrOn: true, isSharedDesk: true };
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Ask for leave for/ }));
    expect(screen.getByText('desk leave sheet')).toBeInTheDocument();
  });
  it('is hidden when not the shared desk', () => {
    perms = { hrOn: true, isSharedDesk: false };
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /Ask for leave for/ })).not.toBeInTheDocument();
  });
  it('is hidden when HR is off', () => {
    perms = { hrOn: false, isSharedDesk: true };
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /Ask for leave for/ })).not.toBeInTheDocument();
  });
});
