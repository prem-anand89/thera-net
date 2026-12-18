// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import type { DeskPerson, OpenSession } from '@/services/deskService';

const people = vi.fn();
const startPin = vi.fn();
const removePin = vi.fn();
const openSessions = vi.fn();
const adminClock = vi.fn();
const setDeskPinOnly = vi.fn();
const single = vi.fn();
const fromTable = vi.fn();
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ from: (t: string) => ({ select: () => ({ eq: () => ({ single: () => { fromTable(t); return single(); } }) }) }) }),
}));
vi.mock('@/services/selfClockService', () => ({ selfClockService: { setDeskPinOnly: (...a: unknown[]) => setDeskPinOnly(...a) } }));
vi.mock('@/services/deskService', () => ({
  deskService: {
    people: (...a: unknown[]) => people(...a),
    startPin: (...a: unknown[]) => startPin(...a),
    removePin: (...a: unknown[]) => removePin(...a),
    openSessions: (...a: unknown[]) => openSessions(...a),
    adminClock: (...a: unknown[]) => adminClock(...a),
  },
}));

import { ClockInOut, ClockingInCard, DeskPinCard } from './DeskAttendance';

const clinic = { id: 'c1', name: 'Clinic', timezone: 'Asia/Kolkata' } as Clinic;
const base: DeskPerson = { kind: 'staff', id: 's1', name: 'Ramesh', roleKind: null, isFrontDesk: false, hasPin: false, pinSetAt: null, codeExpiresAt: null, shiftSchedule: null };
const leavePerson: LeavePerson = { key: 's:s1', label: 'Ramesh', staffId: 's1', userId: null, workingOn: () => [{ start: 540, end: 960 }], closedOn: () => false };

const pinCard = () => render(<DeskPinCard clinic={clinic} who={{ staffId: 's1' }} kind="staff" id="s1" name="Ramesh" />);
const clock = () => render(<ClockInOut clinic={clinic} who={{ staffId: 's1' }} kind="staff" id="s1" leavePerson={leavePerson} />);

beforeEach(() => {
  [people, startPin, removePin, openSessions, adminClock, setDeskPinOnly, single, fromTable].forEach((f) => f.mockReset());
});
afterEach(cleanup);

describe('DeskPinCard', () => {
  it('says Not set and offers Set up PIN', async () => {
    people.mockResolvedValue([base]);
    pinCard();
    expect(await screen.findByText('Not set')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set up PIN' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove PIN' })).not.toBeInTheDocument();
  });

  it('says Set with the date and offers a new PIN and Remove', async () => {
    people.mockResolvedValue([{ ...base, hasPin: true, pinSetAt: '2026-12-12T05:00:00Z' }]);
    pinCard();
    expect(await screen.findByText('Set · 12 Dec')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set a new PIN' })).toBeInTheDocument();
  });

  it('says Waiting while a code is valid', async () => {
    people.mockResolvedValue([{ ...base, codeExpiresAt: '2099-12-19T09:30:00Z' }]);
    pinCard();
    expect(await screen.findByText('Waiting for them to choose it (code valid until 19 Dec, 3:00 PM)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set a new PIN' })).toBeInTheDocument();
  });

  it('shows the code once, in a dialog, and drops it on close', async () => {
    people.mockResolvedValue([base]);
    startPin.mockResolvedValue('482913');
    pinCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up PIN' }));
    expect(await screen.findByText('Give Ramesh this code: 482913. They enter it at the desk to choose their PIN. It works once, for 24 hours.')).toBeInTheDocument();
    expect(startPin).toHaveBeenCalledWith('c1', { staffId: 's1' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/482913/)).not.toBeInTheDocument();
  });

  it('confirms before removing the PIN', async () => {
    people.mockResolvedValue([{ ...base, hasPin: true, pinSetAt: '2026-12-12T05:00:00Z' }]);
    removePin.mockResolvedValue(undefined);
    pinCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove PIN' }));
    expect(removePin).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove PIN' }).at(-1)!);
    await waitFor(() => expect(removePin).toHaveBeenCalledWith('c1', { staffId: 's1' }));
  });

  it('shows a service error in the page error note', async () => {
    people.mockResolvedValue([base]);
    startPin.mockRejectedValue(new Error('Signing in needs a connection.'));
    pinCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up PIN' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('ClockInOut', () => {
  const session: OpenSession = { sessionId: 'x', kind: 'staff', personId: 's1', name: 'Ramesh', atDesk: false, source: 'admin', startedAt: '2026-12-18T04:10:00Z', clockedByName: 'Prem Anand' };

  it('clocks in with shift times, then shows who clocked them in', async () => {
    openSessions.mockResolvedValueOnce([]).mockResolvedValueOnce([session]);
    adminClock.mockResolvedValue(undefined);
    clock();
    expect(await screen.findByText('Not in yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('In since 9:40 AM · clocked in by Prem Anand')).toBeInTheDocument();
    const [clinicId, who, action, shift] = adminClock.mock.calls[0];
    expect([clinicId, who, action]).toEqual(['c1', { staffId: 's1' }, 'in']);
    expect(shift.start).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clock out' })).toBeInTheDocument();
  });

  it('refreshes the status when clocking fails', async () => {
    openSessions.mockResolvedValueOnce([session]).mockResolvedValueOnce([]);
    adminClock.mockRejectedValue(new Error('Not clocked in.'));
    clock();
    fireEvent.click(await screen.findByRole('button', { name: 'Clock out' }));
    expect(await screen.findByText('Not in yet')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('disables Clock in until the person\'s shift is known', async () => {
    openSessions.mockResolvedValue([]);
    render(<ClockInOut clinic={clinic} who={{ staffId: 's1' }} kind="staff" id="s1" leavePerson={null} />);
    expect(await screen.findByRole('button', { name: 'Clock in' })).toBeDisabled();
  });

  it('describes a desk session', async () => {
    openSessions.mockResolvedValue([{ ...session, atDesk: true, clockedByName: null, startedAt: '2026-12-18T03:32:00Z' }]);
    clock();
    expect(await screen.findByText('In since 9:02 AM · PIN at the desk')).toBeInTheDocument();
  });
});

describe('ClockInOut for a person with a login', () => {
  const sess = (o: object): OpenSession => ({ sessionId: 'x', kind: 'staff', personId: 's1', name: 'Ramesh', atDesk: false, source: 'login', startedAt: '2026-12-18T03:32:00Z', clockedByName: null, ...o });
  const withLogin = () => render(<ClockInOut clinic={clinic} who={{ staffId: 's1' }} kind="staff" id="s1" leavePerson={leavePerson} hasLogin />);

  it.each([
    ['login', null, 'In since 9:02 AM · own login'],
    ['desk_pin', null, 'In since 9:02 AM · PIN at the desk'],
    ['admin', 'Prem Anand', 'In since 9:02 AM · clocked in by Prem Anand'],
  ])('says how a %s session started', async (source, by, text) => {
    openSessions.mockResolvedValue([sess({ source, clockedByName: by })]);
    withLogin();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe('ClockingInCard', () => {
  const card = () => render(<ClockingInCard clinic={clinic} who={{ staffId: 's1' }} kind="staff" id="s1" />);

  it('reads the current value from the person row', async () => {
    single.mockResolvedValue({ data: { desk_pin_only: true }, error: null });
    card();
    await waitFor(() => expect(screen.getByRole('button', { name: 'PIN at the desk only' })).toHaveAttribute('aria-pressed', 'true'));
    expect(fromTable).toHaveBeenCalledWith('clinic_staff');
    expect(screen.getByRole('button', { name: 'Their own login' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/They also need a desk PIN/)).toBeInTheDocument();
  });

  it('toggles and saves', async () => {
    single.mockResolvedValue({ data: { desk_pin_only: false }, error: null });
    setDeskPinOnly.mockResolvedValue(undefined);
    card();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Their own login' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'PIN at the desk only' }));
    await waitFor(() => expect(setDeskPinOnly).toHaveBeenCalledWith('c1', { staffId: 's1' }, true));
    expect(screen.getByRole('button', { name: 'PIN at the desk only' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('rolls back and shows the error when saving fails', async () => {
    single.mockResolvedValue({ data: { desk_pin_only: false }, error: null });
    setDeskPinOnly.mockRejectedValue(new Error('Changing this needs a connection.'));
    card();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Their own login' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'PIN at the desk only' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Their own login' })).toHaveAttribute('aria-pressed', 'true');
  });
});
