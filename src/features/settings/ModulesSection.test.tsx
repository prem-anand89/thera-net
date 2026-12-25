// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { tierIncludes, type PlanFeature } from '@/domain/plans';
import type { Clinic, PlanTier } from '@/domain/types';

const base = { id: 'c1', name: 'Clinic', earlyAccess: true } as Clinic;
let clinic = base;
let tier: PlanTier = 'clinic_plus';
let planPending = false;
const put = vi.fn(async (_row: Clinic): Promise<void> => undefined);
const listOpen = vi.fn(async (_id: string) => [] as unknown[]);
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ planPending, tier, enforcementEnabled: true, can: (f: PlanFeature) => tierIncludes(tier, f) }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => [], send: vi.fn() } }));
vi.mock('@/services', () => ({
  // The latest saved row has a phone the screen does not know about: it must survive the save.
  repos: { clinics: { get: async () => ({ ...clinic, phone: 'latest' }), put: (row: Clinic) => put(row) }, admissions: { listOpen: (id: string) => listOpen(id) } },
}));

import { ModulesSection } from './ModulesSection';

const onOpen = vi.fn();
const show = () => render(<ModulesSection onOpen={onOpen} />);
const row = (name: string) => within(screen.getByRole('listitem', { name }));

beforeEach(() => {
  clinic = base;
  tier = 'clinic_plus';
  planPending = false;
  put.mockClear();
  put.mockImplementation(async (row) => {
    clinic = row;
  });
  listOpen.mockReset();
  listOpen.mockResolvedValue([]);
  onOpen.mockClear();
});
afterEach(cleanup);

describe('Modules: what each row shows', () => {
  it('shows two groups, a switch for Sports, Inpatient and HR, and the state of the rest', () => {
    show();
    expect(screen.getByText('Clinical')).toBeInTheDocument();
    expect(screen.getByText('Running the clinic')).toBeInTheDocument();
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Sports', 'Inpatient', 'HR & Expenses']);
    expect(row('Exercises').getByText('On')).toBeInTheDocument();
    expect(row('Online booking').getByText('Off')).toBeInTheDocument();
    fireEvent.click(row('Online booking').getByRole('button', { name: /Set up/ }));
    expect(onOpen).toHaveBeenCalledWith({ tab: 'booking', card: 'settings-card-booking-online' });
  });

  it('a module still being tested says Coming soon, with no switch', () => {
    clinic = { ...base, earlyAccess: false };
    show();
    expect(screen.getAllByText('Coming soon')).toHaveLength(3);
    expect(row('Sports').queryByRole('switch')).toBeNull();
  });

  it('a module on a bigger plan names it, and the name opens what you would get', () => {
    tier = 'lite';
    show();
    expect(row('HR & Expenses').queryByRole('switch')).toBeNull();
    fireEvent.click(row('HR & Expenses').getByRole('button', { name: /Practice Pro/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('₹2,099 a month');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(row('Online booking').getByRole('button', { name: /Solo and above/ })).toBeInTheDocument();
  });

  it('Settings shows only while the module is on', () => {
    clinic = { ...base, hrEnabled: true };
    show();
    expect(row('Inpatient').queryByRole('button', { name: /Settings/ })).toBeNull();
    fireEvent.click(row('HR & Expenses').getByRole('button', { name: /Settings/ }));
    expect(onOpen).toHaveBeenCalledWith({ tab: 'team', card: 'team-card-attendance-rules' });
  });

  it('waits for the plan instead of flashing locks', () => {
    planPending = true;
    show();
    expect(screen.getByRole('status', { name: 'Loading plan' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('Modules: turning on and off', () => {
  it('turns on straight away, on the latest saved clinic', async () => {
    show();
    fireEvent.click(row('Sports').getByRole('switch'));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ sportsEnabled: true, phone: 'latest' })));
    expect(await row('Sports').findByText('✓ Saved')).toBeInTheDocument();
  });

  it('turning HR off asks first; Cancel keeps it on', async () => {
    clinic = { ...base, hrEnabled: true };
    show();
    fireEvent.click(row('HR & Expenses').getByRole('switch'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Leave, attendance and expenses will be hidden for your whole team. Records are kept.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(row('HR & Expenses').getByRole('switch'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ hrEnabled: false })));
    expect(await screen.findByText('Leave, attendance and expenses are hidden. Saved records are kept.')).toBeInTheDocument();
  });

  it('turning Inpatient off says how many patients are admitted now', async () => {
    clinic = { ...base, careLocations: ['clinic', 'ward'] };
    listOpen.mockResolvedValue([{}, {}]);
    show();
    fireEvent.click(row('Inpatient').getByRole('switch'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('2 patients are admitted now. You can still discharge them from their own page.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ careLocations: ['clinic'] })));
  });

  it('Inpatient cannot be turned off while it is the only place', () => {
    clinic = { ...base, careLocations: ['ward'] };
    show();
    expect(row('Inpatient').getByRole('switch')).toBeDisabled();
    expect(row('Inpatient').getByText('Turn on Clinic or Home visit first.')).toBeInTheDocument();
  });

  it('one left on after a move to a smaller plan can be turned off, and its settings are not offered', async () => {
    tier = 'clinic';
    clinic = { ...base, hrEnabled: true };
    show();
    expect(row('HR & Expenses').queryByRole('button', { name: /Settings/ })).toBeNull();
    expect(row('HR & Expenses').getByRole('button', { name: /Practice Pro/ })).toBeInTheDocument();
    fireEvent.click(row('HR & Expenses').getByRole('switch'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ hrEnabled: false })));
  });

  it('a save that fails says so on its row and keeps the switch as it was', async () => {
    put.mockRejectedValue(new Error('Could not save this.'));
    show();
    fireEvent.click(row('Sports').getByRole('switch'));
    expect(await row('Sports').findByRole('alert')).toBeInTheDocument();
    expect(row('Sports').getByRole('switch')).not.toBeChecked();
  });
});
