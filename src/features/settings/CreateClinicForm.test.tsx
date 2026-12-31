// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn();
const navigate = vi.fn();
const putLocal = vi.fn(async (_clinic: unknown) => {});
const clinicPut = vi.fn(async (_clinic: unknown) => {});
const therapistPut = vi.fn(async (_t: unknown) => {});
const addServices = vi.fn(async (_items: unknown) => {});
const listClinics = vi.fn(async (): Promise<unknown[]> => []);
const setActiveClinic = vi.fn(async (_id: string) => {});
const notifyInfo = vi.fn();
const browserTimezoneMock = vi.fn((): string | null => 'Asia/Kolkata');
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/app/useActiveClinic', () => ({ setActiveClinic: (id: string) => setActiveClinic(id) }));
vi.mock('@/app/signOut', () => ({ signOutSafely: vi.fn() }));
vi.mock('@/sync/engine', () => ({ syncEngine: { schedule: vi.fn() } }));
vi.mock('@/lib/notify', () => ({ notify: { info: (m: string) => notifyInfo(m), error: vi.fn() } }));
vi.mock('@/domain/clinicRegion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/clinicRegion')>();
  return { ...actual, browserTimezone: () => browserTimezoneMock() };
});
vi.mock('@/services', () => ({
  repos: {
    clinics: {
      putLocal: (c: unknown) => putLocal(c),
      put: (c: unknown) => clinicPut(c),
      list: () => listClinics(),
    },
    therapists: { put: (t: unknown) => therapistPut(t) },
  },
  catalogService: { addServices: (i: unknown) => addServices(i) },
}));
let account: Record<string, unknown> = { full_name: 'Dr Priya' };
const updateUser = vi.fn(async (_u: unknown): Promise<unknown> => ({ error: null }));
/** This person's clinics with the name asked for, as the server has them. */
let onServer: unknown[] = [];
/** Rows written straight to a server table: [table, values, filters]. */
const updates: unknown[][] = [];
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', user_metadata: account } } }), updateUser: (u: unknown) => updateUser(u) },
    from: (table: string) => ({
      select: () => {
        const query = { eq: () => query, order: async () => ({ data: onServer, error: null }) };
        return query;
      },
      update: (values: unknown) => {
        const where: Record<string, unknown> = {};
        updates.push([table, values, where]);
        const query = { eq: (k: string, v: unknown) => ((where[k] = v), query), then: (done: (r: unknown) => void) => done({ error: null }) };
        return query;
      },
    }),
    rpc: (...a: unknown[]) => rpc(...a),
  }),
}));

const requestChosenPlan = vi.fn(async (..._a: unknown[]): Promise<string | null> => null);
/** The requests that can be paid now. */
let payable: string[] = [];
vi.mock('@/services/planPaymentService', () => ({ planPaymentService: { payable: async (id: string | null) => (id && payable.includes(id) ? id : null) } }));
vi.mock('@/features/auth/chosenPlan', () => ({ requestChosenPlan: (...a: unknown[]) => requestChosenPlan(...a) }));

import { CreateClinicForm } from './CreateClinicForm';

beforeEach(() => {
  rpc.mockReset().mockImplementation(async (_name: string, args: { p_name: string; p_invoice_prefix: string }) => ({
    data: {
      id: 'c1',
      name: args.p_name,
      email: null,
      phone: null,
      address: null,
      invoice_prefix: args.p_invoice_prefix,
      fy_start_month: 4,
      onboarding_completed_at: '2026-11-13T00:00:00Z',
      updated_at: '2026-11-13T00:00:00Z',
    },
    error: null,
  }));
  navigate.mockClear();
  requestChosenPlan.mockReset().mockResolvedValue(null);
  payable = [];
  account = { full_name: 'Dr Priya' };
  updateUser.mockReset().mockResolvedValue({ error: null });
  updates.length = 0;
  onServer = [];
  putLocal.mockClear();
  clinicPut.mockReset().mockResolvedValue(undefined);
  therapistPut.mockClear();
  addServices.mockClear();
  setActiveClinic.mockClear();
  notifyInfo.mockClear();
  listClinics.mockReset().mockResolvedValue([]);
  browserTimezoneMock.mockReset().mockReturnValue('Asia/Kolkata');
});
afterEach(cleanup);

const nameBox = () => screen.getByLabelText('Practice or clinic name');
async function toServices(name = 'Apex Physio') {
  fireEvent.change(nameBox(), { target: { value: name } });
  await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dr Priya'));
  fireEvent.click(screen.getByRole('button', { name: 'Next: your services' }));
  await screen.findByText('Do your patients pay you?');
}
const priceBoxes = () => screen.getAllByLabelText('Price in rupees') as HTMLInputElement[];
const nextAddressBtn = () => screen.getByRole('button', { name: 'Continue' });
const startBtn = () => screen.getByRole('button', { name: 'Start using TheraNet' });

describe('CreateClinicForm screen 1', () => {
  it('renders only the four fields and Next', () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    expect(nameBox()).toHaveValue('');
    expect(screen.getByLabelText('Your name')).toBeInTheDocument();
    expect(screen.getByLabelText('I treat patients myself')).toBeChecked();
    expect(screen.getByLabelText('At a clinic or hospital')).toBeChecked();
    expect(screen.getByLabelText('Home visits')).not.toBeChecked();
    expect(screen.getByLabelText('Home visits')).toBeEnabled();
    expect(screen.queryByLabelText(/address/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/phone/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next: your services' })).toBeDisabled();
  });

  it('pre-fills your name from the account', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dr Priya'));
  });

  it('Enter on screen 1 moves to services once the fields are valid, and never creates anything', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.submit(nameBox().closest('form')!);
    expect(screen.queryByText('Do your patients pay you?')).not.toBeInTheDocument();
    fireEvent.change(nameBox(), { target: { value: 'Apex Physio' } });
    await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dr Priya'));
    fireEvent.submit(nameBox().closest('form')!);
    expect(await screen.findByText('Do your patients pay you?')).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows the derived code line', () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Apex Physio' } });
    expect(screen.getByText(/Bills and patient IDs start with AP/)).toBeInTheDocument();
  });

  it('blocks Next with a one-letter code', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Apex Physio' } });
    await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dr Priya'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Clinic code'), { target: { value: 'A' } });
    expect(screen.getByRole('button', { name: 'Next: your services' })).toBeDisabled();
    expect(screen.getByText('2 to 6 letters or numbers')).toBeInTheDocument();
  });

  it('warns, without blocking, when another clinic uses the same code', async () => {
    listClinics.mockResolvedValue([{ id: 'x', name: 'Apex Rehab', invoicePrefix: 'AP' }]);
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Apex Physio' } });
    expect(await screen.findByText('Your other clinic Apex Rehab also uses AP.')).toBeInTheDocument();
  });

  it('unticking both locations blocks Next', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Apex Physio' } });
    await waitFor(() => expect(screen.getByLabelText('Your name')).toHaveValue('Dr Priya'));
    fireEvent.click(screen.getByLabelText('At a clinic or hospital'));
    expect(screen.getByText('Choose at least one place')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next: your services' })).toBeDisabled();
  });
});

describe('CreateClinicForm screen 2', () => {
  it('shows the 6 starter services with +91 default prices and Start enabled immediately', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    const boxes = priceBoxes();
    expect(boxes).toHaveLength(6);
    expect(boxes.map((b) => b.value)).toEqual(['500', '800', '3500', '1000', '700', '400']);
    expect(boxes[0].className).toContain('border-dashed');
    expect(nextAddressBtn()).toBeEnabled();
    expect(screen.getByText(/Prices are suggestions\. Anything you don't change is saved as shown\./)).toBeInTheDocument();
  });

  it('editing one suggested price clears its dashed suggestion style while keeping the other defaults', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.change(priceBoxes()[0], { target: { value: '600' } });
    expect(priceBoxes()[0]).toHaveDisplayValue('600');
    expect(priceBoxes()[0].className).not.toContain('border-dashed');
    expect(priceBoxes()[1]).toHaveDisplayValue('800');
    expect(priceBoxes()[1].className).toContain('border-dashed');
  });

  it('keeps blank prices and Start disabled for non-+91 clinics', async () => {
    browserTimezoneMock.mockReturnValue('Europe/London');
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    expect(priceBoxes()).toHaveLength(6);
    for (const b of priceBoxes()) expect(b).toHaveDisplayValue('');
    expect(nextAddressBtn()).toBeDisabled();
    expect(screen.getByText(/Price at least one service to start logging visits\./)).toBeInTheDocument();
  });

  it('Start stays disabled when all prices are cleared or 0', async () => {
    browserTimezoneMock.mockReturnValue('Europe/London');
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.change(priceBoxes()[0], { target: { value: '0' } });
    expect(nextAddressBtn()).toBeDisabled();
  });

  it('nothing is created before Start', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('Back keeps screen 1 values', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Beyond Mechanics' } });
    fireEvent.click(screen.getByLabelText('Home visits'));
    fireEvent.click(screen.getByLabelText('I treat patients myself'));
    await toServices('Beyond Mechanics');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(nameBox()).toHaveValue('Beyond Mechanics');
    expect(screen.getByLabelText('Home visits')).toBeChecked();
    expect(screen.getByLabelText('I treat patients myself')).not.toBeChecked();
  });

  it('No path: no price boxes and Start enabled', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(screen.getByLabelText('No: I don\'t bill, or the hospital bills'));
    expect(screen.queryAllByLabelText('Price in rupees')).toHaveLength(0);
    expect(startBtn()).toBeEnabled();
    expect(screen.getByText('Name the services you give. No prices needed.')).toBeInTheDocument();
  });

  it('switching No back to Yes keeps edited names and restores +91 defaults (blanks outside +91)', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(screen.getByLabelText('No: I don\'t bill, or the hospital bills'));
    fireEvent.change(screen.getAllByLabelText('Service name')[0], { target: { value: 'My own service' } });
    fireEvent.click(screen.getByLabelText('Yes, I charge patients'));
    expect(screen.getAllByLabelText('Service name')[0]).toHaveValue('My own service');
    expect(priceBoxes().map((b) => b.value)).toEqual(['500', '800', '3500', '1000', '700', '400']);
  });

  it('duplicate service names block Start', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.change(screen.getAllByLabelText('Service name')[1], { target: { value: 'initial consultation' } });
    expect(nextAddressBtn()).toBeDisabled();
    expect(screen.getByText(/is listed twice\. Give each service its own name\./)).toBeInTheDocument();
  });
});

describe('CreateClinicForm submit', () => {
  async function priceOneAndNext(name?: string) {
    await toServices(name);
    fireEvent.change(priceBoxes()[1], { target: { value: '900' } });
    expect(nextAddressBtn()).toBeEnabled();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(rpc).toHaveBeenCalled());
  }

  it('calls the RPC with the new parameters', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await priceOneAndNext();
    expect(rpc).toHaveBeenCalledWith(
      'create_clinic_with_admin',
      expect.objectContaining({
        p_name: 'Apex Physio',
        p_invoice_prefix: 'AP',
        p_walk_in_mrno_prefix: 'AP',
        p_care_locations: ['clinic'],
        p_complete_onboarding: true,
        p_charges_patients: true,
      }),
    );
  });

  it('writes the owner therapist and saves all untouched defaults plus any edited price', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await priceOneAndNext();
    await waitFor(() => expect(addServices).toHaveBeenCalled());
    expect(therapistPut).toHaveBeenCalledTimes(1);
    expect(therapistPut.mock.calls[0][0]).toMatchObject({ userId: 'u1', name: 'Dr Priya', active: true, clinicId: 'c1' });
    expect((therapistPut.mock.calls[0][0] as { profileConfirmedAt?: string }).profileConfirmedAt).toBeTruthy();
    const items = addServices.mock.calls[0][0] as { name: string; basePricePaise: number }[];
    expect(items).toHaveLength(6);
    expect(items.map((i) => i.basePricePaise)).toEqual([50000, 90000, 350000, 100000, 70000, 40000]);
  });

  it('No path saves services at 0, skips screen 3, and opens the clinic immediately', async () => {
    const onSuccess = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess} />);
    await toServices();
    fireEvent.click(screen.getByLabelText('No: I don\'t bill, or the hospital bills'));
    fireEvent.click(startBtn());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_charges_patients: false });
    const items = addServices.mock.calls[0][0] as { basePricePaise: number }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.basePricePaise === 0)).toBe(true);
    expect(screen.queryByText("Your clinic's address")).toBeNull();
  });

  it('skips the therapist when unticked', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('I treat patients myself'));
    await priceOneAndNext();
    await waitFor(() => expect(addServices).toHaveBeenCalled());
    expect(therapistPut).not.toHaveBeenCalled();
  });

  it('page variant shows screen 3, Skip saves nothing, and lands on /workspace (S1)', async () => {
    const onSuccess = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess} />);
    await priceOneAndNext();
    expect(await screen.findByText("Your clinic's address")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(putLocal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/workspace' }));
    expect(clinicPut).not.toHaveBeenCalled();
    expect(putLocal).toHaveBeenCalledTimes(1);
    expect(setActiveClinic).toHaveBeenCalledWith('c1');
    expect(onSuccess).toHaveBeenCalled();
  });

  it('screen 3 saves structured address and phone, and Start works with blank fields (S1)', async () => {
    const onSuccess = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess} />);
    await priceOneAndNext();
    await screen.findByText("Your clinic's address");
    fireEvent.change(screen.getByLabelText('Street / Building'), { target: { value: '12 Gandhi Road' } });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Erode' } });
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'Tamil Nadu' } });
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '638001' } });
    fireEvent.change(screen.getByLabelText('Clinic phone'), { target: { value: '9876543210' } });
    fireEvent.click(startBtn());
    await waitFor(() => expect(clinicPut).toHaveBeenCalledTimes(1));
    expect(clinicPut.mock.calls[0][0]).toMatchObject({
      id: 'c1',
      address: '12 Gandhi Road\nErode, Tamil Nadu — 638001',
      phone: '+91 9876543210',
    });
    expect(onSuccess).toHaveBeenCalled();

    // Blank fields on Start do not call clinicPut
    cleanup();
    clinicPut.mockClear();
    putLocal.mockClear();
    const onSuccess2 = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess2} />);
    await priceOneAndNext();
    await screen.findByText("Your clinic's address");
    fireEvent.click(startBtn());
    await waitFor(() => expect(onSuccess2).toHaveBeenCalled());
    expect(clinicPut).not.toHaveBeenCalled();
    expect(putLocal).toHaveBeenCalledTimes(1);
  });

  it('screen 3 still opens the clinic and shows a notice if saving address fails (S1)', async () => {
    clinicPut.mockRejectedValueOnce(new Error('disk full'));
    const onSuccess = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess} />);
    await priceOneAndNext();
    await screen.findByText("Your clinic's address");
    fireEvent.change(screen.getByLabelText('Street / Building'), { target: { value: '12 Gandhi Road' } });
    fireEvent.click(startBtn());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(notifyInfo).toHaveBeenCalledWith("Couldn't save the address. You can add it in Settings → General.");
    expect(putLocal).toHaveBeenCalledTimes(1);
    expect(setActiveClinic).toHaveBeenCalledWith('c1');
  });

  it('dialog variant shows screen 3 and does not navigate (S1)', async () => {
    const onSuccess = vi.fn();
    render(<CreateClinicForm onSuccess={onSuccess} variant="dialog" />);
    await priceOneAndNext();
    expect(await screen.findByText("Your clinic's address")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalled();
  });

  it('Home visits ticked sends both locations for a testing clinic', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.change(nameBox(), { target: { value: 'Beyond Mechanics' } });
    fireEvent.click(screen.getByLabelText('Home visits'));
    await priceOneAndNext('Beyond Mechanics');
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_care_locations: ['clinic', 'home'] });
  });

  it('Home visits can be ticked for any clinic name and is sent with Clinic', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Home visits'));
    await priceOneAndNext('Apex Physio');
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_care_locations: ['clinic', 'home'] });
  });
});

describe('the plan chosen on the website', () => {
  it('is sent once when the first clinic is created, with the account data that may hold it', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(requestChosenPlan).toHaveBeenCalledTimes(1));
    expect(requestChosenPlan).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', name: 'Apex Physio' }), { full_name: 'Dr Priya' });
  });

  const skipAddress = async () => fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));

  it('opens its payment page once the clinic is ready, instead of Workspace', async () => {
    requestChosenPlan.mockResolvedValue('r1');
    payable = ['r1'];
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await skipAddress();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/pay/$requestId', params: { requestId: 'r1' } }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(setActiveClinic).toHaveBeenCalledWith('c1');
  });

  it('opens it for a clinic that does not charge patients too', async () => {
    requestChosenPlan.mockResolvedValue('r1');
    payable = ['r1'];
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(screen.getByLabelText('No: I don\'t bill, or the hospital bills'));
    fireEvent.click(startBtn());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/pay/$requestId', params: { requestId: 'r1' } }));
  });

  it('goes to Workspace when the price is not certain, and when the answer never comes', async () => {
    requestChosenPlan.mockResolvedValue('r1');
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await skipAddress();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/workspace' }));
    cleanup();
    navigate.mockClear();
    requestChosenPlan.mockReturnValue(new Promise(() => {}));
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await skipAddress();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/workspace' }), { timeout: 6000 });
  }, 12_000);

  it('is not used for a clinic added later', async () => {
    render(<CreateClinicForm onSuccess={vi.fn()} variant="dialog" />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(requestChosenPlan).not.toHaveBeenCalled();
  });
});

describe("the owner's name", () => {
  const create = async (props: Partial<Parameters<typeof CreateClinicForm>[0]> = {}, before = () => {}) => {
    render(<CreateClinicForm onSuccess={vi.fn()} {...props} />);
    before();
    await toServices();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(addServices).toHaveBeenCalled());
  };

  it('is on the account before the plan request goes out, because its email names them', async () => {
    let saved = () => {};
    updateUser.mockReturnValue(new Promise((done) => (saved = () => done({ error: null }))));
    await create();
    expect(updateUser).toHaveBeenCalledWith({ data: { display_name: 'Dr Priya' } });
    expect(requestChosenPlan).not.toHaveBeenCalled();
    saved();
    await waitFor(() => expect(requestChosenPlan).toHaveBeenCalledTimes(1));
  });

  it('that cannot be saved holds up neither the clinic nor the plan request', async () => {
    updateUser.mockRejectedValue(new Error('offline'));
    await create();
    await waitFor(() => expect(requestChosenPlan).toHaveBeenCalledTimes(1));
  });

  it('goes on their login when they do not treat patients, and only then', async () => {
    await create({}, () => fireEvent.click(screen.getByLabelText('I treat patients myself')));
    expect(therapistPut).not.toHaveBeenCalled();
    expect(updates).toEqual([['clinic_members', { display_name: 'Dr Priya' }, { clinic_id: 'c1', user_id: 'u1' }]]);
    cleanup();
    updates.length = 0;
    addServices.mockClear();
    await create();
    expect(updates).toEqual([]);
  });

  it('a clinic added later does not rename an account that has a name', async () => {
    account = { full_name: 'Dr Priya', display_name: 'Priya S' };
    await create({ variant: 'dialog' });
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe('CreateClinicForm after a lost answer', () => {
  const row = { id: 'c-first', name: 'Apex Physio', invoice_prefix: 'AP', fy_start_month: 4, updated_at: '2026-11-13T00:00:00Z' };
  const lost = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };

  it('uses the clinic the first try made instead of making a second one', async () => {
    rpc.mockResolvedValueOnce(lost);
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(nextAddressBtn()).toBeEnabled());
    onServer = [row];
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(therapistPut).toHaveBeenCalledWith(expect.objectContaining({ clinicId: 'c-first' })));
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('asks again when the first try made nothing, and never takes a clinic they already had', async () => {
    listClinics.mockResolvedValue([row]);
    rpc.mockResolvedValueOnce(lost);
    render(<CreateClinicForm onSuccess={vi.fn()} />);
    await toServices();
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(nextAddressBtn()).toBeEnabled());
    onServer = [row];
    fireEvent.click(nextAddressBtn());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  });
});
