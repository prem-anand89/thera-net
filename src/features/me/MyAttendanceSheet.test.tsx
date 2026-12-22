// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MyFixRequest, MySession } from '@/services/myAttendanceService';

const shiftOn = vi.fn();
vi.mock('@/app/SelfAttendance', () => ({ useSelfAttendance: () => ({ shiftOn }) }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', timezone: 'Asia/Kolkata' }) }));
const list = vi.fn();
const requests = vi.fn();
const requestFix = vi.fn();
const withdraw = vi.fn();
const edits = vi.fn();
vi.mock('@/services/myAttendanceService', () => ({
  myAttendanceService: {
    list: (...a: unknown[]) => list(...a),
    requests: (...a: unknown[]) => requests(...a),
    requestFix: (...a: unknown[]) => requestFix(...a),
    withdraw: (...a: unknown[]) => withdraw(...a),
    edits: (...a: unknown[]) => edits(...a),
  },
}));

const mine = vi.fn();
vi.mock('@/services/compOffService', () => ({ compOffService: { mine: (...a: unknown[]) => mine(...a) } }));

import { MyAttendanceSheet } from './MyAttendanceSheet';

// "Now" is 2026-12-20 10:00 in Kolkata.
const NOW = new Date('2026-12-20T04:30:00.000Z');
const session = (over: Partial<MySession> = {}): MySession => ({
  sessionId: 's1',
  source: 'login',
  startedAt: '2026-12-18T03:30:00.000Z', // 9:00 AM Kolkata
  endedAt: '2026-12-18T11:10:00.000Z', // 4:40 PM Kolkata (7h 40m)
  endKind: 'clock_out',
  needsCheck: false,
  offDay: false,
  scheduledStartAt: null,
  scheduledEndAt: null,
  edited: false,
  pendingRequest: null,
  ...over,
});

beforeEach(() => {
  mine.mockReset().mockResolvedValue({ available: 0, expiringNext: null, credits: [], uses: [] });
  list.mockReset().mockResolvedValue([session()]);
  requests.mockReset().mockResolvedValue([]);
  requestFix.mockReset().mockResolvedValue(undefined);
  shiftOn.mockReset().mockReturnValue(null); // a day off unless a test says otherwise
  withdraw.mockReset().mockResolvedValue(undefined);
  edits.mockReset().mockResolvedValue([]);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('MyAttendanceSheet', () => {
  it('asks for the month in the clinic zone and shows the session, hours and the total', async () => {
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    await screen.findByTestId('my-session');
    expect(list).toHaveBeenCalledWith('c1', '2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z');
    const row = screen.getByTestId('my-session');
    expect(within(row).getByText('7h 40m')).toBeInTheDocument();
    expect(within(row).getByText(/9:00 AM to 4:40 PM/)).toBeInTheDocument();
    expect(screen.getByText('Total this month: 7h 40m')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    list.mockResolvedValue([]);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    expect(await screen.findByText('No clock-ins this month')).toBeInTheDocument();
  });

  it('tags a day off, an auto-close and an admin fix, and shows the change log on tap', async () => {
    list.mockResolvedValue([session({ offDay: true, needsCheck: true, edited: true })]);
    edits.mockResolvedValue([
      { kind: 'fix', editedAt: '2026-12-19T05:00:00Z', editedByName: 'Ann', oldStartedAt: null, oldEndedAt: null, newStartedAt: '2026-12-18T03:30:00.000Z', newEndedAt: '2026-12-18T11:10:00.000Z', reason: 'forgot' },
    ]);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    await screen.findByText('Day off, extra');
    expect(screen.getByText('Auto-closed, please check')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fixed by an admin' }));
    expect(await screen.findByText(/Fixed by Ann: 9:00 AM to 4:40 PM, forgot/)).toBeInTheDocument();
    expect(edits).toHaveBeenCalledWith('s1');
  });

  it('sends the exact args when asking for a fix', async () => {
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a fix' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for a fix' });
    const times = dialog.querySelectorAll('input[type="time"]');
    fireEvent.change(times[1], { target: { value: '17:30' } });
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'Stayed late' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requestFix).toHaveBeenCalled());
    expect(requestFix).toHaveBeenCalledWith('c1', {
      sessionId: 's1',
      startedAt: '2026-12-18T03:30:00.000Z',
      endedAt: '2026-12-18T12:00:00.000Z',
      reason: 'Stayed late',
      scheduledStart: null,
      scheduledEnd: null,
    });
  });

  it('refuses an end before the start and waits for a reason', async () => {
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a fix' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for a fix' });
    const send = within(dialog).getByRole('button', { name: 'Send request' });
    expect(send).toBeDisabled();
    fireEvent.change(dialog.querySelectorAll('input[type="time"]')[1], { target: { value: '08:00' } });
    expect(await within(dialog).findByText('The end must be after the start.')).toBeInTheDocument();
    expect(send).toBeDisabled();
  });

  it('adds a missing session with no session id', async () => {
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a missing session' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a missing session' });
    fireEvent.change(dialog.querySelector('input[type="date"]') as HTMLInputElement, { target: { value: '2026-12-17' } });
    const times = dialog.querySelectorAll('input[type="time"]');
    fireEvent.change(times[0], { target: { value: '09:00' } });
    fireEvent.change(times[1], { target: { value: '13:00' } });
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'Forgot my phone' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requestFix).toHaveBeenCalled());
    expect(requestFix).toHaveBeenCalledWith('c1', {
      sessionId: null,
      startedAt: '2026-12-17T03:30:00.000Z',
      endedAt: '2026-12-17T07:30:00.000Z',
      reason: 'Forgot my phone',
      scheduledStart: null,
      scheduledEnd: null,
    });
  });

  async function fillMissing() {
    fireEvent.click(await screen.findByRole('button', { name: 'Add a missing session' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a missing session' });
    fireEvent.change(dialog.querySelector('input[type="date"]') as HTMLInputElement, { target: { value: '2026-12-17' } });
    const times = dialog.querySelectorAll('input[type="time"]');
    fireEvent.change(times[0], { target: { value: '09:00' } });
    fireEvent.change(times[1], { target: { value: '13:00' } });
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'Forgot my phone' } });
    return dialog;
  }

  it('sends that day\'s shift with a missing session, so a working day is not saved as a day off', async () => {
    shiftOn.mockReturnValue({ start: '2026-12-17T03:30:00.000Z', end: '2026-12-17T12:00:00.000Z' });
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    const dialog = await fillMissing();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requestFix).toHaveBeenCalled());
    expect(shiftOn).toHaveBeenCalledWith('2026-12-17');
    expect(requestFix).toHaveBeenCalledWith('c1', expect.objectContaining({ sessionId: null, scheduledStart: '2026-12-17T03:30:00.000Z', scheduledEnd: '2026-12-17T12:00:00.000Z' }));
  });

  it('will not send a missing session while the schedule is still loading', async () => {
    shiftOn.mockReturnValue(undefined);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    const dialog = await fillMissing();
    expect(await within(dialog).findByText('Still loading your schedule. Try again in a moment.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(requestFix).not.toHaveBeenCalled();
  });

  it('shows a server refusal verbatim', async () => {
    requestFix.mockRejectedValue(new Error('You have already asked for a fix to this session.'));
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a fix' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ask for a fix' });
    fireEvent.change(dialog.querySelectorAll('input[type="time"]')[1], { target: { value: '17:30' } });
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(await within(dialog).findByText('You have already asked for a fix to this session.')).toBeInTheDocument();
  });

  it('shows "Fix requested" with Withdraw instead of Ask for a fix', async () => {
    list.mockResolvedValue([session({ pendingRequest: 'q1' })]);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    const row = await screen.findByTestId('my-session');
    expect(within(row).getByText('Fix requested')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Ask for a fix' })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(withdraw).toHaveBeenCalledWith('q1'));
  });

  it('hides Ask for a fix beyond 120 days', async () => {
    list.mockResolvedValue([session({ startedAt: '2026-08-01T03:30:00.000Z', endedAt: '2026-08-01T11:30:00.000Z' })]);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    await screen.findByTestId('my-session');
    expect(screen.queryByRole('button', { name: 'Ask for a fix' })).toBeNull();
  });

  it('lists my requests with the admin note', async () => {
    const q = (over: Partial<MyFixRequest>): MyFixRequest => ({
      requestId: 'q', sessionId: 's1', startedAt: '2026-12-18T03:30:00.000Z', endedAt: '2026-12-18T11:10:00.000Z', reason: 'why', status: 'pending',
      decisionNote: null, decidedAt: null, createdAt: '2026-12-19T00:00:00Z', ...over,
    });
    requests.mockResolvedValue([q({ requestId: 'a', status: 'declined', decisionNote: 'Not what the log shows' }), q({ requestId: 'b', status: 'accepted' })]);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    const box = await screen.findByTestId('my-requests');
    expect(within(box).getByText('Declined')).toBeInTheDocument();
    expect(within(box).getByText('Accepted')).toBeInTheDocument();
    expect(within(box).getByText('Admin: Not what the log shows')).toBeInTheDocument();
  });

  it('needs a connection', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
    expect(screen.getByText('My attendance needs a connection.')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    expect(mine).not.toHaveBeenCalled();
  });

  describe('comp-off line', () => {
    const credit = { id: 'k1', sessionId: 's1', workDate: '2026-12-13', status: 'approved' as const, amount: 1, remaining: 1, expiresOn: '2027-03-13', expired: false, reviewNeeded: false, note: null, decidedByName: 'Admin', decidedAt: 'z' };

    it('shows the balance when there is any and opens the history', async () => {
      mine.mockResolvedValue({ available: 1.5, expiringNext: { date: '2027-03-13', amount: 1 }, credits: [credit], uses: [] });
      render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Comp-off: 1.5 days available' }));
      expect(mine).toHaveBeenCalledWith('c1');
      expect(await screen.findByText('Worked 13 Dec')).toBeInTheDocument();
      expect(screen.getByText('Expires 13 Mar: 1')).toBeInTheDocument();
    });

    it('is left out with nothing earned, and when it cannot be read', async () => {
      render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
      await screen.findByTestId('my-session');
      expect(screen.queryByRole('button', { name: /Comp-off/ })).toBeNull();
      cleanup();
      mine.mockRejectedValue(new Error('HR is off'));
      render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
      await screen.findByTestId('my-session');
      expect(screen.queryByRole('button', { name: /Comp-off/ })).toBeNull();
    });

    it('shows a balance of 0 days when credits exist but are all used', async () => {
      mine.mockResolvedValue({ available: 0, expiringNext: null, credits: [{ ...credit, remaining: 0 }], uses: [] });
      render(<MyAttendanceSheet open onClose={() => {}} now={NOW} />);
      expect(await screen.findByRole('button', { name: 'Comp-off: 0 days available' })).toBeInTheDocument();
    });
  });
});
