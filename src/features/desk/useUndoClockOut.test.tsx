// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', timezone: 'Asia/Kolkata' }) }));
let undoState: { endedAt: string } | null = null;
const refresh = vi.fn().mockResolvedValue(undefined);
const clearUndo = vi.fn();
vi.mock('@/app/SelfAttendance', () => ({ useSelfAttendance: () => ({ undo: undoState, refresh, clearUndo }) }));
const undoClockOut = vi.fn();
const deskUndoClockOut = vi.fn();
vi.mock('@/services/myAttendanceService', () => ({
  myAttendanceService: { undoClockOut: (...a: unknown[]) => undoClockOut(...a), deskUndoClockOut: (...a: unknown[]) => deskUndoClockOut(...a) },
}));
vi.mock('@/services/deskService', () => ({ DeskError: class DeskError extends Error {} }));

import { DeskUndoNote, SelfUndoNote } from './useUndoClockOut';
import { DeskError } from '@/services/deskService';

beforeEach(() => {
  undoState = null;
  undoClockOut.mockReset().mockResolvedValue('s1');
  deskUndoClockOut.mockReset().mockResolvedValue('s1');
  clearUndo.mockReset();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SelfUndoNote', () => {
  it('shows nothing without an offer', () => {
    render(<SelfUndoNote />);
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('shows the clinic-zone time, undoes, then clears the offer and refreshes', async () => {
    undoState = { endedAt: '2026-12-18T11:32:00.000Z' }; // 5:02 PM Kolkata
    render(<SelfUndoNote />);
    expect(screen.getByText('Clocked out at 5:02 PM.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(undoClockOut).toHaveBeenCalledWith('c1'));
    await waitFor(() => expect(clearUndo).toHaveBeenCalled());
    expect(refresh).toHaveBeenCalled();
  });

  it('shows the server refusal verbatim', async () => {
    undoState = { endedAt: '2026-12-18T11:32:00.000Z' };
    undoClockOut.mockRejectedValue(new DeskError('Too late to undo. Clock in again.'));
    render(<SelfUndoNote />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Too late to undo. Clock in again.')).toBeInTheDocument();
    expect(clearUndo).not.toHaveBeenCalled();
  });
});

describe('DeskUndoNote', () => {
  it('offers undo, calls the desk undo with the session, and goes after it', async () => {
    const onGone = vi.fn();
    const onUndone = vi.fn();
    render(<DeskUndoNote offer={{ sessionId: 'ses1', name: 'Priya' }} onGone={onGone} onUndone={onUndone} />);
    expect(screen.getByText('Priya clocked out.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(deskUndoClockOut).toHaveBeenCalledWith('ses1'));
    await waitFor(() => expect(onGone).toHaveBeenCalled());
    // The desk bar refreshes at once, so the person shows back at the desk.
    await waitFor(() => expect(onUndone).toHaveBeenCalled());
  });

  it('goes after two minutes', () => {
    vi.useFakeTimers();
    const onGone = vi.fn();
    render(<DeskUndoNote offer={{ sessionId: 'ses1', name: 'Priya' }} onGone={onGone} />);
    act(() => void vi.advanceTimersByTime(119_000));
    expect(onGone).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(2_000));
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it('shows the desk refusal', async () => {
    deskUndoClockOut.mockRejectedValue(new DeskError('Too late to undo. Clock in again.'));
    render(<DeskUndoNote offer={{ sessionId: 'ses1', name: 'Priya' }} onGone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Too late to undo. Clock in again.')).toBeInTheDocument();
  });
});
