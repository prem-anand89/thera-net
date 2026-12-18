// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const perms = vi.fn();
const list = vi.fn();
const navigateTo = vi.fn();
const hours = vi.fn();
const leaveNav = vi.fn();
const openNow = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  Navigate: (props: { to: string }) => {
    navigateTo(props.to);
    return null;
  },
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('./useTeamHours', () => ({ useTeamHours: () => hours() }));
vi.mock('@/features/settings/TeamSection', () => ({ Therapists: ({ canAdmin }: { canAdmin?: boolean }) => <p>{canAdmin ? 'PEOPLE (admin)' : 'PEOPLE (read-only)'}</p> }));
vi.mock('@/features/settings/ShiftAssignmentsSection', () => ({ ShiftAssignmentsSection: () => <p>HOURS BODY</p> }));
vi.mock('@/features/settings/ShiftTemplatesSection', () => ({ ShiftTemplatesSection: () => null }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/domain/clinicRegion', () => ({ clinicToday: () => '2026-12-17', clinicCountryCode: () => '+91', clinicTimezone: () => 'UTC' }));
vi.mock('./attendance/AttendanceTab', () => ({ AttendanceTab: () => <p>ATTENDANCE TAB BODY</p> }));
vi.mock('./teamTabs', async (orig) => ({ ...(await orig<typeof import('./teamTabs')>()), clinicOpenNow: () => openNow() }));
vi.mock('@/features/leave/useTeamLeaveNav', () => ({ useTeamLeaveNav: () => leaveNav(), LEAVE_CHANGED_EVENT: 'thera:leave-changed' }));
vi.mock('@/features/leave/useLeavePeople', () => ({
  useLeavePeople: () => [
    { key: 't:t1', label: 'Asha', therapistId: 't1', userId: 'u1', workingOn: () => [], closedOn: () => false },
    { key: 't:t2', label: 'Ben', therapistId: 't2', userId: 'u2', workingOn: () => [], closedOn: () => false },
  ],
}));
vi.mock('@/features/leave/TeamLeavePage', () => ({ TeamLeavePage: () => <p>LEAVE TAB BODY</p> }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => list(...a) } }));

import { TeamPage } from './TeamPage';

beforeEach(() => {
  perms.mockReset();
  perms.mockReturnValue({ canManageHr: true, isAdmin: true, role: 'admin', entitlementsLoading: false });
  hours.mockReset();
  leaveNav.mockReset();
  leaveNav.mockReturnValue({ show: true, pending: 2 });
  openNow.mockReset();
  openNow.mockReturnValue(false);
  hours.mockReturnValue({ showHours: true, pendingShifts: 0 });
  list.mockReset();
  list.mockResolvedValue([]);
  navigateTo.mockReset();
});
afterEach(cleanup);

describe('TeamPage', () => {
  it('has no Today tab, and lists Attendance, Leave, Shifts, Staff in that order', () => {
    render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.queryByRole('tab', { name: /Today/ })).toBeNull();
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual(['Attendance', 'Leave', 'Shifts', 'Staff']);
  });

  it('a link with no tab opens Leave while requests wait; an old ?tab=today opens Staff', () => {
    const { rerender } = render(<TeamPage onTabChange={() => {}} />);
    expect(screen.getByText('LEAVE TAB BODY')).toBeTruthy();
    rerender(<TeamPage tab="today" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('a link with no tab opens Attendance during clinic hours when no leave waits, else Staff', () => {
    leaveNav.mockReturnValue({ show: true, pending: 0 });
    openNow.mockReturnValue(true);
    const { rerender } = render(<TeamPage onTabChange={() => {}} />);
    expect(screen.getByText('ATTENDANCE TAB BODY')).toBeTruthy();
    // An asked tab is never replaced, and an unknown one is Staff.
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
    rerender(<TeamPage tab="nope" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
    openNow.mockReturnValue(false);
    rerender(<TeamPage onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('an admin without HR has no Attendance tab', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    render(<TeamPage tab="attendance" onTabChange={() => {}} />);
    expect(screen.queryByRole('tab', { name: /Attendance/ })).toBeNull();
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('changes tab from the tab bar', () => {
    const onTabChange = vi.fn();
    render(<TeamPage tab="people" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('tab', { name: /Leave/ }));
    expect(onTabChange).toHaveBeenCalledWith('leave');
    fireEvent.click(screen.getByRole('tab', { name: /Attendance/ }));
    expect(onTabChange).toHaveBeenCalledWith('attendance');
  });

  it('renders the Leave, Staff and Shifts tab bodies when asked', async () => {
    const { rerender } = render(<TeamPage tab="leave" onTabChange={() => {}} />);
    expect(await screen.findByText('LEAVE TAB BODY')).toBeTruthy();
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(await screen.findByText('PEOPLE (admin)')).toBeTruthy();
    rerender(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(await screen.findByText('HOURS BODY')).toBeTruthy();
    rerender(<TeamPage tab="nope" onTabChange={() => {}} />);
    expect(await screen.findByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('shows the pending shift requests as a badge on the Shifts tab', () => {
    hours.mockReturnValue({ showHours: true, pendingShifts: 3 });
    render(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(screen.getByRole('tab', { name: /Shifts/ }).textContent).toContain('3');
  });

  it('an admin without HR gets Staff (and Shifts), no Leave, and ?tab=leave opens Staff', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    render(<TeamPage tab="leave" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Leave/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Shifts/ })).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('a one-therapist clinic sees Staff alone, with no tab bar', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    hours.mockReturnValue({ showHours: false, pendingShifts: 0 });
    render(<TeamPage onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('a manager with HR on sees People read-only', () => {
    perms.mockReturnValue({ canManageHr: true, isAdmin: false, role: 'manager', entitlementsLoading: false });
    render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (read-only)')).toBeTruthy();
  });

  it('sends anyone who is not an admin, or a manager with HR on, to the Workspace', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: false, role: 'manager', entitlementsLoading: false });
    render(<TeamPage onTabChange={() => {}} />);
    expect(navigateTo).toHaveBeenCalledWith('/workspace');
    cleanup();
    navigateTo.mockReset();
    perms.mockReturnValue({ canManageHr: false, isAdmin: false, role: 'front_desk', entitlementsLoading: false });
    render(<TeamPage onTabChange={() => {}} />);
    expect(navigateTo).toHaveBeenCalledWith('/workspace');
  });

  it('shows nothing and does not redirect while the role is still loading', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: false, role: 'unknown', entitlementsLoading: true });
    const { container } = render(<TeamPage onTabChange={() => {}} />);
    expect(container.innerHTML).toBe('');
    expect(navigateTo).not.toHaveBeenCalled();
  });
});
