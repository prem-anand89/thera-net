// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from './useLeavePeople';

const mine = vi.fn();
const ledger = vi.fn();
const request = vi.fn();
const log = vi.fn();
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
vi.mock('@/services/compOffService', () => ({ compOffService: { mine: (...a: unknown[]) => mine(...a), ledger: (...a: unknown[]) => ledger(...a) } }));
vi.mock('@/services/leaveService', () => ({ leaveService: { request: (...a: unknown[]) => request(...a), log: (...a: unknown[]) => log(...a), edit: vi.fn(), balances: vi.fn().mockResolvedValue([]) } }));

import { LeaveForm } from './LeaveForm';
import { LeaveSheet } from './LeaveSheet';

const clinic = { id: 'c1', name: 'Clinic', country: 'IN', timezone: 'Asia/Kolkata' } as unknown as Clinic;
const person = (key: string, label: string, id: string): LeavePerson => ({ key, label, therapistId: id, kind: 'therapist', color: '#468adb', userId: null, workingOn: () => [{ start: 540, end: 960 }], closedOn: () => false });
const people = [person('t:t1', 'Asha', 't1'), person('t:t2', 'Ravi', 't2')];
const summary = (available: number) => ({ available, expiringNext: null, credits: [], uses: [] });
const typeOptions = () => within(screen.getByLabelText('Type')).getAllByRole('option').map((o) => o.textContent);

beforeEach(() => {
  mine.mockReset();
  ledger.mockReset();
  request.mockReset();
  log.mockReset();
  mine.mockResolvedValue(summary(0));
  ledger.mockResolvedValue(summary(0));
});
afterEach(cleanup);

describe('LeaveForm comp-off', () => {
  const form = (compOff?: { available: number | null }, type: 'casual' | 'comp_off' = 'casual') =>
    render(
      <LeaveForm india type={type} onType={() => {}} start="2026-12-21" end="2026-12-21" onStart={() => {}} onEnd={() => {}} part="full" onPart={() => {}} reason="" onReason={() => {}} days={[]} compOff={compOff} />
    );

  it('keeps Comp-off on offer when the balance is not given or could not be read', () => {
    form(undefined);
    expect(typeOptions()).toContain('Comp-off');
    cleanup();
    form({ available: null });
    expect(typeOptions()).toContain('Comp-off');
  });

  it('hides Comp-off at a balance of 0, unless it is already the chosen type', () => {
    form({ available: 0 });
    expect(typeOptions()).not.toContain('Comp-off');
    cleanup();
    form({ available: 0 }, 'comp_off');
    expect(typeOptions()).toContain('Comp-off');
  });

  it('offers Comp-off with a balance and shows what is available once it is picked', () => {
    form({ available: 1.5 });
    expect(typeOptions()).toContain('Comp-off');
    expect(screen.queryByText(/Available:/)).toBeNull();
    cleanup();
    form({ available: 1.5 }, 'comp_off');
    expect(screen.getByText('Available: 1.5 days')).toBeInTheDocument();
  });
});

describe('LeaveSheet comp-off', () => {
  const sheet = (mode: 'self' | 'log') => render(<LeaveSheet open clinic={clinic} people={people} mode={mode} onClose={() => {}} onSaved={() => {}} />);

  it('asking for yourself reads your own balance and hides Comp-off at 0', async () => {
    sheet('self');
    await waitFor(() => expect(mine).toHaveBeenCalledWith('c1'));
    expect(typeOptions()).not.toContain('Comp-off');
  });

  it('shows the server refusal verbatim when Comp-off is asked for without enough', async () => {
    mine.mockResolvedValue(summary(1));
    request.mockRejectedValue(new Error('Not enough comp-off. You have 1 day(s) available.'));
    sheet('self');
    await waitFor(() => expect(typeOptions()).toContain('Comp-off'));
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'comp_off' } });
    expect(await screen.findByText('Available: 1 day', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Not enough comp-off. You have 1 day(s) available.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(request.mock.calls[0][1]).toMatchObject({ type: 'comp_off' });
  });

  it('recording for someone reads that person\'s ledger, and again when the person changes', async () => {
    ledger.mockImplementation(async (_c: string, who: { therapistId?: string }) => summary(who.therapistId === 't2' ? 2 : 0));
    sheet('log');
    await waitFor(() => expect(ledger).toHaveBeenCalledWith('c1', { therapistId: 't1' }));
    expect(typeOptions()).not.toContain('Comp-off');
    fireEvent.change(screen.getByLabelText('Who'), { target: { value: 't:t2' } });
    await waitFor(() => expect(ledger).toHaveBeenCalledWith('c1', { therapistId: 't2' }));
    await waitFor(() => expect(typeOptions()).toContain('Comp-off'));
  });

  it('when the balance cannot be read Comp-off stays on offer', async () => {
    mine.mockRejectedValue(new Error('boom'));
    sheet('self');
    await waitFor(() => expect(mine).toHaveBeenCalled());
    expect(typeOptions()).toContain('Comp-off');
  });
});
