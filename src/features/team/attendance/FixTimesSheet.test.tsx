// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic } from '@/domain/types';
import type { AttendanceSession } from '@/services/attendanceService';

const fixSession = vi.fn();
const addSession = vi.fn();
const sessionEdits = vi.fn();
vi.mock('@/services/attendanceService', () => ({
  attendanceService: { fixSession: (...a: unknown[]) => fixSession(...a), addSession: (...a: unknown[]) => addSession(...a), sessionEdits: (...a: unknown[]) => sessionEdits(...a) },
}));

import { FixTimesSheet, editLine } from './FixTimesSheet';

const clinic = { id: 'c1', timezone: 'Asia/Kolkata' } as Clinic;
// 9:00 AM to 5:00 PM on 21 Dec in the clinic.
const session: AttendanceSession = {
  sessionId: 's1', kind: 'staff', personId: 'p1', name: 'Meena', source: 'desk_pin', atDesk: false,
  startedAt: '2026-12-21T03:30:00Z', endedAt: '2026-12-21T11:30:00Z', endKind: 'auto', needsCheck: true, offDay: false,
  scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null, edited: false, pendingRequest: null,
};
const NOW = new Date('2026-12-21T13:00:00Z');
const open = (target: Parameters<typeof FixTimesSheet>[0]['target']) =>
  render(<FixTimesSheet open clinic={clinic} target={target} now={NOW} onClose={() => {}} onSaved={() => {}} />);
const field = (label: RegExp | string) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  fixSession.mockReset();
  fixSession.mockResolvedValue(undefined);
  addSession.mockReset();
  addSession.mockResolvedValue('new');
  sessionEdits.mockReset();
  sessionEdits.mockResolvedValue([]);
});
afterEach(cleanup);

describe('FixTimesSheet', () => {
  it('shows the recorded times and fills the inputs in the clinic zone', () => {
    open({ mode: 'fix', session });
    expect(screen.getByText(/Recorded 21 Dec: 9:00 AM to 5:00 PM/)).toBeTruthy();
    expect(field('Start').value).toBe('09:00');
    expect(field('End').value).toBe('17:00');
  });

  it('asks for a reason once a time changes, and saves the changed end as an instant', async () => {
    open({ mode: 'fix', session });
    fireEvent.change(field('End'), { target: { value: '17:30' } });
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field('Why are you changing it?'), { target: { value: 'Stayed late' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(fixSession).toHaveBeenCalledWith('s1', '2026-12-21T03:30:00.000Z', '2026-12-21T12:00:00.000Z', 'Stayed late'));
  });

  it('moves a closed session\'s end past midnight with "Ends the next day" (an 18:00 auto-close that really ended at 12:30 AM)', async () => {
    open({ mode: 'fix', session: { ...session, startedAt: '2026-12-20T03:30:00Z', endedAt: '2026-12-20T12:30:00Z' } }); // 20 Dec, auto-closed at 6:00 PM
    const next = screen.getByLabelText(/Ends the next day/) as HTMLInputElement;
    expect(next.checked).toBe(false);
    fireEvent.change(field('End'), { target: { value: '00:30' } });
    fireEvent.click(next);
    expect(next.checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Why are you changing it?'), { target: { value: 'Stayed for a late patient' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fixSession).toHaveBeenCalledTimes(1));
    // 12:30 AM on 21 Dec in Kolkata is 19:00 UTC on 20 Dec.
    expect(fixSession).toHaveBeenCalledWith('s1', '2026-12-20T03:30:00.000Z', '2026-12-20T19:00:00.000Z', 'Stayed for a late patient');
  });

  it('the same times are a confirm and need no reason', async () => {
    open({ mode: 'fix', session });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm times' }));
    await waitFor(() => expect(fixSession).toHaveBeenCalledWith('s1', '2026-12-21T03:30:00.000Z', '2026-12-21T11:30:00.000Z', ''));
  });

  it('checks the end, the future and the 24 hour limit as you type', () => {
    open({ mode: 'fix', session });
    fireEvent.change(field('End'), { target: { value: '08:00' } });
    expect(screen.getByText('The end must be after the start.')).toBeTruthy();
    fireEvent.change(field('End'), { target: { value: '19:00' } });
    expect(screen.getByText('The end cannot be in the future.')).toBeTruthy();
    fireEvent.change(field('Start'), { target: { value: '23:00' } });
    expect(screen.getByText('The start cannot be in the future.')).toBeTruthy();
  });

  it('shows a refusal from the server as it came', async () => {
    fixSession.mockRejectedValue(new Error('That overlaps another session for this person.'));
    open({ mode: 'fix', session });
    fireEvent.change(field('Start'), { target: { value: '08:00' } });
    fireEvent.change(field('Why are you changing it?'), { target: { value: 'Came early' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That overlaps another session for this person.')).toBeTruthy();
  });

  it('lists the change log under the form', async () => {
    sessionEdits.mockResolvedValue([
      { kind: 'fix', editedAt: '2026-12-21T12:00:00Z', editedByName: 'Ann', oldStartedAt: null, oldEndedAt: null, newStartedAt: '2026-12-21T03:30:00Z', newEndedAt: '2026-12-21T04:00:00Z', reason: 'forgot' },
    ]);
    open({ mode: 'fix', session: { ...session, edited: true } });
    expect(await screen.findByText('Fixed by Ann: 9:00 AM to 9:30 AM, forgot')).toBeTruthy();
    expect(editLine({ kind: 'confirm', editedAt: '', editedByName: null, oldStartedAt: null, oldEndedAt: null, newStartedAt: null, newEndedAt: null, reason: null }, 'UTC')).toBe('Confirmed by someone');
  });

  it('adds a missing session on a date, with start, end and a reason', async () => {
    open({ mode: 'add', name: 'Meena', who: { staffId: 'p1' }, person: null });
    expect(screen.getByText('Add a missing session for Meena')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add session' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field('Date'), { target: { value: '2026-12-20' } });
    fireEvent.change(field('Start'), { target: { value: '09:00' } });
    fireEvent.change(field('End'), { target: { value: '13:00' } });
    fireEvent.change(field('Why are you changing it?'), { target: { value: 'Forgot to clock in' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add session' }));
    await waitFor(() =>
      expect(addSession).toHaveBeenCalledWith('c1', { staffId: 'p1' }, '2026-12-20T03:30:00.000Z', '2026-12-20T07:30:00.000Z', 'Forgot to clock in', { start: null, end: null })
    );
  });
});
