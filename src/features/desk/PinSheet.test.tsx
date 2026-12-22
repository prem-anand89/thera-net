// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DeskPerson, OpenSession } from '@/services/deskService';

const presence = { session: null, openSessions: [] as OpenSession[], refresh: vi.fn().mockResolvedValue(undefined), loading: false };
const svc = {
  people: vi.fn(),
  signIn: vi.fn(),
  clockOut: vi.fn(),
  setPin: vi.fn(),
};

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('@/app/DeskPresence', () => ({ useDeskPresence: () => presence }));
let liveData: unknown = [];
let therapistList: unknown = [];
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => liveData }));
vi.mock('@/services', () => ({ repos: { shiftTemplates: { list: vi.fn() }, clinicClosedDates: { listByClinic: vi.fn() } } }));
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: () => therapistList }));
vi.mock('@/services/deskService', () => {
  class DeskError extends Error {}
  return { DeskError, deskService: { people: (...a: unknown[]) => svc.people(...a), signIn: (...a: unknown[]) => svc.signIn(...a), clockOut: (...a: unknown[]) => svc.clockOut(...a), setPin: (...a: unknown[]) => svc.setPin(...a) } };
});

import { DeskError } from '@/services/deskService';
import { PinSheet } from './PinSheet';

const person = (over: Partial<DeskPerson>): DeskPerson => ({ kind: 'staff', id: 's1', name: 'Anita Rao', roleKind: null, isFrontDesk: true, hasPin: true, pinSetAt: null, codeExpiresAt: null, shiftSchedule: null, ...over });
const tap = (digits: string) => digits.split('').forEach((d) => fireEvent.click(screen.getByRole('button', { name: d })));

beforeEach(() => {
  Object.values(svc).forEach((f) => f.mockReset());
  presence.openSessions = [];
  presence.refresh.mockClear();
  liveData = [];
  therapistList = [];
  svc.people.mockResolvedValue([person({ id: 's2', name: 'Zed', isFrontDesk: false }), person({}), person({ id: 't1', kind: 'therapist', name: 'Dr Arjun', isFrontDesk: false })]);
});
afterEach(cleanup);

describe('PinSheet', () => {
  it('lists front desk people first and only them for a switch', async () => {
    const { rerender } = render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    await screen.findByText('Anita Rao');
    const names = screen.getAllByRole('button').map((b) => b.textContent).filter((t) => ['Anita Rao', 'Zed', 'Dr Arjun'].includes(t ?? ''));
    expect(names).toEqual(['Anita Rao', 'Dr Arjun', 'Zed']);
    rerender(<PinSheet open frontDeskOnly onClose={() => {}} />);
    expect(screen.queryByText('Zed')).toBeNull();
  });

  it('signs in when four digits are typed and closes', async () => {
    svc.signIn.mockResolvedValue('ses1');
    const onClose = vi.fn();
    render(<PinSheet open frontDeskOnly={false} onClose={onClose} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    expect(screen.getByText('Anita, enter your PIN')).toBeTruthy();
    tap('1234');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(svc.signIn).toHaveBeenCalledWith('c1', { staffId: 's1' }, '1234', expect.any(Object));
    expect(presence.refresh).toHaveBeenCalled();
  });

  describe('never guesses a day off', () => {
    const open = async (name: string) => {
      render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
      fireEvent.click(await screen.findByText(name));
    };
    const therapistRow = { key: 't:t1', label: 'Dr Arjun', therapistId: 't1', userId: null, workingOn: () => [{ start: 540, end: 960 }], closedOn: () => false };

    it('staff whose schedule data has not loaded: no server call, says so', async () => {
      liveData = undefined;
      svc.signIn.mockResolvedValue('ses1');
      await open('Anita Rao');
      tap('1234');
      expect(await screen.findByText('Still loading their schedule. Try again in a moment.')).toBeTruthy();
      expect(svc.signIn).not.toHaveBeenCalled();
    });

    it('therapist who is not in the loaded people: no server call, says so', async () => {
      therapistList = [];
      await open('Dr Arjun');
      tap('1234');
      expect(await screen.findByText('Still loading their schedule. Try again in a moment.')).toBeTruthy();
      expect(svc.signIn).not.toHaveBeenCalled();
    });

    it('therapist found on a day off: signs in with null/null', async () => {
      therapistList = [{ ...therapistRow, workingOn: () => [] }];
      svc.signIn.mockResolvedValue('ses1');
      await open('Dr Arjun');
      tap('1234');
      await waitFor(() => expect(svc.signIn).toHaveBeenCalled());
      expect(svc.signIn).toHaveBeenCalledWith('c1', { therapistId: 't1' }, '1234', { start: null, end: null });
    });

    it('staff found on a working day: signs in with the real shift', async () => {
      svc.signIn.mockResolvedValue('ses1');
      await open('Anita Rao');
      tap('1234');
      await waitFor(() => expect(svc.signIn).toHaveBeenCalled());
      expect(svc.signIn.mock.calls[0][3].start).toBeTruthy();
    });

    it('therapist found on a working day: signs in with the real shift', async () => {
      therapistList = [therapistRow];
      svc.signIn.mockResolvedValue('ses1');
      await open('Dr Arjun');
      tap('1234');
      await waitFor(() => expect(svc.signIn).toHaveBeenCalled());
      const shift = svc.signIn.mock.calls[0][3];
      expect(shift.start).toBeTruthy();
      expect(shift.end).toBeTruthy();
    });
  });

  it('clocks out someone who is clocked in', async () => {
    presence.openSessions = [{ sessionId: 'o1', kind: 'staff', personId: 's1', name: 'Anita Rao', atDesk: true, source: 'desk', startedAt: '2026-12-18T03:32:00.000Z', clockedByName: null }];
    svc.clockOut.mockResolvedValue(undefined);
    render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    expect(screen.getByText('Clocked in since 9:02 AM')).toBeTruthy();
    tap('4321');
    await waitFor(() => expect(svc.clockOut).toHaveBeenCalledWith('o1', 'now', '4321'));
  });

  it('on the switch sheet, someone clocked in elsewhere takes the desk instead of being clocked out', async () => {
    presence.openSessions = [{ sessionId: 'o2', kind: 'staff', personId: 's1', name: 'Anita Rao', atDesk: false, source: 'admin', startedAt: '2026-12-18T03:32:00.000Z', clockedByName: 'Admin' }];
    svc.signIn.mockResolvedValue('ses2');
    render(<PinSheet open frontDeskOnly onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    tap('4321');
    await waitFor(() => expect(svc.signIn).toHaveBeenCalledWith('c1', { staffId: 's1' }, '4321', expect.any(Object)));
    expect(svc.clockOut).not.toHaveBeenCalled();
  });

  it('shows a server error verbatim, clears the dots and stays open', async () => {
    svc.signIn.mockRejectedValue(new DeskError('Wrong PIN.'));
    const onClose = vi.fn();
    render(<PinSheet open frontDeskOnly={false} onClose={onClose} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    tap('0000');
    expect(await screen.findByText('Wrong PIN.')).toBeTruthy();
    expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('sets up a first PIN with the code, then signs in with it', async () => {
    svc.people.mockResolvedValue([person({ hasPin: false })]);
    svc.setPin.mockResolvedValue(undefined);
    svc.signIn.mockResolvedValue('ses1');
    const onClose = vi.fn();
    render(<PinSheet open frontDeskOnly={false} onClose={onClose} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    expect(screen.getByText('Anita, set up your PIN')).toBeTruthy();
    tap('123456');
    tap('2468');
    tap('2468');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(svc.setPin).toHaveBeenCalledWith('c1', { staffId: 's1' }, '123456', '2468');
    expect(svc.signIn).toHaveBeenCalledWith('c1', { staffId: 's1' }, '2468', expect.any(Object));
  });

  it('submits once when the PIN is submitted twice in a row', async () => {
    let release: (v: string) => void = () => {};
    svc.signIn.mockReturnValue(new Promise<string>((r) => (release = r)));
    render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    tap('1234');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(svc.signIn).toHaveBeenCalledTimes(1);
    release('ses1');
  });

  it('clears the digits after a success and when Cancel is pressed', async () => {
    svc.signIn.mockResolvedValue('ses1');
    const { rerender } = render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    tap('12');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    rerender(<PinSheet open={false} frontDeskOnly={false} onClose={() => {}} />);
    rerender(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  });

  it('after setup succeeds but sign-in fails, goes to the PIN step with the error', async () => {
    svc.people.mockResolvedValueOnce([person({ hasPin: false })]).mockResolvedValue([person({ hasPin: true })]);
    svc.setPin.mockResolvedValue(undefined);
    svc.signIn.mockRejectedValue(new DeskError('Could not clock in.'));
    render(<PinSheet open frontDeskOnly={false} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Anita Rao'));
    tap('123456');
    tap('2468');
    tap('2468');
    expect(await screen.findByText('Could not clock in.')).toBeTruthy();
    expect(screen.getByText('Anita, enter your PIN')).toBeTruthy();
  });
});
