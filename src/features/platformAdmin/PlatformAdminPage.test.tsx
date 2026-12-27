// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const rpc = vi.fn();
const mfa = { listFactors: vi.fn(), challengeAndVerify: vi.fn(), enroll: vi.fn(), unenroll: vi.fn() };
let search: Record<string, unknown> = {};
const navigate = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: (...a: unknown[]) => rpc(...a), auth: { mfa } }) }));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => search,
  useNavigate: () => navigate,
  Link: (p: { to: string; children: React.ReactNode }) => <a href={p.to}>{p.children}</a>,
}));

import type { AdminClinic } from '@/services/platformAdminService';
import { PlatformAdminPage } from './PlatformAdminPage';

const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const clinic = (change: Partial<AdminClinic>): AdminClinic => ({
  id: 'c1', name: 'Apex Physio', phone: '9876543210', countryCode: '+91', joinedAt: at(30), tier: 'clinic', status: 'active', mark: 'normal',
  visitsThisMonth: 4, visitCap: null, therapists: 3, maxTherapists: 5, frontDesk: 0, maxFrontDesk: null, otherLogins: 1, maxOtherLogins: 8,
  services: 6, patients: 8, visits: 20, lastVisitSavedAt: at(1), lastActiveAt: at(0), paidUntil: null, daysLeft: null, waitingInvites: 0,
  contactName: 'Asha', contactEmail: 'asha@example.com', requests: [], planned: null, ...change,
});
let clinics: AdminClinic[];
let fail: { code: string; hint?: string; message: string } | null;
const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1]);

beforeEach(() => {
  search = {};
  fail = null;
  clinics = [clinic({}), clinic({ id: 'c2', name: 'Zen Rehab', visits: 0, patients: 0, phone: null }), clinic({ id: 'c3', name: 'Try-out', mark: 'test' })];
  navigate.mockReset();
  for (const f of Object.values(mfa)) f.mockReset();
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1' }], all: [] } });
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fail) return { data: null, error: fail };
    if (fn === 'admin_clinics') return { data: clinics, error: null };
    if (fn === 'admin_people_without_clinic') return { data: [{ id: 'p1', email: 'new@example.com', name: null, signedUpAt: at(4), lastSignInAt: at(4), invited: false, confirmed: true, chosePlan: 'solo' }], error: null };
    if (fn === 'admin_clinic') return { data: { used: { visits: 12, invoices: 5 }, admins: [{ userId: 'u1', name: 'Asha', email: 'asha@example.com', contact: true }], history: [] }, error: null };
    if (fn === 'admin_clinic_people') {
      const person = (change: object) => ({ id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'admin', sharedDesk: false, treats: true, lastActiveAt: at(0), neverSignedIn: false, ...change });
      return {
        data: [person({}), person({ id: 'u2', name: null, email: 'old@example.com', role: 'front_desk', treats: false, lastActiveAt: at(90.5) }), person({ id: 'u3', name: 'Ravi', email: 'ravi@example.com', role: 'therapist', lastActiveAt: null, neverSignedIn: true }), person({ id: 't4', name: 'Meena', email: null, role: null, lastActiveAt: null })],
        error: null,
      };
    }
    return { data: null, error: null };
  });
});
afterEach(cleanup);

describe('getting in', () => {
  it('asks for a code when the server wants one, then shows the clinics', async () => {
    fail = { code: '42501', hint: 'second_step', message: 'Enter your code' };
    mfa.challengeAndVerify.mockImplementation(async () => {
      fail = null;
      return { error: null };
    });
    render(<PlatformAdminPage />);
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '12 34x56' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Apex Physio')).toBeInTheDocument();
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
  });

  it('a wrong code says so and can be tried again', async () => {
    fail = { code: '42501', hint: 'second_step', message: 'Enter your code' };
    mfa.challengeAndVerify.mockResolvedValue({ error: new Error('Invalid TOTP code entered') });
    render(<PlatformAdminPage />);
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code didn’t work');
    expect(screen.getByLabelText('6-digit code')).toHaveValue('');
  });

  it('shows nothing to anyone else, and offers them no code', async () => {
    fail = { code: '42501', message: 'Not allowed' };
    render(<PlatformAdminPage />);
    expect(await screen.findByText('This page isn’t available for your login.')).toBeInTheDocument();
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
  });

  it('sets up an authenticator, clearing one left half-done, without asking the server for any clinic', async () => {
    search = { setup: 1 };
    mfa.listFactors.mockResolvedValue({ data: { totp: [], all: [{ id: 'old', status: 'unverified' }, { id: 'keep', status: 'verified' }] } });
    mfa.enroll.mockResolvedValue({ data: { id: 'f2', totp: { qr_code: 'data:image/svg+xml,x', secret: 'ABC' } }, error: null });
    mfa.challengeAndVerify.mockResolvedValue({ error: null });
    render(<PlatformAdminPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Your authenticator app is set up on this login.')).toBeInTheDocument();
    expect(mfa.unenroll.mock.calls).toEqual([[{ factorId: 'old' }]]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('clinics', () => {
  it('leaves test clinics out until asked for, and finds the stuck ones', async () => {
    render(<PlatformAdminPage />);
    expect(await screen.findByText('Apex Physio')).toBeInTheDocument();
    expect(screen.queryByText('Try-out')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stuck 1' }));
    expect(screen.queryByText('Apex Physio')).toBeNull();
    expect(screen.getByText(/No patients yet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'test' } });
    expect(screen.getByText('Try-out')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByText('Apex Physio')).toBeInTheDocument();
    expect(screen.queryByText('Try-out')).toBeNull();
  });

  it('tells who pays from who was given a plan, together with the other filters', async () => {
    clinics.push(clinic({ id: 'c4', name: 'Paid Physio', daysLeft: 200 }), clinic({ id: 'c5', name: 'Small Start', tier: 'lite' }));
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Paying 1' }));
    expect(screen.getByText('Paid Physio')).toBeInTheDocument();
    expect(screen.queryByText('Apex Physio')).toBeNull();
    fireEvent.change(screen.getByLabelText('Paying or not'), { target: { value: 'notPaying' } });
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'stuck' } });
    expect(screen.getByText('Zen Rehab')).toBeInTheDocument();
    expect(screen.queryByText('Apex Physio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stuck 1' })); // the tile shows every stuck clinic, paying or not
    expect(screen.getByLabelText('Paying or not')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Stuck 1' })); // and pressed again, everyone
    expect(screen.getByText('Small Start')).toBeInTheDocument();
  });

  it('lists people who never made a clinic, with a way to write to them', async () => {
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'No clinic yet (1)' }));
    expect(screen.getByText(/chose Solo/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute('href', expect.stringContaining('mailto:new@example.com'));
  });

  it('shows everyone at the clinic, with their role and last use', async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    const row = async (text: string) => (await screen.findByText(text)).closest('li')!;
    expect(await row('asha@example.com')).toHaveTextContent('Admin, also treats patientsLast usedToday');
    expect(await row('old@example.com')).toHaveTextContent('Front deskLast used90 days ago');
    expect(await row('ravi@example.com')).toHaveTextContent('TherapistNever signed in');
    expect(await row('Meena')).toHaveTextContent('Therapist, no login');
    expect(await row('Meena')).not.toHaveTextContent('Last used');
  });

  it('without a phone number there is only email', async () => {
    search = { clinic: 'c2' };
    render(<PlatformAdminPage />);
    expect(await screen.findByText('No phone number saved, so email only.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
  });
});

describe('changing a plan', () => {
  const openDialog = async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    const button = await screen.findByRole('button', { name: 'Change plan' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    return within(screen.getByRole('dialog'));
  };

  it('nothing is chosen at first; a smaller plan says what they lose and what to check', async () => {
    const dialog = await openDialog();
    expect(dialog.getByRole('button', { name: 'Choose a plan' })).toBeDisabled();
    expect(dialog.getByRole('radio', { name: /^Practice(?! Pro)/ })).toBeDisabled();
    fireEvent.click(dialog.getByRole('radio', { name: /Starter/ }));
    expect(dialog.getByText('3 therapists of 1')).toBeInTheDocument();
    expect(dialog.getByText('5 bills made in the last 30 days')).toBeInTheDocument();
    expect(dialog.getByText('They lose')).toBeInTheDocument();
    expect(dialog.getByText('Bills and receipts')).toBeInTheDocument();
    expect(dialog.queryByText('5 therapists')).toBeNull(); // they keep one
    fireEvent.change(dialog.getByLabelText('Why (only you see this)'), { target: { value: 'Asked for it' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Change to Starter now' }));
    await waitFor(() => expect(calls('admin_change_plan')).toEqual([{ p_clinic: 'c1', p_tier: 'lite', p_on: null, p_note: 'Asked for it' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a later day has to be picked, and a refusal keeps the dialog open', async () => {
    const dialog = await openDialog();
    fireEvent.click(dialog.getByRole('radio', { name: /Practice Pro/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'On a later day' }));
    expect(dialog.getByRole('button', { name: 'Plan the change to Practice Pro' })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Day'), { target: { value: '2027-03-01' } });
    rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'Choose a later day, or change it now.' } }));
    fireEvent.click(dialog.getByRole('button', { name: 'Plan the change to Practice Pro' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Choose a later day');
    expect(calls('admin_change_plan')).toEqual([{ p_clinic: 'c1', p_tier: 'clinic_plus', p_on: '2027-03-01', p_note: null }]);
  });

  it('starts on the plan they asked for', async () => {
    clinics[0] = clinic({ requests: [{ id: 'r1', tier: 'clinic_plus', billing: 'yearly', createdAt: at(1) }] });
    const dialog = await openDialog();
    expect(dialog.getByRole('radio', { name: /Practice Pro/ })).toBeChecked();
  });
});

it('closing a request asks first', async () => {
  clinics[0] = clinic({ requests: [{ id: 'r1', tier: 'clinic_plus', billing: 'yearly', createdAt: at(1) }] });
  search = { clinic: 'c1' };
  render(<PlatformAdminPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Close request' }));
  expect(calls('admin_close_request')).toEqual([]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close request' }));
  await waitFor(() => expect(calls('admin_close_request')).toEqual([{ p_request: 'r1', p_note: null }]));
});
