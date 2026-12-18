// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

type Open = { sessionId: string; source: string; startedAt: string; scheduledEndAt: string | null; snoozedUntil: string | null; offDay: boolean };
const sa = {
  eligible: true,
  deskPinOnly: false,
  open: null as Open | null,
  dayOff: false,
  busy: false,
  error: null as string | null,
  clockIn: vi.fn(),
  clockOut: vi.fn(),
};
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', timezone: 'Asia/Kolkata', country: 'IN' }) }));
vi.mock('@/app/SelfAttendance', () => ({ useSelfAttendance: () => sa }));

import { ClockChip } from './ClockChip';

const session = (over: Partial<Open> = {}): Open => ({
  sessionId: 's1',
  source: 'login',
  startedAt: '2026-12-18T03:32:00.000Z', // 9:02 AM Kolkata
  scheduledEndAt: null,
  snoozedUntil: null,
  offDay: false,
  ...over,
});

beforeEach(() => {
  sa.eligible = true;
  sa.deskPinOnly = false;
  sa.open = null;
  sa.dayOff = false;
  sa.busy = false;
  sa.error = null;
  sa.clockIn.mockReset().mockResolvedValue(undefined);
  sa.clockOut.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('ClockChip states', () => {
  it('is hidden when the person is not eligible (shared desk, HR off, no login)', () => {
    sa.eligible = false;
    const { container } = render(<ClockChip />);
    expect(container.textContent).toBe('');
  });

  it('shows Clock in when not in', () => {
    render(<ClockChip />);
    expect(screen.getByRole('button', { name: /Clock in/ })).toBeTruthy();
  });

  it('shows the since-time when in, and a menu with Clock out', () => {
    sa.open = session();
    render(<ClockChip />);
    fireEvent.click(screen.getByRole('button', { name: /In 9:02/i }));
    expect(screen.getByText(/In since 9:02/)).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clock out' }));
    expect(sa.clockOut).toHaveBeenCalledTimes(1);
  });

  it('keeps the menu open and shows the reason when Clock out fails', () => {
    sa.open = session();
    sa.error = 'Clocking out needs a connection.';
    render(<ClockChip />);
    fireEvent.click(screen.getByRole('button', { name: /In 9:02/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clock out' }));
    expect(screen.getByRole('menuitem', { name: 'Clock out' })).toBeTruthy();
    expect(screen.getByText('Clocking out needs a connection.')).toBeTruthy();
  });

  it('is hidden for a PIN-only person who is not in, and shown (to clock out) when they are in', () => {
    sa.deskPinOnly = true;
    const { container, rerender } = render(<ClockChip />);
    expect(container.textContent).toBe('');
    sa.open = session();
    rerender(<ClockChip />);
    expect(screen.getByRole('button', { name: /In 9:02/i })).toBeTruthy();
  });

  it('uses a 44px target on phones and shortens to the dot and "In" below 400px', () => {
    sa.open = session();
    render(<ClockChip />);
    const chip = screen.getByRole('button', { name: /In 9:02/i });
    expect(chip.className).toContain('min-h-11');
    expect(chip.innerHTML).toContain('min-[400px]:hidden');
  });
});

describe('ClockChip clocking in', () => {
  it('a tap on a working day clocks in once, with no confirm', () => {
    render(<ClockChip />);
    fireEvent.click(screen.getByRole('button', { name: /Clock in/ }));
    expect(sa.clockIn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on a day off asks first, and Cancel does nothing', () => {
    sa.dayOff = true;
    render(<ClockChip />);
    fireEvent.click(screen.getByRole('button', { name: /Clock in/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Clock in on your day off?')).toBeTruthy();
    expect(screen.getByText('It is your day off. This will count toward comp off once an admin approves it.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sa.clockIn).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on a day off, confirming clocks in once', () => {
    sa.dayOff = true;
    render(<ClockChip />);
    fireEvent.click(screen.getByRole('button', { name: /Clock in/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clock in' }));
    expect(sa.clockIn).toHaveBeenCalledTimes(1);
  });
});
