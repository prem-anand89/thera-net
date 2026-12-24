// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Therapist } from '@/domain/types';
import type { MySchedule } from '@/features/me/useMySchedule';

let myTherapist: Therapist | undefined;
let mySchedule: MySchedule | undefined = undefined;
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>{children}</a>
  ),
  useNavigate: () => vi.fn(),
}));
vi.mock('./clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'City Clinic', bookingStartHour: 9, bookingEndHour: 17 }) }));
vi.mock('./registerServiceWorker', () => ({ checkForUpdateAndReload: vi.fn() }));
import { checkForUpdateAndReload } from './registerServiceWorker';
vi.mock('@/features/me/useMyTherapist', () => ({ useMyTherapist: () => myTherapist }));
let teamPay = false;
vi.mock('./useEntitlements', () => ({ useEntitlements: () => ({ can: () => teamPay }) }));
let perms = { hrOn: false, isSharedDesk: false };
vi.mock('./usePermissions', () => ({ usePermissions: () => perms }));
const clockIn = vi.fn();
const clockOut = vi.fn();
let selfClock: Record<string, unknown> = {};
vi.mock('./SelfAttendance', () => ({
  useSelfAttendance: () => ({
    eligible: false, deskPinOnly: false, open: null, dayOff: false, lastToday: null, busy: false, error: null,
    clockIn, clockOut, stillHere: vi.fn(), ...selfClock,
  }),
}));
let setupState: unknown = undefined;
vi.mock('@/services', () => ({ clinicStaffService: { mine: vi.fn().mockResolvedValue({ id: 's1' }) } }));
const balances = vi.fn().mockRejectedValue(new Error('offline'));
vi.mock('@/services/leaveService', () => ({ leaveService: { balances: (...a: unknown[]) => balances(...a) } }));
vi.mock('@/features/me/useMySchedule', () => ({ useMySchedule: () => mySchedule }));
vi.mock('@/features/setup/SetupProgressBar', () => ({ SetupProgressBar: () => null }));
vi.mock('@/features/setup/useSetupProgress', () => ({
  useSetupProgress: () => setupState,
}));
let installable = false;
vi.mock('@/features/notifications/useInstallState', () => ({
  useInstallState: () => ({ standalone: !installable, iosSafari: false, canPromptInstall: installable, promptInstall: vi.fn() }),
}));
vi.mock('@/features/notifications/InstallPrompt', () => ({ InstallPrompt: () => <div data-testid="install-prompt" /> }));
vi.mock('@/features/me/MyAccountSheet', () => ({ MyAccountSheet: () => null }));
vi.mock('@/features/me/MyAttendanceSheet', () => ({ MyAttendanceSheet: ({ open }: { open: boolean }) => (open ? <div>sheet:attendance</div> : null) }));
vi.mock('@/features/me/MyNotificationsSheet', () => ({ MyNotificationsSheet: () => null }));
vi.mock('@/components/schedule/ShiftRequestSheet', () => ({ ShiftRequestSheet: () => null }));
vi.mock('@/components/ChangePasswordDialog', () => ({ ChangePasswordDialog: () => null }));
vi.mock('@/components/HelpFeedbackDialog', () => ({ HelpFeedbackDialog: () => null }));
vi.mock('@/components/AddClinicDialog', () => ({ AddClinicDialog: () => null }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('./signOut', () => ({ signOutSafely: vi.fn() }));

import { AccountMenu } from './AccountMenu';
import type { ClinicRole } from './useClinicRole';

function openMenu(role: ClinicRole) {
  render(
    <AccountMenu
      displayName="Ritu"
      fallbackName="ritu"
      role={role}
      setDisplayName={async () => { }}
      clinicId="c1"
      hasPasswordIdentity
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
}

afterEach(() => {
  cleanup();
  myTherapist = undefined;
  mySchedule = undefined;
  teamPay = false;
  installable = false;
  perms = { hrOn: false, isSharedDesk: false };
  selfClock = {};
  setupState = undefined;
  clockIn.mockClear();
  clockOut.mockClear();
  localStorage.clear();
});

describe('AccountMenu rows by role', () => {
  it('shows initials below desktop (no cut-off "Dr" prefix) and full name with shrink-0 truncate from desktop (F3)', () => {
    render(
      <AccountMenu
        displayName="Dr Prem Anand"
        fallbackName="dr"
        role="admin"
        setDisplayName={async () => { }}
        clinicId="c1"
        hasPasswordIdentity
      />
    );
    const trigger = screen.getByRole('button', { name: 'Account' });
    expect(trigger.className).toContain('shrink-0');
    // Avatar shows initials "PA"
    expect(trigger).toHaveTextContent('PA');
    // No separate truncated "Dr" span for tablet portrait
    const nameEl = screen.getByText('Dr Prem Anand');
    expect(nameEl.parentElement?.className).toContain('hidden');
    expect(nameEl.parentElement?.className).toContain('wide:flex');
    expect(nameEl.parentElement?.className).toContain('shrink-0');
    expect(nameEl.parentElement?.className).toContain('wide:max-w-[9rem]');
    expect(nameEl.className).toContain('truncate');
    expect(screen.queryByText('Dr')).not.toBeInTheDocument();
  });

  it('shows the user name and role right on the closed header trigger', () => {
    render(
      <AccountMenu
        displayName="Ritu"
        fallbackName="ritu"
        role="admin"
        setDisplayName={async () => { }}
        clinicId="c1"
        hasPasswordIdentity
      />
    );
    const trigger = screen.getByRole('button', { name: 'Account' });
    expect(trigger).toHaveTextContent('Ritu');
    expect(trigger).toHaveTextContent('Admin');
  });

  it('gives every role My account and Alert settings, and no Settings in the menu', () => {
    openMenu('front_desk');
    expect(screen.getByRole('menuitem', { name: /my account/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Alert settings' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Notifications' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /hours/i })).not.toBeInTheDocument();
  });

  it('does not show Settings for an admin (moved to main header nav)', () => {
    openMenu('admin');
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('shows the Hours tile only for a linked therapist', () => {
    myTherapist = { id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' };
    openMenu('therapist');
    expect(screen.getByRole('menuitem', { name: /hours/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).not.toBeInTheDocument();
  });
});

describe('Hours tile subtitle and dot', () => {
  it('renders subtitle from schedule summary', () => {
    myTherapist = { id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' };
    mySchedule = {
      headline: 'General Shift (Mon–Fri)',
      summary: 'Mon–Fri 9–5',
      weekList: [],
      pending: null,
      declined: null,
      lastChange: null,
    };
    openMenu('therapist');
    expect(screen.getByText('Mon–Fri 9–5')).toBeInTheDocument();
    expect(screen.queryByTestId('hours-updated-dot')).not.toBeInTheDocument();
  });

  it('renders "Request pending" as subtitle when a pending request exists', () => {
    myTherapist = { id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' };
    mySchedule = {
      headline: 'General Shift (Mon–Fri)',
      summary: 'Mon–Fri 9–5',
      weekList: [],
      pending: { id: 'p1', title: 'Morning Shift', sentAt: '2026-10-12' },
      declined: null,
      lastChange: null,
    };
    openMenu('therapist');
    expect(screen.getByText('Request pending')).toBeInTheDocument();
  });

  it('shows Updated dot when lastChange is newer than seen timestamp, and clears upon opening', () => {
    myTherapist = { id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' };
    mySchedule = {
      headline: 'General Shift (Mon–Fri)',
      summary: 'Mon–Fri 9–5',
      weekList: [],
      pending: null,
      declined: null,
      lastChange: { at: '2026-10-13T10:00:00Z', text: 'Changed by your clinic admin on 13 Oct 2026' },
    };
    localStorage.setItem('myHoursSeen:t1', '2026-10-10T00:00:00Z');
    openMenu('therapist');
    expect(screen.getByTestId('hours-updated-dot')).toBeInTheDocument();

    // Click "My working hours" to open sheet
    fireEvent.click(screen.getByRole('menuitem', { name: /hours/i }));
    expect(localStorage.getItem('myHoursSeen:t1')).toBe('2026-10-13T10:00:00Z');
  });

  it('renders without error when localStorage throws', () => {
    myTherapist = { id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' };
    mySchedule = {
      headline: 'General Shift (Mon–Fri)',
      summary: 'Mon–Fri 9–5',
      weekList: [],
      pending: null,
      declined: null,
      lastChange: { at: '2026-10-13T10:00:00Z', text: 'Changed by your clinic admin on 13 Oct 2026' },
    };
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError: localStorage is disabled');
    });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    openMenu('therapist');
    expect(screen.getByRole('menuitem', { name: /hours/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /hours/i }));

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });
});

describe('Refresh app', () => {
  it('checks for a new version and reloads onto it when clicked', async () => {
    vi.mocked(checkForUpdateAndReload).mockClear();
    openMenu('admin');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh app' }));
    await vi.waitFor(() => expect(checkForUpdateAndReload).toHaveBeenCalledTimes(1));
  });
});

describe('Clinic administration in AccountMenu', () => {
  it('shows Clinic settings for an admin and no clinic switching (that lives in the header)', () => {
    openMenu('admin');
    expect(screen.getByRole('menuitem', { name: /clinic settings/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /add another clinic/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Switch clinic')).not.toBeInTheDocument();
  });

  it('hides Clinic settings for a non-admin', () => {
    openMenu('therapist');
    expect(screen.queryByRole('menuitem', { name: /clinic settings/i })).toBeNull();
  });
});

const therapistRow = (): Therapist => ({ id: 't1', clinicId: 'c1', name: 'Ritu', active: true, userId: 'u1', updatedAt: '' });

describe('Clock status line', () => {
  it('is hidden when not eligible', () => {
    openMenu('therapist');
    expect(screen.queryByTestId('clock-status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clock in' })).not.toBeInTheDocument();
  });

  it('shows a My attendance row only for someone who can clock in, and opens the sheet', () => {
    openMenu('therapist');
    expect(screen.queryByText('My attendance')).not.toBeInTheDocument();
    cleanup();
    selfClock = { eligible: true };
    openMenu('therapist');
    fireEvent.click(screen.getByRole('menuitem', { name: /My attendance/ }));
    expect(screen.getByText('sheet:attendance')).toBeInTheDocument();
  });

  it('shows Not in yet with a Clock in pill that calls clockIn once', () => {
    selfClock = { eligible: true };
    openMenu('therapist');
    expect(screen.getByText('Not in yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(clockIn).toHaveBeenCalledTimes(1);
  });

  it('on a day off the menu pill asks first; Cancel does nothing and Confirm clocks in once', () => {
    selfClock = { eligible: true, dayOff: true };
    openMenu('therapist');
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(screen.getByText('Clock in on your day off?')).toBeInTheDocument();
    expect(clockIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(clockIn).not.toHaveBeenCalled();
    expect(screen.queryByText('Clock in on your day off?')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clock in' }));
    expect(clockIn).toHaveBeenCalledTimes(1);
  });

  it('says Day off but keeps the Clock in pill on a day without a shift', () => {
    selfClock = { eligible: true, dayOff: true };
    openMenu('therapist');
    expect(screen.getByText('Day off')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clock in' })).toBeInTheDocument();
  });

  it('shows In since in the clinic zone with a Clock out pill that calls clockOut once', () => {
    selfClock = { eligible: true, open: { sessionId: 's', startedAt: '2026-12-18T03:32:00Z', offDay: false } };
    openMenu('therapist');
    expect(screen.getByText('In since 9:02 AM')).toBeInTheDocument();
    expect(screen.queryByText(/counts toward comp off/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    expect(clockOut).toHaveBeenCalledTimes(1);
  });

  it('adds the comp off note for an off-day session', () => {
    selfClock = { eligible: true, open: { sessionId: 's', startedAt: '2026-12-18T03:32:00Z', offDay: true } };
    openMenu('therapist');
    expect(screen.getByText('Day off: counts toward comp off once an admin approves.')).toBeInTheDocument();
  });

  it('shows the PIN-only text and no pill', () => {
    selfClock = { eligible: true, deskPinOnly: true };
    openMenu('therapist');
    expect(screen.getByText('Clock in with your PIN at the desk')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clock in' })).not.toBeInTheDocument();
  });

  it('shows the in-state line and a Clock out pill for a PIN-only person who is clocked in', () => {
    selfClock = { eligible: true, deskPinOnly: true, open: { sessionId: 's', startedAt: '2026-12-18T03:32:00Z', offDay: false }, error: 'Offline' };
    openMenu('therapist');
    expect(screen.getByText('In since 9:02 AM')).toBeInTheDocument();
    expect(screen.queryByText('Clock in with your PIN at the desk')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clock out' }));
    expect(clockOut).toHaveBeenCalled();
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  it('dot is grey when not in and teal when in', () => {
    selfClock = { eligible: true };
    openMenu('therapist');
    expect(document.querySelector('[data-testid="clock-status"] [data-state]')).toHaveAttribute('data-state', 'out');
    expect(document.querySelector('[data-testid="clock-status"] [data-state]')?.className).toContain('bg-[var(--muted)]');
    cleanup();
    selfClock = { eligible: true, open: { sessionId: 's', startedAt: '2026-12-18T03:32:00Z', offDay: false } };
    openMenu('therapist');
    expect(document.querySelector('[data-testid="clock-status"] [data-state]')).toHaveAttribute('data-state', 'in');
    expect(document.querySelector('[data-testid="clock-status"] [data-state]')?.className).toContain('bg-[var(--teal)]');
  });

  it('hides the error line for a PIN-only person', () => {
    selfClock = { eligible: true, deskPinOnly: true, error: 'Offline' };
    openMenu('therapist');
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
  });

  it('disables the pill while busy and shows an error line', () => {
    selfClock = { eligible: true, busy: true, error: 'Offline' };
    openMenu('therapist');
    expect(screen.getByRole('button', { name: 'Clock in' })).toBeDisabled();
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });
});

describe('Footer pills', () => {
  it('has Help and Sign out for a regular login', () => {
    openMenu('therapist');
    expect(screen.getByRole('menuitem', { name: 'Help' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('shows the install prompt above the footer when installable', () => {
    installable = true;
    openMenu('therapist');
    expect(screen.getByTestId('install-prompt')).toBeInTheDocument();
  });
});

describe('Tiles strip by login kind', () => {
  it('therapist with HR on gets Hours and Leave', () => {
    myTherapist = therapistRow();
    perms = { hrOn: true, isSharedDesk: false };
    openMenu('therapist');
    expect(screen.getByRole('menuitem', { name: /hours/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Leave' })).toHaveAttribute('href', '/my-leave');
    expect(screen.queryByRole('menuitem', { name: /payslips/i })).not.toBeInTheDocument();
  });

  it('the Leave tile says what the person has left, their own only, read when the menu opens', async () => {
    const row = therapistRow();
    myTherapist = row;
    perms = { hrOn: true, isSharedDesk: false };
    const b = (therapistId: string, leaveType: string, entitled: number, used: number) => ({ therapistId, staffId: null, leaveType, entitled, used, pending: 0 });
    balances.mockClear();
    balances.mockResolvedValueOnce([b('someone-else', 'casual', 12, 0), b(row.id, 'casual', 12, 2.5), b(row.id, 'sick', 6, 1), b(row.id, 'earned', 12, 0)]);
    openMenu('admin');
    expect(await screen.findByRole('menuitem', { name: /9½ (casual|personal), 5 sick left/ })).toHaveAttribute('href', '/my-leave');
    expect(balances).toHaveBeenCalledTimes(1);
  });

  it('therapist with HR off gets Hours only', () => {
    myTherapist = therapistRow();
    openMenu('therapist');
    expect(screen.getByRole('menuitem', { name: /hours/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Leave' })).not.toBeInTheDocument();
  });

  it('support staff with a staff record get Leave only', async () => {
    perms = { hrOn: true, isSharedDesk: false };
    openMenu('front_desk');
    expect(await screen.findByRole('menuitem', { name: 'Leave' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /hours/i })).not.toBeInTheDocument();
  });

  it('shared desk gets Ask for leave for… with its hint', () => {
    perms = { hrOn: true, isSharedDesk: true };
    openMenu('front_desk');
    expect(screen.getByRole('menuitem', { name: /Ask for leave for/ })).toHaveTextContent('Staff with no login');
  });

  it('an admin with no roster record gets no strip', () => {
    openMenu('admin');
    expect(screen.queryByRole('menuitem', { name: 'Leave' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /hours/i })).not.toBeInTheDocument();
  });
});

describe('My account subtitle and setup Reopen', () => {
  it('mentions signature and payslips for a therapist on a team-pay plan', () => {
    myTherapist = therapistRow();
    teamPay = true;
    openMenu('therapist');
    expect(screen.getByText('Profile, signature, password, payslips')).toBeInTheDocument();
  });

  it('keeps the short subtitle without team pay', () => {
    myTherapist = therapistRow();
    openMenu('therapist');
    expect(screen.getByText('Profile, password')).toBeInTheDocument();
  });

  it('shows a Reopen pill instead of a Finish setting up row', async () => {
    const reopen = vi.fn().mockResolvedValue(undefined);
    setupState = { dismissed: true, allDone: false, reopen };
    openMenu('admin');
    expect(screen.queryByText('Finish setting up')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reopen' }));
    await vi.waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
  });
});
