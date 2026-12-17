// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Clinic, Therapist } from '@/domain/types';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { PeopleRow } from './peopleRows';

const clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 17, closedWeekdays: [0], hrEnabled: true } as Clinic;
let perms = { canManageHr: true, canViewTeamPay: true, isAdmin: true };
const leaveList = vi.fn();
const editorOpen = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search }: { children: React.ReactNode; to: string; search?: Record<string, string> }) => <a href={to + (search?.tab ? `?tab=${search.tab}` : '')}>{children}</a>,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('@/services', () => ({ clinicStaffService: { save: vi.fn(), list: vi.fn() } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a) } }));
vi.mock('@/features/leave/useLeavePeople', () => ({
  useLeavePeople: () => [{ key: 't:t1', label: 'Asha', therapistId: 't1', userId: null, workingOn: () => [{ start: 540, end: 960 }], closedOn: () => false }],
}));
vi.mock('@/features/leave/useLeaveLookup', () => ({ useLeaveLookup: () => () => [] }));
vi.mock('@/features/leave/LeaveSheet', () => ({ LeaveSheet: () => null }));
vi.mock('@/features/settings/ShiftSheet', () => ({ ShiftSheet: () => <p>HOURS SHEET</p> }));
vi.mock('@/features/settings/SupportStaffShiftsCard', () => ({ SupportStaffShiftsCard: ({ onlyStaffId }: { onlyStaffId?: string }) => <p>STAFF SHIFTS {onlyStaffId}</p> }));
vi.mock('@/features/settings/TeamSection', async () => {
  const React = await import('react');
  return {
    PersonEditor: React.forwardRef((_p: unknown, ref: React.Ref<{ openEdit: () => void; openHours: () => void }>) => {
      React.useImperativeHandle(ref, () => ({ openEdit: () => editorOpen(), openHours: () => {} }));
      return null;
    }),
  };
});
vi.mock('@/features/settings/shiftUtils', () => ({ describeSchedule: () => ({ summary: 'Mon–Sat 9–4', headline: '' }), formatRange12h: (s: number, e: number) => `${s}-${e}` }));

import { PersonView, type PersonActions } from './PersonView';

const therapist: Therapist = { id: 't1', clinicId: 'c1', name: 'Asha', active: true, registrationNo: 'L-22555', updatedAt: '' };
const staff: ClinicStaff = { id: 's1', clinicId: 'c1', userId: null, name: 'Ramesh', roleKind: 'housekeeping', phone: '98', joinedDate: null, shiftSchedule: {}, active: true, deleted: false, updatedAt: '' };
const member = { userId: 'u1', email: 'a@x.test', role: 'therapist', displayName: 'Asha', status: 'invited' as const, invitedAt: '2026-11-08T00:00:00Z', lastSignInAt: null, lastActiveAt: null };

const rowOf = (over: Partial<PeopleRow>): PeopleRow => ({
  key: 'k', kind: 'therapist', id: 't1', name: 'Asha', email: 'a@x.test', roleLabel: 'Therapist', status: 'Invited 8 Nov', statusDetail: 'Invited 8 Nov · not signed in yet', tone: 'wait', lastSeen: null, doesNotTreat: false,
  person: { key: 'u1', member, therapist }, staff: null, order: 2, ...over,
});

const actions: PersonActions = { onRevoke: vi.fn(), onResend: vi.fn(), onDeactivateTherapist: vi.fn(), onDeleteTherapist: vi.fn(), revoking: false, resending: false, onEditStaff: vi.fn(), onStaffChanged: vi.fn() };
const editorProps = { clinicId: 'c1', clinic, onSaved: vi.fn(), onPhotoUpload: vi.fn() };

const view = (row: PeopleRow, canAdmin: boolean) =>
  render(<PersonView row={row} canAdmin={canAdmin} isLastAdmin={false} membersLoaded editorProps={editorProps} actions={actions} templates={[]} assignments={[]} />);

beforeEach(() => {
  perms = { canManageHr: true, canViewTeamPay: true, isAdmin: true };
  leaveList.mockReset().mockResolvedValue([]);
  editorOpen.mockReset();
  Object.values(actions).forEach((f) => typeof f === 'function' && 'mockReset' in f && (f as ReturnType<typeof vi.fn>).mockReset());
});
afterEach(cleanup);

describe('PersonView — therapist', () => {
  it('shows one account status, the details, this week and leave', async () => {
    view(rowOf({}), true);
    expect(screen.getAllByText(/Invited 8 Nov · not signed in yet/)).toHaveLength(1);
    expect(screen.getByText('L-22555')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This week' })).toBeInTheDocument();
    expect(await screen.findByText('No leave coming up.')).toBeInTheDocument();
    expect(screen.queryByText('On leave')).toBeNull();
  });

  it('gives an admin Edit, Login and role, and the ⋯ menu with Resend, Deactivate and Revoke', () => {
    view(rowOf({}), true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    expect(editorOpen).toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Login and role' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Asha' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));
    expect(actions.onResend).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Asha' }));
    expect(screen.getByRole('menuitem', { name: 'Deactivate' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Revoke access' })).toBeInTheDocument();
  });

  it('gives a manager the page and Edit hours, but no Edit, Login and role, or ⋯ menu', () => {
    perms = { canManageHr: true, canViewTeamPay: true, isAdmin: false };
    view(rowOf({}), false);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Login and role' })).toBeNull();
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit hours' }));
    expect(screen.getByText('HOURS SHEET')).toBeInTheDocument();
  });

  it('shows Pay in Numbers only when pay can be viewed, and the leave section only with HR on', async () => {
    view(rowOf({}), true);
    expect(screen.getByRole('link', { name: 'Pay in Numbers →' })).toBeInTheDocument();
    cleanup();
    perms = { canManageHr: false, canViewTeamPay: false, isAdmin: true };
    view(rowOf({}), true);
    expect(screen.queryByRole('link', { name: 'Pay in Numbers →' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Leave' })).toBeNull();
  });

  it('says an inactive therapist is off the schedule instead of loading forever', () => {
    view(rowOf({ person: { key: 'u1', member, therapist: { ...therapist, active: false } } }), true);
    expect(screen.getByText('Not on the schedule while inactive.')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'This week' })).queryByText('Loading…')).toBeNull();
  });

  it('marks approved leave on the week and names the next leave', async () => {
    leaveList.mockResolvedValue([{ id: 'r', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2099-01-02', endDate: '2099-01-03', days: 2, dayList: [], reason: null, status: 'approved', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '2026-12-01' }]);
    view(rowOf({}), true);
    expect(await screen.findByText(/Next away:/)).toBeInTheDocument();
  });
});

describe('PersonView — support staff and login-only', () => {
  it('a staff page has their shifts and a Deactivate button for a manager, but not on their own row', async () => {
    perms = { canManageHr: true, canViewTeamPay: false, isAdmin: false };
    view(rowOf({ kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', person: null, staff, status: 'Active', statusDetail: 'Active', tone: 'ok' }), false);
    expect(screen.getByText('STAFF SHIFTS s1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    cleanup();
    view(rowOf({ kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', person: null, staff: { ...staff, userId: 'me' }, status: 'Active', statusDetail: 'Active', tone: 'ok' }), false);
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('lets a manager edit a staff member, but not their own row', () => {
    perms = { canManageHr: true, canViewTeamPay: false, isAdmin: false };
    const staffRow = (st: ClinicStaff) => rowOf({ kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', person: null, staff: st, status: 'Active', statusDetail: 'Active', tone: 'ok' });
    view(staffRow(staff), false);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(actions.onEditStaff).toHaveBeenCalledWith(staff);
    cleanup();
    view(staffRow({ ...staff, userId: 'me' }), false);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('a login-only page has Login and role for an admin and no hours or shifts', () => {
    view(rowOf({ kind: 'login', id: 'u1', person: { key: 'u1', member: { ...member, role: 'admin' }, therapist: null }, roleLabel: 'Admin' }), true);
    expect(screen.getByRole('region', { name: 'Login and role' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'This week' })).toBeNull();
    expect(screen.queryByText(/STAFF SHIFTS/)).toBeNull();
  });

  it('shows departments to an admin only', () => {
    const withDepts = rowOf({ kind: 'login', id: 'u1', person: { key: 'u1', member: { ...member, role: 'admin', departments: ['clinic'] }, therapist: null }, roleLabel: 'Admin' });
    view(withDepts, true);
    expect(screen.getByText('Departments')).toBeInTheDocument();
    cleanup();
    perms = { canManageHr: true, canViewTeamPay: false, isAdmin: false };
    view(withDepts, false);
    expect(screen.queryByText('Departments')).toBeNull();
  });
});
