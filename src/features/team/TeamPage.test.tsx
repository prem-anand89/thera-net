// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LeaveRequest } from '@/domain/leave';

const perms = vi.fn();
const list = vi.fn();
const navigateTo = vi.fn();
const hours = vi.fn();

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
vi.mock('@/domain/clinicRegion', () => ({ clinicToday: () => '2026-12-17', clinicCountryCode: () => '+91' }));
vi.mock('@/features/leave/useTeamLeaveNav', () => ({ useTeamLeaveNav: () => ({ show: true, pending: 2 }), LEAVE_CHANGED_EVENT: 'thera:leave-changed' }));
vi.mock('@/features/leave/useLeavePeople', () => ({
  useLeavePeople: () => [
    { key: 't:t1', label: 'Asha', therapistId: 't1', userId: 'u1', workingOn: () => [], closedOn: () => false },
    { key: 't:t2', label: 'Ben', therapistId: 't2', userId: 'u2', workingOn: () => [], closedOn: () => false },
  ],
}));
vi.mock('@/features/leave/TeamLeavePage', () => ({ TeamLeavePage: () => <p>LEAVE TAB BODY</p> }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => list(...a) } }));

import { TeamPage } from './TeamPage';

const approved = (over: Partial<LeaveRequest>): LeaveRequest => ({
  id: 'r', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2026-12-17', endDate: '2026-12-17', days: 1,
  dayList: [{ date: '2026-12-17', part: 'full' }], reason: null, status: 'approved', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '', ...over,
});

beforeEach(() => {
  perms.mockReset();
  perms.mockReturnValue({ canManageHr: true, isAdmin: true, role: 'admin', entitlementsLoading: false });
  hours.mockReset();
  hours.mockReturnValue({ showHours: true, pendingShifts: 0 });
  list.mockReset();
  list.mockResolvedValue([]);
  navigateTo.mockReset();
});
afterEach(cleanup);

describe('TeamPage', () => {
  it('shows Today first with who is away and how many leave requests wait', async () => {
    list.mockResolvedValue([approved({}), approved({ id: 'h', therapistId: 't2', dayList: [{ date: '2026-12-17', part: 'am' }] }), approved({ id: 'p', status: 'pending' })]);
    render(<TeamPage onTabChange={() => {}} />);
    expect(await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent === 'Away today: Asha, Ben (morning)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /1 leave request is waiting for you/ })).toBeTruthy();
  });

  it('says so when nobody is away and nothing waits', async () => {
    render(<TeamPage onTabChange={() => {}} />);
    expect(await screen.findByText('Nobody is away today.')).toBeTruthy();
    expect(screen.getByText('No leave requests are waiting.')).toBeTruthy();
  });

  it('opens the Leave tab from the waiting line and from the tab bar', async () => {
    list.mockResolvedValue([approved({ id: 'p', status: 'pending' })]);
    const onTabChange = vi.fn();
    render(<TeamPage onTabChange={onTabChange} />);
    fireEvent.click(await screen.findByRole('button', { name: /waiting for you/ }));
    expect(onTabChange).toHaveBeenCalledWith('leave');
    fireEvent.click(screen.getByRole('tab', { name: /Leave/ }));
    expect(onTabChange).toHaveBeenCalledTimes(2);
  });

  it('renders the Leave, People and Hours tab bodies when asked', async () => {
    const { rerender } = render(<TeamPage tab="leave" onTabChange={() => {}} />);
    expect(await screen.findByText('LEAVE TAB BODY')).toBeTruthy();
    rerender(<TeamPage tab="people" onTabChange={() => {}} />);
    expect(await screen.findByText('PEOPLE (admin)')).toBeTruthy();
    rerender(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(await screen.findByText('HOURS BODY')).toBeTruthy();
    rerender(<TeamPage tab="nope" onTabChange={() => {}} />);
    expect(await screen.findByText('Nobody is away today.')).toBeTruthy();
  });

  it('shows the pending shift requests as a badge on the Hours tab', () => {
    hours.mockReturnValue({ showHours: true, pendingShifts: 3 });
    render(<TeamPage tab="hours" onTabChange={() => {}} />);
    expect(screen.getByRole('tab', { name: /Hours/ }).textContent).toContain('3');
  });

  it('an admin without HR gets People (and Hours), no Today or Leave, and ?tab=leave opens People', () => {
    perms.mockReturnValue({ canManageHr: false, isAdmin: true, role: 'admin', entitlementsLoading: false });
    render(<TeamPage tab="leave" onTabChange={() => {}} />);
    expect(screen.getByText('PEOPLE (admin)')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Today|Leave/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Hours/ })).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('a one-therapist clinic sees People alone, with no tab bar', () => {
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
