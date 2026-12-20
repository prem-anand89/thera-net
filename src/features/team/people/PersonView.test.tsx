// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic, Therapist } from '@/domain/types';
import type { ClinicStaff } from '@/domain/clinicStaff';
import type { PeopleRow } from './peopleRows';

const clinic = { id: 'c1', name: 'Clinic', bookingStartHour: 9, bookingEndHour: 17, closedWeekdays: [0], hrEnabled: true } as Clinic;
let perms: { canManageHr: boolean; canViewTeamPay: boolean; isAdmin: boolean; hrOn?: boolean } = { canManageHr: true, canViewTeamPay: true, isAdmin: true, hrOn: true };
const leaveList = vi.fn();
const leaveDecide = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search }: { children: React.ReactNode; to: string; search?: Record<string, string> }) => <a href={to + (search?.tab ? `?tab=${search.tab}` : '')}>{children}</a>,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: () => null, getSupabase: () => null }));
vi.mock('@/services', () => ({ clinicStaffService: { save: vi.fn(), list: vi.fn() } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a), decide: (...a: unknown[]) => leaveDecide(...a) } }));
vi.mock('@/features/leave/useLeavePeople', () => ({
  useLeavePeople: () => [{ key: 't:t1', label: 'Asha', therapistId: 't1', userId: null, workingOn: () => [{ start: 540, end: 960 }], closedOn: () => false }],
}));
vi.mock('@/features/leave/useLeaveLookup', () => ({ useLeaveLookup: () => () => [] }));
vi.mock('@/features/leave/LeaveSheet', () => ({ LeaveSheet: () => null }));
vi.mock('@/features/settings/ShiftSheet', () => ({ ShiftSheet: () => <p>HOURS SHEET</p> }));
vi.mock('@/features/settings/SupportStaffShiftsCard', () => ({ SupportStaffShiftsCard: ({ onlyStaffId }: { onlyStaffId?: string }) => <p>STAFF SHIFTS {onlyStaffId}</p> }));
vi.mock('@/features/settings/shiftUtils', () => ({ describeSchedule: () => ({ summary: 'Mon–Sat 9–4', headline: '' }), formatRange12h: (s: number, e: number) => `${s}-${e}` }));
// The cards have their own tests; here they are stubs that show what the page gave them.
vi.mock('./PersonCards', async () => {
  const Card = ({ title, note, action, children }: { title: string; note?: import('react').ReactNode; action?: import('react').ReactNode; children?: import('react').ReactNode }) => (
    <section aria-label={title}>
      {note}
      {action}
      {children}
    </section>
  );
  return {
    Card,
    ProfileCard: ({ canEdit }: { canEdit: boolean }) => <p>PROFILE edit={String(canEdit)}</p>,
    StaffProfileCard: ({ canEdit, moreAction }: { canEdit: boolean; moreAction?: import('react').ReactNode }) => (
      <section>
        <p>STAFF PROFILE edit={String(canEdit)}</p>
        {moreAction}
      </section>
    ),
    AccessCard: ({ footer }: { footer: import('react').ReactNode }) => <section aria-label="Access">ACCESS{footer}</section>,
    CalendarCard: () => <p>CALENDAR</p>,
  };
});

let pinOnlyMock: boolean | null = false;
const openSessions = vi.fn();
vi.mock('@/services/deskService', () => ({ deskService: { openSessions: (...a: unknown[]) => openSessions(...a) } }));
vi.mock('./DeskAttendance', () => ({
  DeskPinCard: () => <p>DESK PIN CARD</p>,
  ClockInOut: ({ hasLogin }: { hasLogin?: boolean }) => <p>CLOCK PILL login={String(Boolean(hasLogin))}</p>,
  ClockingInCard: () => <p>CLOCKING IN CARD</p>,
  TrackAttendanceCard: () => <p>TRACK CARD</p>,
  useDeskPinOnly: () => ({ pinOnly: pinOnlyMock, error: null, busy: false, choose: async () => {} }),
}));

vi.mock('./CompOffCard', () => ({ CompOffCard: ({ kind, id }: { kind: string; id: string }) => <p>COMP-OFF CARD {kind} {id}</p> }));

import { PersonView, type PersonActions } from './PersonView';

const therapist: Therapist = { id: 't1', clinicId: 'c1', name: 'Asha', active: true, registrationNo: 'L-22555', updatedAt: '' };
const staff: ClinicStaff = { id: 's1', clinicId: 'c1', userId: null, name: 'Ramesh', roleKind: 'housekeeping', phone: '98', joinedDate: null, shiftSchedule: {}, active: true, deleted: false, updatedAt: '' };
const member = { userId: 'u1', email: 'a@x.test', role: 'therapist', displayName: 'Asha', status: 'invited' as const, invitedAt: '2026-11-08T00:00:00Z', lastSignInAt: null, lastActiveAt: null };

const rowOf = (over: Partial<PeopleRow>): PeopleRow => ({
  key: 'k', kind: 'therapist', id: 't1', name: 'Asha', email: 'a@x.test', roleLabel: 'Therapist', status: 'Invited 8 Nov', statusDetail: 'Invited 8 Nov · not signed in yet', tone: 'wait', lastSeen: null, doesNotTreat: false,
  person: { key: 'u1', member, therapist }, staff: null, section: 'therapists', ...over,
});

const actions: PersonActions = { onAddDeskPerson: vi.fn(), onRevoke: vi.fn(), onResend: vi.fn(), onDeactivateTherapist: vi.fn(), onDeleteTherapist: vi.fn(), revoking: false, resending: false, onEditStaff: vi.fn(), onStaffChanged: vi.fn() };
const editorProps = { clinicId: 'c1', clinic, onSaved: vi.fn(), onPhotoUpload: vi.fn() };

const view = (row: PeopleRow, canAdmin: boolean) =>
  render(<PersonView row={row} canAdmin={canAdmin} isLastAdmin={false} membersLoaded editorProps={editorProps} actions={actions} templates={[]} assignments={[]} />);

const pendingLeave = { id: 'r1', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2099-01-02', endDate: '2099-01-03', days: 2, dayList: [], reason: 'Family', status: 'pending', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: '2026-12-01', updatedAt: '2026-12-01T05:06:07.123456+00:00' };

beforeEach(() => {
  perms = { canManageHr: true, canViewTeamPay: true, isAdmin: true, hrOn: true };
  leaveList.mockReset().mockResolvedValue([]);
  openSessions.mockReset().mockResolvedValue([]);
  leaveDecide.mockReset().mockResolvedValue(undefined);
  Object.values(actions).forEach((f) => typeof f === 'function' && 'mockReset' in f && (f as ReturnType<typeof vi.fn>).mockReset());
});
afterEach(cleanup);

describe('PersonView — shared desk login', () => {
  const deskRow = () => rowOf({ kind: 'login', id: 'u9', name: 'Front desk', roleLabel: 'Front desk', section: 'shared', person: { key: 'u9', member: { ...member, userId: 'u9', role: 'front_desk', status: 'active' as never, sharedDesk: true }, therapist: null }, status: 'Active', statusDetail: 'Active', tone: 'ok' });
  it('says who uses it, and shows no hours, leave or pay', () => {
    perms = { ...perms, hrOn: false };
    render(<PersonView row={deskRow()} canAdmin isLastAdmin={false} membersLoaded editorProps={{ ...editorProps, usedBy: ['Priya K', 'Ravi'], usedByStaff: [{ id: 's7', name: 'Priya K' }, { id: 's8', name: 'Ravi' }] }} actions={actions} templates={[]} assignments={[]} />);
    expect(screen.getByRole('region', { name: 'Used by' })).toHaveTextContent(/Priya K.*Ravi/);
    expect(screen.getByRole('button', { name: '+ Add desk person' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Priya K' })).toBeInTheDocument();
    expect(screen.getByText('Shared desk login', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'This week' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Leave' })).toBeNull();
  });
});

describe('PersonView — therapist', () => {
  it('puts the usual hours on the title row and shows a day that matches them as just its date', async () => {
    view(rowOf({}), true);
    await screen.findByText('No leave coming up.');
    const week = screen.getByRole('region', { name: 'This week' });
    expect(week).toHaveTextContent('Usual hours: Mon–Sat 9–4');
    // Every day shares the usual hours, so no tile repeats them.
    expect(week.querySelectorAll('li')).toHaveLength(7);
    expect(week).not.toHaveTextContent('540-960');
  });

  it('shows one status line (the account status while the login is not set up), the cards, this week and leave', async () => {
    view(rowOf({}), true);
    expect(screen.getAllByText(/Invited 8 Nov · not signed in yet/)).toHaveLength(1);
    expect(screen.getByText('PROFILE edit=true')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Access' })).toBeInTheDocument();
    expect(screen.getByText('CALENDAR')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This week' })).toBeInTheDocument();
    expect(await screen.findByText('No leave coming up.')).toBeInTheDocument();
  });

  it('says what they are doing today once the account is active', () => {
    view(rowOf({ status: 'Active', statusDetail: 'Active', tone: 'ok', person: { key: 'u1', member: { ...member, status: 'active' as never }, therapist } }), true);
    expect(screen.getByText(/Working today · 540-960/)).toBeInTheDocument();
  });

  it('puts the account actions at the foot of the Access card and only Resend / Delete in the ⋯ menu', () => {
    view(rowOf({}), true);
    fireEvent.click(screen.getByRole('button', { name: 'Stop treating patients' }));
    expect(actions.onDeactivateTherapist).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke login' }));
    expect(actions.onRevoke).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Asha' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));
    expect(actions.onResend).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Asha' }));
    expect(screen.queryByRole('menuitem', { name: 'Revoke access' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Deactivate' })).toBeNull();
  });

  it('gives a manager the page and Edit hours, but read-only profile and no Access, Calendar, ⋯ or camera', () => {
    perms = { canManageHr: true, canViewTeamPay: true, isAdmin: false };
    view(rowOf({}), false);
    expect(screen.getByText('PROFILE edit=false')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Access' })).toBeNull();
    expect(screen.queryByText('CALENDAR')).toBeNull();
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change photo' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit hours' }));
    expect(screen.getByText('HOURS SHEET')).toBeInTheDocument();
  });

  it('an admin can change the photo', () => {
    view(rowOf({}), true);
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeInTheDocument();
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Photo file'), { target: { files: [file] } });
    expect(editorProps.onPhotoUpload).toHaveBeenCalledWith(file);
  });

  it('shows Payouts in Numbers only when pay can be viewed, and the leave section only with HR on', async () => {
    view(rowOf({}), true);
    expect(screen.getByRole('link', { name: 'Payouts in Numbers →' })).toBeInTheDocument();
    cleanup();
    perms = { canManageHr: false, canViewTeamPay: false, isAdmin: true };
    view(rowOf({}), true);
    expect(screen.queryByRole('link', { name: 'Payouts in Numbers →' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Leave' })).toBeNull();
  });

  it('says an inactive therapist is off the schedule instead of loading forever', () => {
    view(rowOf({ person: { key: 'u1', member, therapist: { ...therapist, active: false } } }), true);
    expect(screen.getByText('Not on the schedule while inactive.')).toBeInTheDocument();
  });

  it('names the next leave', async () => {
    leaveList.mockResolvedValue([{ ...pendingLeave, status: 'approved' }]);
    view(rowOf({}), true);
    expect(await screen.findByText(/Next away:/)).toBeInTheDocument();
  });
});

describe('PersonView — Needs attention', () => {
  it('lists a pending leave request with Approve and Decline, and decides it in place', async () => {
    leaveList.mockResolvedValue([pendingLeave]);
    view(rowOf({}), true);
    const box = await screen.findByRole('region', { name: 'Needs attention' });
    expect(box).toHaveTextContent('Leave request');
    expect(box).toHaveTextContent('Family');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(leaveDecide).toHaveBeenCalledWith('r1', true, undefined, '2026-12-01T05:06:07.123456+00:00'));
  });

  it('is hidden when nothing is waiting; a missing designation is not an alarm', async () => {
    view(rowOf({}), true);
    await screen.findByText('No leave coming up.');
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    expect(screen.queryByText('No designation on file')).toBeNull();
    expect(screen.queryByText(/utilisation/)).toBeNull();
  });

  it('keeps Revoke login off the viewer\'s own page', async () => {
    view(rowOf({ person: { key: 'me', member: { ...member, userId: 'me', role: 'admin', status: 'active' as never }, therapist } }), true);
    await screen.findByText('No leave coming up.');
    expect(screen.queryByRole('button', { name: 'Revoke login' })).toBeNull();
    expect(screen.getByText(/You cannot revoke your own login here/)).toBeInTheDocument();
  });
});

describe('PersonView — support staff and login-only', () => {
  const staffRow = (st: ClinicStaff) => rowOf({ kind: 'staff', id: 's1', name: 'Ramesh', roleLabel: 'Housekeeping', person: null, staff: st, status: 'Active', statusDetail: 'Active', tone: 'ok' });

  it('a staff page has their shifts, an editable profile and Deactivate for a manager, but not on their own row', async () => {
    perms = { canManageHr: true, canViewTeamPay: false, isAdmin: false };
    view(staffRow(staff), false);
    expect(screen.getByText('STAFF SHIFTS s1')).toBeInTheDocument();
    expect(screen.getByText('STAFF PROFILE edit=true')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    cleanup();
    view(staffRow({ ...staff, userId: 'me' }), false);
    expect(screen.getByText('STAFF PROFILE edit=false')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('an admin on a staff page can reach the link-a-login window', () => {
    view(staffRow(staff), true);
    fireEvent.click(screen.getByRole('button', { name: /Link a login or remove/ }));
    expect(actions.onEditStaff).toHaveBeenCalledWith(staff);
  });

  it('a login-only page has Access for an admin and no week, stats or shifts', () => {
    view(rowOf({ kind: 'login', id: 'u1', person: { key: 'u1', member: { ...member, role: 'admin', status: 'active' as never }, therapist: null }, roleLabel: 'Admin', status: 'Active', statusDetail: 'Active', tone: 'ok' }), true);
    expect(screen.getByRole('region', { name: 'Access' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'This week' })).toBeNull();
    expect(screen.queryByText(/STAFF SHIFTS/)).toBeNull();
    expect(screen.queryByText('CALENDAR')).toBeNull();
  });
});

describe('desk PIN and clock pills', () => {
  const noLogin = rowOf({ kind: 'staff', id: 's1', name: 'Ramesh', person: null, staff: { ...staff }, section: 'staff' as PeopleRow['section'] });
  it('shows both for an admin on a person without a login', () => {
    view(noLogin, true);
    expect(screen.getByText('DESK PIN CARD')).toBeInTheDocument();
    expect(screen.getByText(/CLOCK PILL/)).toBeInTheDocument();
  });
  it('shows the clock pill but no PIN row to a manager', () => {
    perms = { ...perms, isAdmin: false };
    view(noLogin, false);
    expect(screen.queryByText('DESK PIN CARD')).not.toBeInTheDocument();
    expect(screen.getByText(/CLOCK PILL/)).toBeInTheDocument();
  });
  it('shows neither when HR is off', () => {
    perms = { ...perms, canManageHr: false, hrOn: false };
    view(noLogin, true);
    expect(screen.queryByText('DESK PIN CARD')).not.toBeInTheDocument();
    expect(screen.queryByText(/CLOCK PILL/)).not.toBeInTheDocument();
  });
  it('shows the clock pill and the Clocking in card, but no PIN card, for an admin on someone with a login', () => {
    view(rowOf({}), true);
    expect(screen.queryByText('DESK PIN CARD')).not.toBeInTheDocument();
    expect(screen.getByText('CLOCK PILL login=true')).toBeInTheDocument();
    expect(screen.getByText('CLOCKING IN CARD')).toBeInTheDocument();
  });
  it('shows the PIN card for a login person set to PIN at the desk only', () => {
    pinOnlyMock = true;
    view(rowOf({}), true);
    expect(screen.getByText('DESK PIN CARD')).toBeInTheDocument();
    pinOnlyMock = false;
  });
  it('shows the Track attendance card to an admin on a roster person (also their own page), not to a manager or with HR off', () => {
    view(rowOf({}), true);
    expect(screen.getByText('TRACK CARD')).toBeInTheDocument();
    cleanup();
    view(rowOf({ person: { key: 'me', member: { ...member, userId: 'me' }, therapist } }), true);
    expect(screen.getByText('TRACK CARD')).toBeInTheDocument();
    cleanup();
    perms = { ...perms, isAdmin: false };
    view(rowOf({}), false);
    expect(screen.queryByText('TRACK CARD')).not.toBeInTheDocument();
    cleanup();
    perms = { ...perms, isAdmin: true, hrOn: false };
    view(rowOf({}), true);
    expect(screen.queryByText('TRACK CARD')).not.toBeInTheDocument();
  });
  it('shows the Comp-off card to an HR manager and to the person themselves, not to anyone else or with HR off', () => {
    view(rowOf({}), true);
    expect(screen.getByText('COMP-OFF CARD therapist t1')).toBeInTheDocument();
    cleanup();
    perms = { ...perms, canManageHr: false, isAdmin: false };
    view(rowOf({}), false);
    expect(screen.queryByText(/COMP-OFF CARD/)).not.toBeInTheDocument();
    cleanup();
    view(rowOf({ person: { key: 'me', member: { ...member, userId: 'me' }, therapist } }), false);
    expect(screen.getByText('COMP-OFF CARD therapist t1')).toBeInTheDocument();
    cleanup();
    perms = { ...perms, canManageHr: true, isAdmin: true, hrOn: false };
    view(rowOf({}), true);
    expect(screen.queryByText(/COMP-OFF CARD/)).not.toBeInTheDocument();
  });
  it('shows the pill but not the Clocking in card to a manager, and neither without Manage HR', () => {
    perms = { ...perms, isAdmin: false };
    view(rowOf({}), false);
    expect(screen.getByText(/CLOCK PILL/)).toBeInTheDocument();
    expect(screen.queryByText('CLOCKING IN CARD')).not.toBeInTheDocument();
    cleanup();
    perms = { ...perms, canManageHr: false };
    view(rowOf({}), false);
    expect(screen.queryByText(/CLOCK PILL/)).not.toBeInTheDocument();
  });
  it('shows neither on the viewer\'s own page', () => {
    view(rowOf({ person: { key: 'me', member: { ...member, userId: 'me' }, therapist } }), true);
    expect(screen.queryByText(/CLOCK PILL/)).not.toBeInTheDocument();
    expect(screen.queryByText('CLOCKING IN CARD')).not.toBeInTheDocument();
  });
  it('shows neither for a person with a login when HR is off', () => {
    perms = { ...perms, canManageHr: false, hrOn: false };
    view(rowOf({}), true);
    expect(screen.queryByText(/CLOCK PILL/)).not.toBeInTheDocument();
    expect(screen.queryByText('CLOCKING IN CARD')).not.toBeInTheDocument();
  });
});

describe('Clocked in now on the shared login page', () => {
  const shared = rowOf({ kind: 'staff', id: 'x', name: 'Front desk', person: { key: 'u9', member: { ...member, role: 'front_desk', status: 'active' as const }, therapist: null }, staff: null, section: 'shared' as PeopleRow['section'] });
  const usedProps = { ...editorProps, usedByStaff: [{ id: 's1', name: 'Ramesh' }] };
  const viewShared = () =>
    render(<PersonView row={shared} canAdmin isLastAdmin={false} membersLoaded editorProps={usedProps} actions={actions} templates={[]} assignments={[]} />);
  const sess = (o: object) => ({ sessionId: 'a', kind: 'staff', personId: 's1', name: 'Priya', atDesk: false, source: 'desk', startedAt: '2026-12-18T04:10:00Z', clockedByName: null, ...o });

  it('lists open sessions', async () => {
    openSessions.mockResolvedValue([sess({ name: 'Priya', atDesk: true }), sess({ sessionId: 'b', personId: 's2', name: 'Anita', clockedByName: 'Prem Anand' })]);
    viewShared();
    expect(await screen.findByText('Priya')).toBeInTheDocument();
    expect(screen.getByText('At the desk')).toBeInTheDocument();
    expect(screen.getByText('Anita')).toBeInTheDocument();
    expect(screen.getByText(/9:40 AM · by Prem Anand/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add desk person' })).toBeInTheDocument();
  });
  it('says nobody is clocked in', async () => {
    openSessions.mockResolvedValue([]);
    viewShared();
    expect(await screen.findByText('Nobody is clocked in')).toBeInTheDocument();
  });
  it('keeps the Used by list when HR is off', () => {
    perms = { ...perms, canManageHr: false, hrOn: false };
    openSessions.mockClear();
    viewShared();
    expect(screen.getByText('Ramesh')).toBeInTheDocument();
    expect(openSessions).not.toHaveBeenCalled();
  });
});
