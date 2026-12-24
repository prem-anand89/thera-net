// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const perms = vi.fn();
const list = vi.fn();
const navigateTo = vi.fn();
const hours = vi.fn();
const leaveNav = vi.fn();
const openNow = vi.fn();
const wide = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  Navigate: (props: { to: string }) => {
    navigateTo(props.to);
    return null;
  },
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock('@/components/useMediaQuery', () => ({ useMediaQuery: () => wide() }));
vi.mock('./useTeamHours', () => ({ useTeamHours: () => hours() }));
vi.mock('@/features/settings/TeamSection', () => ({ Therapists: ({ canAdmin }: { canAdmin?: boolean }) => <p>{canAdmin ? 'PEOPLE (admin)' : 'PEOPLE (read-only)'}</p> }));
vi.mock('@/features/settings/ShiftAssignmentsSection', () => ({
  ShiftAssignmentsSection: ({ folding, reveal }: { folding?: boolean; reveal?: boolean }) => <p>HOURS BODY{folding ? ' folding' : ''}{reveal ? ' reveal' : ''}</p>,
}));
vi.mock('@/features/settings/ShiftTemplatesSection', () => ({ ShiftTemplatesSection: () => null }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/domain/clinicRegion', () => ({ clinicToday: () => '2026-12-17', clinicCountryCode: () => '+91', clinicTimezone: () => 'UTC' }));
vi.mock('./attendance/AttendanceTab', () => ({
  AttendanceTab: ({ shifts, onReady }: { shifts?: React.ReactNode; onReady?: () => void }) => (
    <div>
      <p>ATTENDANCE TAB BODY</p>
      {shifts}
      <button type="button" onClick={onReady}>
        table loaded
      </button>
    </div>
  ),
}));
vi.mock('./attendance/AttendanceRulesCard', () => ({
  AttendanceRulesCard: ({ reveal }: { reveal?: boolean }) => <p>RULES CARD{reveal ? ' reveal' : ''}</p>,
}));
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

vi.mock('./approvals/ApprovalsPanel', async (orig) => ({
  ApprovalsButton: (await orig<typeof import('./approvals/ApprovalsPanel')>()).ApprovalsButton,
  ApprovalsPanel: ({ hr, onClose }: { hr: boolean; onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      PANEL {hr ? 'with HR' : 'no HR'}
    </button>
  ),
  ApprovalsSide: ({ count, onHide, onEmpty }: { count: number; onHide: () => void; onEmpty: () => void }) => (
    <aside aria-label="Approvals">
      SIDE {count}
      <button type="button" onClick={onHide}>
        Hide approvals
      </button>
      <button type="button" onClick={onEmpty}>
        list is empty
      </button>
    </aside>
  ),
}));

import { TeamPage } from './TeamPage';

beforeEach(() => {
  perms.mockReset();
  perms.mockReturnValue({ canManageHr: true, isAdmin: true, role: 'admin', entitlementsLoading: false });
  hours.mockReset();
  leaveNav.mockReset();
  leaveNav.mockReturnValue({ show: true, pending: 2, waiting: 0 });
  openNow.mockReset();
  openNow.mockReturnValue(false);
  wide.mockReturnValue(false);
  localStorage.clear();
  hours.mockReturnValue({ showHours: true, pendingShifts: 0 });
  list.mockReset();
  list.mockResolvedValue([]);
  navigateTo.mockReset();
});
afterEach(cleanup);

describe('TeamPage', () => {
  it('has no Today tab, and lists Attendance, Leave, Staff in that order', () => {
    render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.queryByRole('tab', { name: /Today/ })).toBeNull();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Attendance', 'Leave', 'Staff']);
  });

  it('a link with no tab opens Leave while requests wait; an old ?tab=today opens Staff', () => {
    const { rerender } = render(<TeamPage onTabChange={() => {}} />);
    expect(screen.getByText('LEAVE TAB BODY')).toBeTruthy();
    rerender(<TeamPage tab="today" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('a link with no tab opens Attendance during clinic hours when no leave waits, else Staff', () => {
    leaveNav.mockReturnValue({ show: true, pending: 0, waiting: 0 });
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

  it('gives an admin the leave and attendance rules under Attendance, and a manager none', () => {
    const { rerender } = render(<TeamPage tab="attendance" openRules onTabChange={() => {}} />);
    // Waits for the table above it, or the scroll would land short.
    expect(screen.getByText('RULES CARD')).toBeTruthy();
    fireEvent.click(screen.getByText('table loaded'));
    expect(screen.getByText('RULES CARD reveal')).toBeTruthy();
    perms.mockReturnValue({ canManageHr: true, isAdmin: false, role: 'manager', entitlementsLoading: false });
    rerender(<TeamPage tab="attendance" onTabChange={() => {}} />);
    expect(screen.queryByText(/RULES CARD/)).toBeNull();
  });

  it('changes tab from the tab bar', () => {
    const onTabChange = vi.fn();
    render(<TeamPage tab="people" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('tab', { name: /Leave/ }));
    expect(onTabChange).toHaveBeenCalledWith('leave');
    fireEvent.click(screen.getByRole('tab', { name: /Attendance/ }));
    expect(onTabChange).toHaveBeenCalledWith('attendance');
  });

  it('renders the Leave and Staff tab bodies when asked', async () => {
    const { rerender } = render(<TeamPage tab="leave" onTabChange={() => {}} />);
    expect(await screen.findByText('LEAVE TAB BODY')).toBeTruthy();
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(await screen.findByText('PEOPLE (admin)')).toBeTruthy();
    rerender(<TeamPage tab="nope" onTabChange={() => {}} />);
    expect(await screen.findByText('PEOPLE (admin)')).toBeTruthy();
  });

  it('the weekly shifts are under today’s table in Attendance, and an older link to Shifts brings them into view', () => {
    const { unmount } = render(<TeamPage tab="attendance" onTabChange={() => {}} />);
    expect(screen.getByText('ATTENDANCE TAB BODY')).toBeTruthy();
    expect(screen.getByText('HOURS BODY folding')).toBeTruthy();
    unmount();
    const old = render(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(screen.getByRole('tab', { name: 'Attendance', selected: true })).toBeTruthy();
    expect(screen.getByText('HOURS BODY folding reveal')).toBeTruthy();
    old.unmount();
    // The Schedule's link is about the requests in Approvals: the page stays at the top behind them.
    render(<TeamPage tab="hours" openApprovals onTabChange={() => {}} />);
    expect(screen.getByText('HOURS BODY folding')).toBeTruthy();
  });

  it('a clinic with one set of hours has no shifts under Attendance; without HR they are a tab of their own', () => {
    hours.mockReturnValue({ showHours: false, pendingShifts: 0 });
    const { unmount } = render(<TeamPage tab="attendance" onTabChange={() => {}} />);
    expect(screen.queryByText(/HOURS BODY/)).toBeNull();
    unmount();
    hours.mockReturnValue({ showHours: true, pendingShifts: 0 });
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    render(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Shifts', 'Staff']);
    expect(screen.getByText('HOURS BODY')).toBeTruthy();
  });

  it('one Approvals button counts everything waiting, on every tab, and opens the list', () => {
    leaveNav.mockReturnValue({ show: true, pending: 2, waiting: 4 });
    hours.mockReturnValue({ showHours: true, pendingShifts: 3 });
    const { rerender } = render(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Approvals, 9 waiting' })).toBeTruthy();
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approvals, 9 waiting' }));
    fireEvent.click(screen.getByRole('button', { name: 'PANEL with HR' }));
    expect(screen.queryByText(/PANEL/)).toBeNull();
  });

  it('a link can open Approvals on arrival, and closing it clears the link', () => {
    const closed = vi.fn();
    render(<TeamPage tab="hours" openApprovals onApprovalsClosed={closed} onTabChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'PANEL with HR' }));
    expect(closed).toHaveBeenCalled();
    expect(screen.queryByText(/PANEL/)).toBeNull();
  });

  it('without HR, Approvals counts shift requests only; with nothing waiting it has no number', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    leaveNav.mockReturnValue({ show: false, pending: 2, waiting: 4 });
    hours.mockReturnValue({ showHours: true, pendingShifts: 1 });
    const { rerender } = render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Approvals, 1 waiting' })).toBeTruthy();
    hours.mockReturnValue({ showHours: true, pendingShifts: 0 });
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Approvals' })).toBeTruthy();
  });

  it('on a wide screen the list stays open beside the page while something waits, with no button, and goes when nothing does', () => {
    wide.mockReturnValue(true);
    const { rerender } = render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByText(/SIDE 2/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Approvals/ })).toBeNull();
    leaveNav.mockReturnValue({ show: true, pending: 0, waiting: 0 });
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.queryByText(/SIDE/)).toBeNull();
    // Pressing the button then opens the list over the page, which says nothing waits.
    fireEvent.click(screen.getByRole('button', { name: 'Approvals' }));
    expect(screen.getByText(/PANEL/)).toBeTruthy();
  });

  it('hiding the open list is remembered, and the button brings it back', () => {
    wide.mockReturnValue(true);
    const first = render(<TeamPage tab="people" onTabChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide approvals' }));
    expect(screen.queryByText(/SIDE/)).toBeNull();
    first.unmount();
    render(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.queryByText(/SIDE/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Approvals, 2 waiting' }));
    expect(screen.getByText(/SIDE 2/)).toBeTruthy();
    expect(screen.queryByText(/PANEL/)).toBeNull();
  });

  it('goes away when the list has nothing though the count lags, and comes back when the count changes', () => {
    wide.mockReturnValue(true);
    const { rerender } = render(<TeamPage tab="people" onTabChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'list is empty' }));
    expect(screen.queryByText(/SIDE/)).toBeNull();
    leaveNav.mockReturnValue({ show: true, pending: 3, waiting: 0 });
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(screen.getByText(/SIDE 3/)).toBeTruthy();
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
