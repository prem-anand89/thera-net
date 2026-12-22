// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const svc = { deskPeople: vi.fn(), requestFor: vi.fn(), people: vi.fn() };

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata', phone: null }) }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [] }));
vi.mock('@/services', () => ({ repos: { shiftTemplates: { list: vi.fn() }, clinicClosedDates: { listByClinic: vi.fn() } } }));
let leavePeople: unknown[] = [];
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: () => leavePeople }));
vi.mock('@/domain/clinicRegion', () => ({ clinicCountryCode: () => '+91', clinicToday: () => '2026-12-21' }));
vi.mock('@/services/leaveService', () => ({
  leaveService: { deskPeople: (...a: unknown[]) => svc.deskPeople(...a), requestFor: (...a: unknown[]) => svc.requestFor(...a) },
}));
vi.mock('@/services/deskService', () => {
  class DeskError extends Error {}
  return { DeskError, deskService: { people: (...a: unknown[]) => svc.people(...a) } };
});

import { DeskError } from '@/services/deskService';
import { DeskLeaveSheet } from './DeskLeaveSheet';

const tap = (digits: string) => digits.split('').forEach((d) => fireEvent.click(screen.getByRole('button', { name: d })));

beforeEach(() => {
  Object.values(svc).forEach((f) => f.mockReset());
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  svc.deskPeople.mockResolvedValue([
    { kind: 'staff', id: 's1', name: 'Ramesh Kumar' },
    { kind: 'therapist', id: 't1', name: 'Dr Asha' },
  ]);
  svc.people.mockResolvedValue([]);
  leavePeople = [];
});
afterEach(cleanup);

async function fill() {
  fireEvent.click(await screen.findByRole('button', { name: 'Ramesh Kumar' }));
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-22' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-23' } });
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Family' } });
}

describe('DeskLeaveSheet', () => {
  it('sends the request with the chosen person, dates and PIN, then confirms', async () => {
    svc.requestFor.mockResolvedValue('l1');
    render(<DeskLeaveSheet open onClose={() => {}} />);
    await fill();
    expect(screen.getByText("Enter Ramesh's PIN to send it")).toBeTruthy();
    tap('1234');
    await screen.findByText('Sent. An admin or manager will decide.');
    expect(svc.requestFor).toHaveBeenCalledTimes(1);
    expect(svc.requestFor).toHaveBeenCalledWith('c1', { staffId: 's1' }, '1234', expect.objectContaining({ type: 'casual', start: '2026-12-22', end: '2026-12-23', reason: 'Family' }));
  });

  it('shows a wrong PIN in the sheet, keeps the form and the person, and clears the digits', async () => {
    svc.requestFor.mockRejectedValue(new DeskError('Wrong PIN.'));
    render(<DeskLeaveSheet open onClose={() => {}} />);
    await fill();
    tap('0000');
    await screen.findByText('Wrong PIN.');
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-22');
    expect((screen.getByLabelText(/Reason/) as HTMLTextAreaElement).value).toBe('Family');
    expect(screen.getByText("Enter Ramesh's PIN to send it")).toBeTruthy();
    expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
  });

  it('submits once when the 4th digit and the confirm key both fire', async () => {
    let release: (v: string) => void = () => {};
    svc.requestFor.mockReturnValue(new Promise((r) => (release = r)));
    render(<DeskLeaveSheet open onClose={() => {}} />);
    await fill();
    tap('1234');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(svc.requestFor).toHaveBeenCalledTimes(1);
    release('l1');
    await screen.findByText('Sent. An admin or manager will decide.');
  });

  it('does not call when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(<DeskLeaveSheet open onClose={() => {}} />);
    expect(await screen.findByText('Asking for leave needs a connection.')).toBeTruthy();
    expect(svc.deskPeople).not.toHaveBeenCalled();
    expect(svc.requestFor).not.toHaveBeenCalled();
  });

  it('closes from the Done pill', async () => {
    svc.requestFor.mockResolvedValue('l1');
    const onClose = vi.fn();
    render(<DeskLeaveSheet open onClose={onClose} />);
    await fill();
    tap('1234');
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('keeps the keypad disabled and sends nothing while a staff member\'s shifts are loading', async () => {
    svc.people.mockReturnValue(new Promise(() => {}));
    render(<DeskLeaveSheet open onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ramesh Kumar' }));
    expect((screen.getByRole('button', { name: '1' }) as HTMLButtonElement).disabled).toBe(true);
    tap('1234');
    expect(svc.requestFor).not.toHaveBeenCalled();
  });

  it('shows a failed shift load, sends nothing, and recovers with Try again', async () => {
    svc.people.mockRejectedValueOnce(new Error('boom'));
    svc.requestFor.mockResolvedValue('l1');
    render(<DeskLeaveSheet open onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ramesh Kumar' }));
    await screen.findByText("Couldn't load their shifts. Try again.");
    expect((screen.getByRole('button', { name: '1' }) as HTMLButtonElement).disabled).toBe(true);
    tap('1234');
    expect(svc.requestFor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect((screen.getByRole('button', { name: '1' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText("Couldn't load their shifts. Try again.")).toBeNull();
    tap('1234');
    await screen.findByText('Sent. An admin or manager will decide.');
  });

  it('counts a therapist\'s days from their own hours without waiting for staff shifts', async () => {
    svc.people.mockReturnValue(new Promise(() => {}));
    svc.requestFor.mockResolvedValue('l1');
    leavePeople = [{ key: 't:t1', label: 'Dr Asha', therapistId: 't1', userId: null, workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false }];
    render(<DeskLeaveSheet open onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dr Asha' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-22' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-23' } });
    tap('1234');
    await screen.findByText('Sent. An admin or manager will decide.');
    expect(svc.requestFor).toHaveBeenCalledWith('c1', { therapistId: 't1' }, '1234', expect.objectContaining({ days: expect.arrayContaining([expect.objectContaining({ date: '2026-12-22' }), expect.objectContaining({ date: '2026-12-23' })]) }));
  });

  it('loads the people when the connection returns while the sheet is open', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(<DeskLeaveSheet open onClose={() => {}} />);
    await screen.findByText('Asking for leave needs a connection.');
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    window.dispatchEvent(new Event('online'));
    await screen.findByRole('button', { name: 'Ramesh Kumar' });
    expect(screen.queryByText('Asking for leave needs a connection.')).toBeNull();
  });
});
