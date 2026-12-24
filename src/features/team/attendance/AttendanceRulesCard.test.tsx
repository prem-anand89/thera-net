// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const clinicRef = { current: { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true } as { id: string; name: string; hrEnabled?: boolean } };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
const getClinic = vi.fn();
const putClinic = vi.fn();
vi.mock('@/services', () => ({ repos: { clinics: { get: (...a: unknown[]) => getClinic(...a), put: (...a: unknown[]) => putClinic(...a) } } }));
type Place = { pathname: string; search: Record<string, unknown> };
type BlockFn = (args: { current: Place; next: Place }) => boolean;
const blocker = vi.hoisted(() => ({ fn: null as unknown }));
vi.mock('@tanstack/react-router', () => ({
  useBlocker: (opts: { shouldBlockFn: unknown }) => {
    blocker.fn = opts.shouldBlockFn;
  },
}));
const blocks = (current: Place, next: Place) => (blocker.fn as BlockFn)({ current, next });

import { AttendanceRulesCard } from './AttendanceRulesCard';

beforeEach(() => {
  getClinic.mockReset();
  putClinic.mockReset();
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe('Leave and attendance rules', () => {
  const lateAfter = () => screen.getByLabelText(/Late after/);
  const save = () => screen.getByRole('button', { name: 'Save' });

  it('changing Late after to 5 saves attendanceLateGraceMin: 5', async () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    getClinic.mockResolvedValue({ ...clinicRef.current });
    render(<AttendanceRulesCard />);
    fireEvent.change(lateAfter(), { target: { value: '5' } });
    fireEvent.click(save());
    await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
    expect(putClinic.mock.calls[0][0]).toMatchObject({
      attendanceLateGraceMin: 5,
      attendanceBufferMin: 30,
      attendanceLastChanceMin: 120,
    });
  });

  it('75 shows the range message and does not save', async () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    getClinic.mockResolvedValue({ ...clinicRef.current });
    render(<AttendanceRulesCard />);
    fireEvent.change(lateAfter(), { target: { value: '75' } });
    fireEvent.click(save());
    expect(await screen.findByText('Between 0 and 60 minutes')).toBeInTheDocument();
    expect(putClinic).not.toHaveBeenCalled();
  });

  it('refuses to save when the clock-out question would come at or after the automatic close', async () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    getClinic.mockResolvedValue({ ...clinicRef.current });
    render(<AttendanceRulesCard />);
    fireEvent.change(screen.getByLabelText(/Ask about clocking out/), { target: { value: '120' } });
    fireEvent.click(save());
    expect(await screen.findByText(/Must be later than "Ask about clocking out"/)).toBeInTheDocument();
    expect(putClinic).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Ask about clocking out/), { target: { value: '119' } });
    fireEvent.click(save());
    await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
  });

  describe('Comp-off expiry', () => {
    const expiry = () => screen.getByLabelText(/Comp-off expires after/);

    it('starts at 90, and a new value saves compOffExpiryDays with the minute fields alongside', async () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      expect(expiry()).toHaveValue('90');
      fireEvent.change(expiry(), { target: { value: '120' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
      expect(putClinic.mock.calls[0][0]).toMatchObject({ compOffExpiryDays: 120, attendanceLateGraceMin: 10, attendanceBufferMin: 30, attendanceLastChanceMin: 120 });
    });

    it('shows the clinic\'s saved value, and blank means the default', async () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true, compOffExpiryDays: 45 } as typeof clinicRef.current;
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      expect(expiry()).toHaveValue('45');
      fireEvent.change(expiry(), { target: { value: '' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
      expect(putClinic.mock.calls[0][0]).toMatchObject({ compOffExpiryDays: 90 });
    });

    it.each(['0', '366', 'abc', '1.5'])('%s shows the range message and does not save', async (v) => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      fireEvent.change(expiry(), { target: { value: v } });
      fireEvent.click(save());
      expect(await screen.findByText('Between 1 and 365 days')).toBeInTheDocument();
      expect(putClinic).not.toHaveBeenCalled();
    });

    it('1 and 365 are accepted', async () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      fireEvent.change(expiry(), { target: { value: '365' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
      expect(putClinic.mock.calls[0][0]).toMatchObject({ compOffExpiryDays: 365 });
      fireEvent.change(expiry(), { target: { value: '1' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(2));
      expect(putClinic.mock.calls[1][0]).toMatchObject({ compOffExpiryDays: 1 });
    });
  });

  describe('Minimum therapists in', () => {
    const minBox = () => screen.getByLabelText(/Minimum therapists in \(per day\)/);

    it('saves the minimum therapists in, and a blank box saves null', async () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      expect(minBox()).toHaveValue('');
      fireEvent.change(minBox(), { target: { value: '3' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
      expect(putClinic.mock.calls[0][0]).toMatchObject({ minTherapistsIn: 3 });
      fireEvent.change(minBox(), { target: { value: '' } });
      fireEvent.click(save());
      await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(2));
      expect(putClinic.mock.calls[1][0]).toMatchObject({ minTherapistsIn: null });
    });

    it('shows the clinic\'s saved value', () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true, minTherapistsIn: 4 } as typeof clinicRef.current;
      render(<AttendanceRulesCard />);
      expect(minBox()).toHaveValue('4');
    });

    it.each(['0', '51', 'abc', '2.5'])('%s shows "Between 1 and 50, or blank" and does not save', async (v) => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      getClinic.mockResolvedValue({ ...clinicRef.current });
      render(<AttendanceRulesCard />);
      fireEvent.change(minBox(), { target: { value: v } });
      fireEvent.click(save());
      expect(await screen.findByText('Between 1 and 50, or blank')).toBeInTheDocument();
      expect(putClinic).not.toHaveBeenCalled();
    });
  });

  describe('Leaving with changes not saved', () => {
    const team = (tab?: string) => ({ pathname: '/team', search: { tab } });

    it('asks when there are changes, and not otherwise', () => {
      clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      render(<AttendanceRulesCard />);
      expect(blocks(team('attendance'), team('leave'))).toBe(false);
      expect(ask).not.toHaveBeenCalled();
      fireEvent.change(lateAfter(), { target: { value: '5' } });
      expect(blocks(team('attendance'), team('leave'))).toBe(true);
      expect(blocks(team(), { pathname: '/ledger', search: {} })).toBe(true);
      expect(ask).toHaveBeenCalledTimes(2);
      // The same tab with something else changed in the link (a filter, the Approvals list) keeps the card.
      expect(blocks(team(), team('attendance'))).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(lateAfter()).toHaveValue('10');
      expect(blocks(team('attendance'), team('leave'))).toBe(false);
      ask.mockRestore();
    });
  });

  it('starts closed for a visit to the page, and opens for a link to it', () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    const { rerender } = render(<AttendanceRulesCard startClosed />);
    expect(screen.queryByLabelText(/Late after/)).toBeNull();
    const onRevealed = vi.fn();
    rerender(<AttendanceRulesCard startClosed reveal onRevealed={onRevealed} />);
    expect(lateAfter()).toBeInTheDocument();
    expect(onRevealed).toHaveBeenCalled();
  });
});
