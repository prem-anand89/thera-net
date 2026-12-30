// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AttendanceSession } from '@/services/attendanceService';

const perms = vi.fn();
const day = vi.fn();
const tracking = vi.fn();
const requestsOpen = vi.fn();
const leaveList = vi.fn();
const leaveApproved = vi.fn();
const mismatches = vi.fn();
const download = vi.fn();

const clinic = { id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17 };
let pastHours: 'loading' | 'failed' | undefined;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms() }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
vi.mock('@/features/team/people/PersonLink', () => ({ PersonLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('./FixTimesSheet', () => ({
  FixTimesSheet: ({ target, onClose }: { target: { mode: string; session?: { sessionId: string } } | null; onClose: () => void }) => (target ? <p onClick={onClose}>FIX SHEET {target.session?.sessionId}</p> : null),
}));
vi.mock('./csv', async (orig) => ({ ...(await orig<typeof import('./csv')>()), downloadCsv: (...a: unknown[]) => download(...a) }));
vi.mock('@/features/leave/useLeavePeople', () => {
  const sun = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
  const people = [{ key: 't:a', label: 'Sama', therapistId: 'a', userId: 'u-a', workingOn: (d: string) => (sun(d) ? [] : [{ start: 540, end: 1020 }]), closedOn: () => false }];
  return { useLeavePeople: () => (pastHours ? people.map((p) => ({ ...p, pastHours })) : people) };
});
vi.mock('@/services/leaveService', () => ({ leaveService: { list: (...a: unknown[]) => leaveList(...a), listApproved: (...a: unknown[]) => leaveApproved(...a) } }));
vi.mock('@/services/attendanceService', () => ({
  attendanceService: {
    day: (...a: unknown[]) => day(...a),
    tracking: (...a: unknown[]) => tracking(...a),
    requestsOpen: (...a: unknown[]) => requestsOpen(...a),
    mismatches: (...a: unknown[]) => mismatches(...a),
    needsCheck: async () => [],
  },
}));

import { AttendanceTab } from './AttendanceTab';

const sess = (o: Partial<AttendanceSession>): AttendanceSession => ({
  sessionId: 's1', kind: 'therapist', personId: 'a', name: 'Sama', source: 'login', atDesk: false, startedAt: '2026-12-15T03:30:00Z', endedAt: '2026-12-15T11:30:00Z',
  endKind: null, needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null, edited: false, pendingRequest: null, ...o,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
  perms.mockReturnValue({ isAdmin: true, canManageHr: true });
  day.mockReset();
  day.mockResolvedValue([sess({})]);
  tracking.mockReset();
  tracking.mockResolvedValue([{ kind: 'therapist', personId: 'a', tracked: true, explicit: false, firstSessionDay: '2026-12-01' }]);
  requestsOpen.mockReset();
  requestsOpen.mockResolvedValue([]);
  leaveList.mockReset();
  leaveList.mockResolvedValue([]);
  leaveApproved.mockReset();
  leaveApproved.mockResolvedValue([]);
  mismatches.mockReset();
  mismatches.mockResolvedValue([]);
  download.mockReset();
  pastHours = undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function openMonth() {
  render(<AttendanceTab />);
  fireEvent.click(await screen.findByRole('button', { name: 'Month' }));
}

describe('Month register', () => {
  it('starts on Today and switches to Month', async () => {
    render(<AttendanceTab />);
    const today = await screen.findByRole('button', { name: 'Today' });
    expect(today.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(await screen.findByText('December 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(await screen.findByRole('heading', { name: 'Saturday 19 December' })).toBeTruthy();
  });

  it('a normal day is a quiet mark, an absence is a letter, with totals', async () => {
    await openMonth();
    const cell = await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    expect(cell.textContent).toBe('');
    expect(screen.getByLabelText(/Sama, 16 Dec, A/).textContent).toBe('A');
    expect(screen.queryByLabelText(/Sama, 20 Dec/)).toBeNull();
    // Totals are under the name: 15 in, the other workdays before the 19th absent.
    expect(screen.getByRole('button', { name: /Sama, all times/ }).textContent).toMatch(/1 in · \d+ absent/);
    expect(screen.getByText('8h')).toBeTruthy();
  });

  it('shows no absence before the first clock-in day', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'a', tracked: true, explicit: false, firstSessionDay: '2026-12-15' }]);
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    expect(screen.queryByLabelText(/Sama, 14 Dec/)).toBeNull();
    expect(screen.getByText('Started 15 Dec')).toBeTruthy();
    expect(screen.getByLabelText(/Sama, 16 Dec, A/).textContent).toBe('A');
  });

  it('keeps someone no longer on the roster who clocked in this month, with their P days', async () => {
    day.mockResolvedValue([sess({}), sess({ sessionId: 's9', personId: 'gone', name: 'Dheeraj', startedAt: '2026-12-10T03:30:00Z', endedAt: '2026-12-10T11:30:00Z' })]);
    await openMonth();
    const cell = await screen.findByRole('button', { name: /Dheeraj, 10 Dec, P/ });
    expect(cell.textContent).toBe('');
    expect(screen.getByLabelText(/Dheeraj, 11 Dec, WO/)).toBeTruthy();
  });

  it('asks the server for the clinic-zone month', async () => {
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    expect(day).toHaveBeenLastCalledWith('c1', '2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z');
  });

  it('opens the day sheet and fixes times', async () => {
    await openMonth();
    fireEvent.click(await screen.findByRole('button', { name: /Sama, 15 Dec, P/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fix times' }));
    expect(await screen.findByText('FIX SHEET s1')).toBeTruthy();
  });

  it('says so when someone has never clocked in, instead of zeros', async () => {
    day.mockResolvedValue([]);
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'a', tracked: true, explicit: false, firstSessionDay: null }]);
    await openMonth();
    expect((await screen.findByRole('button', { name: /Sama, all times/ })).textContent).toContain('Hasn’t clocked in yet');
    expect(screen.getByText('Nothing to count yet')).toBeTruthy();
    expect(screen.queryByText('0m')).toBeNull();
  });

  it('claims nothing about a start that is not known', async () => {
    day.mockResolvedValue([]);
    tracking.mockResolvedValue([]);
    await openMonth();
    expect((await screen.findByRole('button', { name: /Sama, all times/ })).textContent).toContain('0 in');
    expect(screen.queryByText(/clocked in yet|Started/)).toBeNull();
  });

  it('puts a day that needs a check above the table, and opens it', async () => {
    day.mockResolvedValue([sess({ needsCheck: true })]);
    await openMonth();
    expect(await screen.findByText('1 day needs a check')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check times' }));
    expect(within(screen.getByRole('dialog')).getByText('Auto-closed, please check')).toBeTruthy();
  });

  it('shows approved leave still to come without counting it', async () => {
    leaveApproved.mockResolvedValue([{ id: 'l1', status: 'approved', leaveType: 'casual', therapistId: 'a', staffId: null, dayList: [{ date: '2026-12-29', part: 'full' }] }]);
    await openMonth();
    expect((await screen.findByRole('img', { name: 'Sama, 29 Dec, CL approved' })).textContent).toBe('CL');
    expect(screen.getByRole('button', { name: /Sama, all times/ }).textContent).not.toContain('leave');
    expect(screen.getByText(/CL: casual\./)).toBeTruthy();
  });

  it("lists a person's whole month from their name, and comes back to it after fixing a time", async () => {
    leaveApproved.mockResolvedValue([{ id: 'l1', status: 'approved', leaveType: 'casual', therapistId: 'a', staffId: null, dayList: [{ date: '2026-12-17', part: 'full' }] }]);
    await openMonth();
    fireEvent.click(await screen.findByRole('button', { name: /Sama, all times/ }));
    const list = within(screen.getByRole('dialog', { name: 'Sama, December 2026' }));
    const items = list.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('18 Dec');
    expect(items[1]).toContain('Casual leave');
    expect(items[2]).toContain('Absent, no leave');
    expect(items[3]).toMatch(/9:00 AM to 5:00 PM · 8h/);
    fireEvent.click(list.getByRole('button', { name: 'Fix times' }));
    fireEvent.click(await screen.findByText('FIX SHEET s1'));
    expect(screen.getByRole('dialog', { name: 'Sama, December 2026' })).toBeTruthy();
  });

  it('goes to the previous month and reloads, and never past this month', async () => {
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    const next = screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    day.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText('November 2026')).toBeTruthy();
    await waitFor(() => expect(day).toHaveBeenCalledWith('c1', '2026-10-31T18:30:00.000Z', '2026-11-30T18:30:00.000Z'));
    expect((screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(false);
    day.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(day).toHaveBeenCalledWith('c1', '2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z'));
  });

  it('reads approved leave for the shown month and shows the type of leave', async () => {
    leaveApproved.mockResolvedValue([{ id: 'l1', status: 'approved', leaveType: 'casual', therapistId: 'a', staffId: null, dayList: [{ date: '2026-12-16', part: 'full' }] }]);
    await openMonth();
    expect((await screen.findByLabelText(/Sama, 16 Dec, L/)).textContent).toBe('CL');
    expect(leaveApproved).toHaveBeenCalledWith('c1', '2026-12-01', '2026-12-31');
    leaveApproved.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(leaveApproved).toHaveBeenCalledWith('c1', '2026-11-01', '2026-11-30'));
  });

  it('gives cells without sessions an image role and label', async () => {
    await openMonth();
    expect((await screen.findByRole('img', { name: /Sama, 16 Dec, A/ })).textContent).toBe('A');
  });

  it('exports the register and the sessions with dated file names', async () => {
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export register' }));
    expect(download).toHaveBeenLastCalledWith('attendance-register-2026-12.csv', expect.stringContaining('Name,2026-12-01'));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export sessions' }));
    expect(download).toHaveBeenLastCalledWith('attendance-sessions-2026-12.csv', expect.stringContaining('Person,Date,In,Out'));
  });

  it('reads again quietly when something is answered in Approvals: the month stays on screen', async () => {
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    day.mockClear();
    day.mockReturnValue(new Promise(() => undefined));
    fireEvent(window, new Event('thera:leave-changed'));
    await waitFor(() => expect(day).toHaveBeenCalledWith('c1', '2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z'));
    expect(screen.getByRole('button', { name: /Sama, 15 Dec, P/ })).toBeTruthy();
  });

  it('a quiet read that works clears an earlier error', async () => {
    day.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('boom'));
    await openMonth();
    expect(await screen.findByText("Couldn't load the month.")).toBeTruthy();
    fireEvent(window, new Event('thera:leave-changed'));
    expect(await screen.findByRole('button', { name: /Sama, 15 Dec, P/ })).toBeTruthy();
    expect(screen.queryByText("Couldn't load the month.")).toBeNull();
  });

  it('shows an error with a retry', async () => {
    await openMonth();
    await screen.findByRole('button', { name: /Sama, 15 Dec, P/ });
    day.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText("Couldn't load the month.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Started 1 Dec')).toBeTruthy();
  });

  it('says it needs a connection when offline', async () => {
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await openMonth();
    expect(await screen.findByText('The month register needs a connection.')).toBeTruthy();
    expect(within(document.body).queryByRole('button', { name: 'Export' })).toBeNull();
    spy.mockRestore();
  });
});

describe('Month register: two half days, and hours of past days', () => {
  const half = (part: 'am' | 'pm', leaveType: string) => ({ id: part, status: 'approved', therapistId: 'a', staffId: null, leaveType, startDate: '2026-12-16', endDate: '2026-12-16', dayList: [{ date: '2026-12-16', part }] });

  it('a morning and an afternoon off on one day are a full day of leave, nothing absent', async () => {
    tracking.mockResolvedValue([{ kind: 'therapist', personId: 'a', tracked: true, explicit: false, firstSessionDay: '2026-12-15' }]);
    leaveApproved.mockResolvedValue([half('am', 'casual'), half('pm', 'sick')]);
    await openMonth();
    expect((await screen.findByLabelText(/Sama, 16 Dec, L/)).textContent).toBe('CL');
    // The 17th and 18th are absences; the 16th is not half of one.
    expect(screen.getByRole('button', { name: /Sama, all times/ }).textContent).toMatch(/1 in · 1 leave · 2 absent/);
  });

  it('shows no absences until the hours of past days are known', async () => {
    pastHours = 'loading';
    await openMonth();
    expect(await screen.findByLabelText('Loading the month')).toBeTruthy();
    expect(screen.queryByLabelText(/Sama, 16 Dec/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says it could not load when they cannot be read', async () => {
    pastHours = 'failed';
    await openMonth();
    expect(await screen.findByText("Couldn't load the month.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
