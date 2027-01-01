// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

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

import type { AdminClinic, AdminPrices, ClinicActivity } from '@/services/platformAdminService';
import { prices } from '@/test/adminPrices';
import { money } from '@/test/clinicMoney';
import { PlatformAdminPage } from './PlatformAdminPage';
import { planEnds } from './ClinicList';

const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const clinic = (change: Partial<AdminClinic>): AdminClinic => ({
  id: 'c1', name: 'Apex Physio', phone: '9876543210', countryCode: '+91', joinedAt: at(30), tier: 'clinic', status: 'active', mark: 'normal',
  visitsThisMonth: 4, visitsLastMonth: 31, visitCap: null, therapists: 3, maxTherapists: 5, frontDesk: 0, maxFrontDesk: null, otherLogins: 1, maxOtherLogins: 8, officeLogins: 0, maxOfficeLogins: 3, therapistsWithoutLogin: 0,
  services: 6, patients: 8, visits: 20, lastVisitSavedAt: at(1), lastActiveAt: at(0), paidUntil: null, daysLeft: null, waitingInvites: 0,
  contactName: 'Asha', contactEmail: 'asha@example.com', requests: [], planned: null, ...change,
});
let clinics: AdminClinic[];
let priceData: AdminPrices;
let notices: unknown[];
let checks: unknown[];
let quiet: unknown[];
let hasRecords: boolean;
let history: unknown[];
let activity: Partial<ClinicActivity>[];
let fail: { code: string; hint?: string; message: string } | null;
const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1]);

beforeEach(() => {
  search = {};
  fail = null;
  checks = [];
  quiet = [];
  hasRecords = false;
  history = [];
  activity = [];
  notices = [];
  priceData = prices({ versions: prices().versions.filter((v) => v.startsOn < '2027-02-10') });
  clinics = [clinic({}), clinic({ id: 'c2', name: 'Zen Rehab', visits: 0, patients: 0, phone: null }), clinic({ id: 'c3', name: 'Try-out', mark: 'test' })];
  vi.stubGlobal('scrollTo', vi.fn());
  navigate.mockReset();
  for (const f of Object.values(mfa)) f.mockReset();
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1' }], all: [] } });
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fail) return { data: null, error: fail };
    if (fn === 'admin_clinics') return { data: clinics, error: null };
    if (fn === 'admin_people_without_clinic') return { data: [{ id: 'p1', email: 'new@example.com', name: null, signedUpAt: at(4), lastSignInAt: at(4), invited: false, confirmed: true, chosePlan: 'solo' }], error: null };
    if (fn === 'admin_clinic') return { data: { hasRecords, used: { visits: 12, invoices: 5 }, admins: [{ userId: 'u1', name: 'Asha', email: 'asha@example.com', contact: true }], history }, error: null };
    if (fn === 'admin_prices') return { data: priceData, error: null };
    if (fn === 'admin_reminders') return { data: { on: true, sent: 3, failing: 0 }, error: null };
    if (fn === 'admin_clinic_activity') return { data: clinics.map((c) => ({ id: c.id, lastUsedAt: null, visitsToday: 0, visitsWeek: 0, visitsWeekBefore: 0, planLooks: 0, planLookedAt: null, whatsappAt: null, email: null, followUpOn: null, followUpNote: null, ...activity.find((a) => a.id === c.id) })), error: null };
    if (fn === 'admin_clinic_weeks') return { data: [0, 0, 3, 5, 4, 6, 2, 7].map((visits, i) => ({ from: `2027-01-${10 + i}`, visits })), error: null };
    if (fn === 'admin_quiet') return { data: quiet, error: null };
    if (fn === 'admin_payment_checks') return { data: checks, error: null };
    if (fn === 'admin_price_notices') return { data: notices, error: null };
    if (fn === 'admin_clinic_money') return { data: money(), error: null };
    if (fn === 'admin_home') {
      const week = (n: number) => ({ from: at(n), signUps: n === 7 ? 3 : 1, clinics: 0, inUse: 2, visits: n === 7 ? 4 : 9 });
      return { data: { weeks: [56, 49, 42, 35, 28, 21, 14, 7].map(week), events: [{ at: at(0), kind: 'firstVisit', clinicId: 'c1', clinic: 'Apex Physio', tier: null }, { at: at(2), kind: 'asked', clinicId: 'c2', clinic: 'Zen Rehab', tier: 'solo' }] }, error: null };
    }
    if (fn === 'admin_clinic_people') {
      const person = (change: object) => ({ id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'admin', sharedDesk: false, treats: true, lastActiveAt: at(0), neverSignedIn: false, ...change });
      return {
        data: [person({}), person({ id: 'u2', name: null, email: 'old@example.com', role: 'front_desk', treats: false, lastActiveAt: at(90) }), person({ id: 'u3', name: 'Ravi', email: 'ravi@example.com', role: 'therapist', lastActiveAt: null, neverSignedIn: true }), person({ id: 't4', name: 'Meena', email: null, role: null, lastActiveAt: null })],
        error: null,
      };
    }
    return { data: null, error: null };
  });
});
afterEach(cleanup);
const more = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name }));
  return within(screen.getByRole('dialog'));
};
const part = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
/** One clinic of the list, from its chips' group. */
const chip = (name: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name }));
const openClinics = async () => fireEvent.click(await screen.findByRole('button', { name: 'Clinics' }));

describe('getting in', () => {
  it('asks for a code when the server wants one, then shows the clinics', async () => {
    fail = { code: '42501', hint: 'second_step', message: 'Enter your code' };
    mfa.challengeAndVerify.mockImplementation(async () => {
      fail = null;
  notices = [];
      return { error: null };
    });
    render(<PlatformAdminPage />);
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '12 34x56' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('The last 7 days')).toBeInTheDocument();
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
    await openClinics();
    const list = () => screen.getAllByRole('listitem').map((x) => x.textContent!);
    expect(list()).toHaveLength(2);
    chip(/Not started/);
    expect(list()).toHaveLength(1);
    expect(list()[0]).toMatch(/Zen Rehab.*No patients yet/);
    fireEvent.change(screen.getByLabelText('More groups'), { target: { value: 'test' } });
    expect(list()[0]).toContain('Try-out');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(list().join()).not.toContain('Try-out');
  });

  it('tells who pays from who was given a plan, and can be put in another order', async () => {
    clinics.push(clinic({ id: 'c4', name: 'Paid Physio', daysLeft: 200, visitsThisMonth: 90 }), clinic({ id: 'c5', name: 'Small Start', tier: 'lite' }));
    render(<PlatformAdminPage />);
    await openClinics();
    const names = () => screen.getAllByRole('listitem').map((x) => /Apex|Zen|Paid Ph|Small/.exec(x.textContent!)![0]);
    fireEvent.change(screen.getByLabelText('More groups'), { target: { value: 'paying' } });
    expect(names()).toEqual(['Paid Ph']);
    chip(/Unpaid plan/);
    expect(names().sort()).toEqual(['Apex', 'Zen']);
    chip(/^All/);
    fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'busiest' } });
    expect(names()[0]).toBe('Paid Ph');
    fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'name' } });
    expect(names()).toEqual(['Apex', 'Paid Ph', 'Small', 'Zen']);
  });

  it('home compares the last 7 days with the 7 before, says what happened, and leads to the clinics', async () => {
    clinics[1] = clinic({ id: 'c2', name: 'Zen Rehab', visits: 0, patients: 0, requests: [{ id: 'r1', tier: 'solo', billing: null, createdAt: at(2) }] });
    render(<PlatformAdminPage />);
    const week = within((await screen.findByText('The last 7 days')).closest('section')!);
    expect(week.getByText('New sign-ups').parentElement).toHaveTextContent('3▲ 2 vs previous 7 days');
    expect(week.getByText('Visits recorded').parentElement).toHaveTextContent('4▼ 5 vs previous 7 days');
    expect(week.getByText('Clinics with activity').parentElement).toHaveTextContent('2No change');
    expect(within(screen.getByRole('region', { name: 'To do' })).getByRole('button', { name: /Zen Rehab.*Requested Solo, 2 days ago/ })).toBeVisible();
    expect(screen.getByText('recorded its first visit', { exact: false })).toHaveTextContent('Apex Physio recorded its first visit');
    fireEvent.click(screen.getByRole('button', { name: 'Not started 1' }));
    expect(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name: /Not started/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('an unused clinic can be deleted once its name is typed; one with records cannot', async () => {
    search = { clinic: 'c2' };
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete clinic' }));
    const dialog = within(screen.getByRole('dialog'));
    const button = dialog.getByRole('button', { name: 'Delete clinic' });
    fireEvent.change(dialog.getByLabelText('Type Zen Rehab to confirm'), { target: { value: 'Zen' } });
    expect(button).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Type Zen Rehab to confirm'), { target: { value: 'zen rehab' } });
    fireEvent.click(button);
    await waitFor(() => expect(calls('admin_remove_empty_clinic')).toEqual([{ p_clinic: 'c2', p_name: 'zen rehab' }]));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/platform-admin', search: {} }));
    cleanup();
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    expect(await screen.findByText(/only its own admin can delete it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete clinic' })).toBeNull();
  });

  it('a clinic with other records than patients and visits is not offered for deleting', async () => {
    search = { clinic: 'c2' };
    hasRecords = true;
    render(<PlatformAdminPage />);
    expect(await screen.findByText(/other records.*only its own admin can delete it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete clinic' })).toBeNull();
  });

  it('shows last month beside this month, which starts again on the 1st', async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    expect(await screen.findByText('31 last month')).toBeInTheDocument();
  });

  it('the history has the note on a plan change and the name of a new contact', async () => {
    search = { clinic: 'c1' };
    history = [{ at: at(1), action: 'plan', from: 'lite', to: 'clinic', note: 'Partner clinic' }, { at: at(2), action: 'contact', details: { name: 'Meena' } }];
    render(<PlatformAdminPage />);
    await part('History');
    expect(await screen.findByText('Plan changed from Starter to Practice: Partner clinic')).toBeInTheDocument();
    expect(screen.getByText('Main contact: Meena')).toBeInTheDocument();
  });

  it('lists people who never made a clinic, with a way to write to them', async () => {
    render(<PlatformAdminPage />);
    await openClinics();
    chip(/No clinic/);
    expect(screen.getByText(/chose Solo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getByText('new@example.com')).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(calls('admin_send_message')).toEqual([expect.objectContaining({ p_clinic: null, p_user: 'p1', p_subject: 'Can we help you start with TheraNet?' })]));
  });

  it('shows everyone at the clinic, with their role and last use', async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    await screen.findByText('Meena');
    const row = (text: string) => screen.getAllByText(text).map((x) => x.closest('li')).find(Boolean)!;
    expect(row('asha@example.com')).toHaveTextContent('Admin, also treats patientsLast activeToday');
    expect(row('old@example.com')).toHaveTextContent('Front deskLast active90 days ago');
    expect(row('ravi@example.com')).toHaveTextContent('TherapistNever signed in');
    expect(row('Meena')).toHaveTextContent('Therapist, no login');
    expect(row('Meena')).not.toHaveTextContent('Last active');
  });

  it('without a phone number there is only email', async () => {
    search = { clinic: 'c2' };
    render(<PlatformAdminPage />);
    expect((await screen.findByText('Phone')).parentElement).toHaveTextContent('Not saved');
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
  });
});

describe('changing a plan', () => {
  const openDialog = async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    return more('Change plan');
  };

  it('nothing is chosen at first; a smaller plan says what they lose and what to check', async () => {
    const dialog = await openDialog();
    expect(dialog.getByRole('button', { name: 'Select a plan' })).toBeDisabled();
    expect(dialog.getByRole('radio', { name: /^Practice(?! Pro)/ })).toBeDisabled();
    fireEvent.click(dialog.getByRole('radio', { name: /Starter/ }));
    expect(dialog.getByText('3 therapists of 1')).toBeInTheDocument();
    expect(dialog.getByText('5 bills made in the last 30 days')).toBeInTheDocument();
    expect(dialog.getByText('Features removed')).toBeInTheDocument();
    expect(dialog.getByText('Bills and receipts')).toBeInTheDocument();
    expect(dialog.queryByText('5 therapists')).toBeNull(); // they keep one
    fireEvent.change(dialog.getByLabelText('Internal note'), { target: { value: 'Asked for it' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Change to Starter now' }));
    await waitFor(() => expect(calls('admin_change_plan')).toEqual([{ p_clinic: 'c1', p_tier: 'lite', p_on: null, p_note: 'Asked for it' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a later day has to be picked, and a refusal keeps the dialog open', async () => {
    const dialog = await openDialog();
    fireEvent.click(dialog.getByRole('radio', { name: /Practice Pro/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'On a date' }));
    expect(dialog.getByRole('button', { name: 'Schedule Practice Pro' })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Date'), { target: { value: '2027-03-01' } });
    rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'Choose a later day, or change it now.' } }));
    fireEvent.click(dialog.getByRole('button', { name: 'Schedule Practice Pro' }));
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

describe('prices', () => {
  const openPrices = async () => {
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Prices' }));
    await screen.findByText('Prices and limits now');
  };

  it('shows the difference and asks to confirm before anything is saved', async () => {
    await openPrices();
    fireEvent.click(screen.getByRole('button', { name: 'Change prices' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing has changed yet.');
    fireEvent.change(screen.getByLabelText('Solo: Monthly price'), { target: { value: '449' } });
    fireEvent.change(screen.getByLabelText('Starts on'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Internal note'), { target: { value: 'New year' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    const dialog = within(screen.getByRole('dialog', { name: 'New prices from 01/03/27' }));
    expect(dialog.getByText('Monthly price').parentElement).toHaveTextContent('₹429 → ₹449');
    expect(calls('admin_save_prices')).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm and schedule' }));
    await waitFor(() => expect(calls('admin_save_prices')).toHaveLength(1));
    const [saved] = calls('admin_save_prices') as [{ p_plans: Record<string, { monthlyPaise: number }>; p_starts_on: string; p_terms: unknown; p_note: string }];
    expect(Object.keys(saved.p_plans)).toEqual(['solo']);
    expect(saved).toMatchObject({ p_starts_on: '2027-03-01', p_terms: null, p_note: 'New year', p_plans: { solo: { monthlyPaise: 44900 } } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a scheduled change is shown and can be removed; until then there is no second one', async () => {
    priceData = prices();
    await openPrices();
    expect(screen.queryByRole('button', { name: 'Change prices' })).toBeNull();
    expect(screen.getByText('Scheduled for 01/03/27')).toBeInTheDocument();
    expect(screen.getByText('Agreed in December')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove this change' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove change' }));
    await waitFor(() => expect(calls('admin_cancel_prices')).toHaveLength(1));
  });

  it('says when the website is not connected or did not answer, and can try again', async () => {
    priceData = prices({ website: { askedAt: at(1), answeredAt: at(1), ok: false, message: 'not_set' } });
    await openPrices();
    expect(screen.getByText(/WEBSITE_DEPLOY_HOOK/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls('admin_rebuild_website')).toHaveLength(1));
  });

  it('renewal reminders can be switched off', async () => {
    await openPrices();
    const group = within(screen.getByRole('group', { name: 'Renewal reminders' }));
    expect(group.getByRole('button', { name: 'On' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Sent in the last 30 days: 3')).toBeInTheDocument();
    fireEvent.click(group.getByRole('button', { name: 'On' }));
    expect(calls('admin_set_reminders')).toEqual([]);
    fireEvent.click(group.getByRole('button', { name: 'Off' }));
    await waitFor(() => expect(calls('admin_set_reminders')).toEqual([{ p_on: false }]));
  });

  it('lists the clinics to tell about a higher price, and emails only those with an address after asking', async () => {
    notices = [{ clinicId: 'c1', clinic: 'Apex Physio', tier: 'solo', period: 'month', oldPaise: 42900, newPaise: 49900, from: '2027-03-12', canEmail: true }, { clinicId: 'c2', clinic: 'Zen Rehab', tier: 'solo', period: 'month', oldPaise: 42900, newPaise: 49900, from: '2027-03-12', canEmail: false }];
    await openPrices();
    expect(screen.getByText(/no confirmed email/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send notice' }));
    expect(calls('admin_send_price_notices')).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send notice' }));
    await waitFor(() => expect(calls('admin_send_price_notices')).toEqual([{ p_paise: { c1: 49900 } }]));
  });
});

describe('a clinic that says it has paid', () => {
  const check = { id: 'pay1', clinicId: 'c1', clinic: 'Apex Physio', tier: 'solo', period: 'year', amountPaise: 358800, reference: '412833901175', at: at(0), renewal: false };
  const box = async () => within(await screen.findByRole('region', { name: 'Payments to check' }));

  it('is the first thing on Home, with the reference to look for', async () => {
    checks = [check];
    render(<PlatformAdminPage />);
    const b = await box();
    expect(b.getByText(/says it has paid ₹3,588 for Solo, yearly/)).toBeInTheDocument();
    expect(b.getByText('4128 3390 1175')).toBeInTheDocument();
  });

  it.each([
    ['Received', true],
    ['Not received', false],
  ])('%s asks first, then answers', async (name, received) => {
    checks = [check];
    render(<PlatformAdminPage />);
    fireEvent.click((await box()).getByRole('button', { name }));
    expect(calls('admin_check_payment')).toEqual([]);
    checks = [];
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Payments to check' })).toBeNull());
    expect(calls('admin_check_payment')).toEqual([{ p_payment: 'pay1', p_received: received }]);
  });

  it('is on that clinic’s page only', async () => {
    checks = [check];
    search = { clinic: 'c2' };
    render(<PlatformAdminPage />);
    expect(await screen.findByRole('heading', { name: 'Zen Rehab' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Payments to check' })).toBeNull();
    cleanup();
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    expect((await box()).getByRole('button', { name: 'Received' })).toBeInTheDocument();
  });
});

describe('a clinic nobody uses', () => {
  const nothing = { id: 'c2', canWarn: false, warnedAt: null, warningWaiting: false, deleteFrom: null, canArchive: false, archived: false };
  beforeEach(() => {
    search = { clinic: 'c2' };
  });

  it('can be warned, after saying what the email does', async () => {
    quiet = [{ ...nothing, canWarn: true }];
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send warning' }));
    expect(calls('admin_warn_empty_clinic')).toEqual([]);
    expect(within(screen.getByRole('dialog')).getByText(/only if your Terms/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send warning' }));
    await waitFor(() => expect(calls('admin_warn_empty_clinic')).toEqual([{ p_clinic: 'c2' }]));
  });

  it('says how long to wait once warned', async () => {
    quiet = [{ ...nothing, warnedAt: at(1), deleteFrom: '2099-01-31' }];
    render(<PlatformAdminPage />);
    expect(await screen.findByText(/Wait until 31\/01\/99 before deleting/)).toBeInTheDocument();
  });

  it('can be archived, and brought back', async () => {
    quiet = [{ ...nothing, canArchive: true }];
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(calls('admin_set_archived')).toEqual([{ p_clinic: 'c2', p_on: true }]));
    cleanup();
    quiet = [{ ...nothing, archived: true }];
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bring back' }));
    await waitFor(() => expect(calls('admin_set_archived').at(-1)).toEqual({ p_clinic: 'c2', p_on: false }));
  });
});

describe('writing to a clinic', () => {
  beforeEach(() => {
    search = { clinic: 'c1' };
  });

  it('opens the message here, and the server sends it with what was typed', async () => {
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Email' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getByText('asha@example.com')).toBeInTheDocument();
    fireEvent.change(d.getByLabelText('Subject'), { target: { value: ' A new logo ' } });
    fireEvent.change(d.getByLabelText('Message'), { target: { value: 'Hi Asha, we have a new logo.' } });
    expect(calls('admin_send_message')).toEqual([]);
    fireEvent.click(d.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Email on its way.')).toBeInTheDocument();
    expect(calls('admin_send_message')).toEqual([expect.objectContaining({ p_clinic: 'c1', p_user: null, p_subject: 'A new logo', p_body: 'Hi Asha, we have a new logo.' })]);
  });

  it('shows the email in the history at once, and looks again until it has gone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<PlatformAdminPage />);
      await part('History');
      fireEvent.click(await screen.findByRole('button', { name: 'Email' }));
      history = [{ at: at(0), action: 'message', details: { subject: 'Hello', state: 'waiting', reason: null } }];
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
      expect(await screen.findByText('Email being sent: Hello')).toBeInTheDocument();
      history = [{ at: at(0), action: 'message', details: { subject: 'Hello', state: 'sent', reason: null } }];
      await act(() => vi.advanceTimersByTimeAsync(5100));
      expect(await screen.findByText('Email sent: Hello')).toBeInTheDocument();
      const before = calls('admin_clinic').length;
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(calls('admin_clinic')).toHaveLength(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says what became of each, and marks one that did not arrive', async () => {
    history = ['delivered', 'opened', 'bounced', 'blocked'].map((state, i) => ({ at: at(i), action: 'message', details: { subject: `Mail ${i}`, state, reason: null } }));
    render(<PlatformAdminPage />);
    await part('History');
    expect(await screen.findByText('Email delivered: Mail 0')).not.toHaveClass('text-[var(--amber-strong)]');
    expect(screen.getByText('Email opened: Mail 1')).toBeInTheDocument();
    expect(screen.getByText('Email not delivered, it bounced: Mail 2')).toHaveClass('text-[var(--amber-strong)]');
    expect(screen.getByText('Email not delivered, it was blocked: Mail 3')).toHaveClass('text-[var(--amber-strong)]');
  });

  it('will not send an empty message', async () => {
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Email' }));
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '  ' } });
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' })).toBeDisabled();
  });
});

describe('who needs the owner, and who uses it now', () => {
  const home = async () => {
    render(<PlatformAdminPage />);
    await screen.findByText('The last 7 days');
  };

  it('a clinic nobody uses is not on the to-do list; one that uses it and asked is', async () => {
    await home();
    expect(screen.queryByRole('region', { name: 'To do' })).toBeNull();
    expect(screen.getByText('No requests or follow-ups today.')).toBeInTheDocument();
    cleanup();
    activity = [{ id: 'c1', planLooks: 2, planLookedAt: at(1) }];
    await home();
    expect(screen.getByRole('region', { name: 'To do' })).toHaveTextContent('Apex PhysioPractice, looked at the plans yesterday');
    expect(screen.getByRole('region', { name: 'To do' })).not.toHaveTextContent('Zen Rehab');
  });

  it('clinics nobody uses are one tap from Home, with what can be done and one email to all of them', async () => {
    await home();
    const card = within(screen.getByRole('region', { name: 'Not using TheraNet' }));
    fireEvent.click(card.getByRole('button', { name: /Not started/ }));
    expect(screen.getByRole('button', { name: /^Not started/, pressed: true })).toBeInTheDocument();
    expect(screen.getByText(/send a warning after 3 months on Starter, then delete it 30 days later/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Email all/ }));
    expect(await screen.findByLabelText('Send to')).toHaveValue('stuck');
    expect(screen.getByLabelText('Subject')).toHaveValue('Can we help you set up {clinic}?');
    expect(calls('admin_send_broadcast')).toEqual([]);
  });

  it('lists the clinics in use today, the latest first, and looks again each minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2027, 0, 15, 14, 0));
    try {
      const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
      activity = [{ id: 'c1', lastUsedAt: ago(40), visitsToday: 1, visitsWeek: 9 }, { id: 'c2', lastUsedAt: ago(3), visitsToday: 0 }, { id: 'c3', lastUsedAt: ago(1) }];
      await home();
      const rows = () => within(screen.getByRole('region', { name: 'In use today' })).getAllByRole('listitem').map((x) => x.textContent);
      expect(rows()).toEqual([expect.stringContaining('Zen RehabUsing it now'), expect.stringContaining('Apex PhysioLast used 40 min ago · Practice1 visit9 in 7 days')]);
      activity = [{ id: 'c1', lastUsedAt: ago(0), visitsToday: 2 }];
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      expect(rows()).toEqual([expect.stringContaining('Apex PhysioUsing it now')]);
      expect(calls('admin_home')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('after an email from the list the clinic comes back in three days, and the date can be changed', async () => {
    clinics[0] = clinic({ requests: [{ id: 'r1', tier: 'clinic_plus', billing: 'yearly', createdAt: at(1) }] });
    await home();
    fireEvent.click(within(screen.getByRole('region', { name: 'To do' })).getByRole('button', { name: 'Email' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(calls('admin_set_follow_up')).toEqual([{ p_clinic: 'c1', p_on: expect.any(String), p_note: null, p_auto: true }]));
    const [{ p_on }] = calls('admin_set_follow_up') as [{ p_on: string }];
    expect(Math.round((Date.parse(p_on) - Date.parse(new Date().toLocaleDateString('en-CA'))) / 86_400_000)).toBe(3);
    fireEvent.click(await screen.findByRole('button', { name: 'Change date' }));
    fireEvent.click(screen.getByRole('button', { name: 'In a month' }));
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: ' Budget in February ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls('admin_set_follow_up')).toHaveLength(2));
    expect(calls('admin_set_follow_up')[1]).toMatchObject({ p_note: 'Budget in February' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opening WhatsApp is noted; a clinic that was not on the list gets no day', async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    fireEvent.click(await screen.findByRole('link', { name: 'WhatsApp' }));
    await waitFor(() => expect(calls('admin_note_whatsapp')).toEqual([{ p_clinic: 'c1' }]));
    expect(await screen.findByText('WhatsApp opened with a ready message.')).toBeInTheDocument();
    expect(calls('admin_set_follow_up')).toEqual([]);
  });

  it('the clinic page opens with who to contact, and when that was last done', async () => {
    search = { clinic: 'c1' };
    activity = [{ id: 'c1', email: { at: at(2), state: 'opened' }, followUpOn: '2099-01-31' }];
    render(<PlatformAdminPage />);
    expect((await screen.findByText('Main contact')).parentElement).toHaveTextContent('Asha');
    expect(screen.getByText('Phone').parentElement).toHaveTextContent('+91 9876543210');
    expect(screen.getByText('Last contacted').parentElement).toHaveTextContent('Email opened 2 days agoFollow up 31/01/99');
  });

  it('a new clinic shows where it stopped; one with five visits does not', async () => {
    search = { clinic: 'c2' };
    render(<PlatformAdminPage />);
    expect((await screen.findByText('Stopped here')).parentElement).toHaveTextContent('Add a patient');
    cleanup();
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    await screen.findByText('Visits by week, last 8 weeks');
    expect(screen.queryByText('Getting started')).toBeNull();
  });

  it('the account type and the main contact change only on Save', async () => {
    search = { clinic: 'c1' };
    render(<PlatformAdminPage />);
    const d = await more('Change account type');
    expect(d.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(d.getByRole('radio', { name: 'Complimentary' }));
    expect(calls('admin_set_clinic_flags')).toEqual([]);
    fireEvent.click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls('admin_set_clinic_flags')).toEqual([{ p_clinic: 'c1', p_mark: 'free', p_contact: 'u1' }]));
  });
});

describe('when a plan ends', () => {
  it.each<[Partial<AdminClinic>, string]>([
    [{}, 'No end date, not yet paid'],
    [{ tier: 'lite' }, 'No end date, free plan'],
    [{ mark: 'free' }, 'No end date, complimentary'],
    [{ planned: { tier: 'lite', on: '2027-01-31' } }, '31/01/27, then Starter'],
    [{ mark: 'free', planned: { tier: 'lite', on: '2027-01-31' } }, '31/01/27, then Starter'],
    [{ planned: { tier: 'solo', on: '2027-01-31' } }, 'No end date, not yet paid'],
    [{ paidUntil: '2027-01-12', daysLeft: 15 }, '12/01/27'],
    [{ paidUntil: '2026-01-12', daysLeft: -3 }, '12/01/26 (ended)'],
  ])('%o reads “%s”', (change, text) => {
    expect(planEnds(clinic(change))).toBe(text);
  });
});

