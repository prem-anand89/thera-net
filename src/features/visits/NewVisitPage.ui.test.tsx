// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clinicToday } from '@/domain/clinicRegion';
import type { CatalogItem, Patient, Therapist, TreatmentItem, Visit } from '@/domain/types';

vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({
    department: 'clinic',
    departments: ['clinic'],
    canSwitch: false,
    setDepartment: vi.fn(),
  }),
}));

const mockClinic = {
  id: 'c1',
  name: 'Physio Clinic',
  clinicType: 'group',
  enableTherapistSplit: true,
  careLocations: ['clinic'],
  offers_clinic_visits: true,
  offers_home_visits: false,
  offers_inpatient_care: false,
};

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic,
  useSetClinic: () => vi.fn(),
}));

let mockRole: 'admin' | 'front_desk' = 'admin';
let mockCanWriteNotes = true;
vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canBill: true,
    canCollectPayment: true,
    role: mockRole,
    isAdmin: mockRole === 'admin',
    canViewClinicalNotes: mockCanWriteNotes,
    therapistId: 't1',
  }),
}));

vi.mock('@/app/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1' } } }),
}));

let mockPlan: Record<string, unknown> = {};
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => mockPlan,
}));

let searchParams: Record<string, string> = {};
let mockTherapists: Therapist[] = [];
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <a className={className}>{children}</a>
    ),
    useNavigate: () => vi.fn(),
    useSearch: () => searchParams,
    useBlocker: () => ({ proceed: vi.fn(), reset: vi.fn(), status: 'unblocked' }),
  };
});

const allTherapists: Therapist[] = [
  { id: 't1', clinicId: 'c1', name: 'Dr Prem', active: true, color: '#0f766e', careLocations: null, updatedAt: '2026-01-01' } as Therapist,
  { id: 't2', clinicId: 'c1', name: 'Dr Sneha', active: true, color: '#2563eb', careLocations: null, updatedAt: '2026-01-01' } as Therapist,
];

const mockPatient: Patient = {
  id: 'p1',
  clinicId: 'c1',
  name: 'Anita Roy',
  phone: '9876543210',
  mrno: '101',
  mrnoSource: 'auto',
  age: 30,
  sex: 'female',
  primaryCondition: 'Knee pain',
  updatedAt: '2026-01-01',
} as unknown as Patient;

const mockCatalog: CatalogItem[] = [
  {
    id: 's1',
    clinicId: 'c1',
    category: 'Services',
    name: 'Exercise Therapy',
    sessionCount: 1,
    basePricePaise: 100000,
    active: true,
    updatedAt: '2026-01-01',
  } as CatalogItem,
  {
    id: 's2',
    clinicId: 'c1',
    category: 'Services',
    name: 'Dry Needling',
    sessionCount: 1,
    basePricePaise: 50000,
    active: true,
    updatedAt: '2026-01-01',
  } as CatalogItem,
];

let mockNotes: unknown[] = [];
const mockTreatments: TreatmentItem[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((letter, i) => ({
  id: `tr-${i + 1}`,
  clinicId: 'c1',
  name: `Treatment ${letter}`,
  active: true,
  sortOrder: i,
  updatedAt: '2026-01-01',
})) as TreatmentItem[];

const lastVisit: Visit = {
  id: 'v-prev',
  clinicId: 'c1',
  patientId: 'p1',
  therapistId: 't1',
  visitDate: '2026-10-01',
  condition: 'Knee pain',
  treatmentNotes: '',
  treatmentIds: ['tr-1', 'tr-2'],
  billPaise: 100000,
  catalogPricePaise: 100000,
  discountPaise: 0,
  location: 'clinic',
  deleted: false,
  updatedAt: '2026-10-01T10:00:00Z',
} as unknown as Visit;

const secondPatient = { ...mockPatient, id: 'p2', name: 'Bala Iyer', mrno: '102', primaryCondition: null } as unknown as Patient;
let mockFound: Patient[] = [mockPatient];
let mockVisits: Visit[] = [lastVisit];
let mockEpisodes: unknown[] = [];
const createVisitMock = vi.fn().mockResolvedValue({ id: 'v-new', billPaise: 100000 });
let mockAppointments: unknown[] = [];
const linkAppointmentMock = vi.fn().mockResolvedValue(undefined);
const logPaymentMock = vi.fn().mockResolvedValue({});
const applyAdvanceMock = vi.fn().mockResolvedValue(undefined);
let openAdvances: unknown[] = [];
const updatePatientMock = vi.fn().mockResolvedValue({});

vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => mockTherapists },
    patients: {
      search: () => mockFound,
      get: (id: string) => (id === 'p1' ? mockPatient : undefined),
      list: () => [mockPatient],
    },
    catalog: { list: () => mockCatalog },
    treatmentCatalog: { list: () => mockTreatments },
    visits: {
      list: () => mockVisits,
      get: (id: string) => mockVisits.find((v) => v.id === id),
      listByPackageGroup: () => [],
    },
    admissions: {
      get: () => undefined,
      listOpen: () => [],
    },
    payments: {
      list: () => [],
      listByVisit: () => [],
    },
    invoicePayments: { list: () => [] },
    consultationNotes: { listByPatient: () => mockNotes },
    patientModuleEnrollments: { listByPatient: () => mockEpisodes },
    invoices: { get: () => undefined },
    appointments: {
      listByClinic: () => mockAppointments,
    },
    visitItems: {
      listByVisitIds: () => [],
    },
    visitCredits: {
      listByVisitIds: () => [],
    },
  },
  visitService: {
    create: (...args: unknown[]) => createVisitMock(...args),
  },
  patientService: {
    update: (...args: unknown[]) => updatePatientMock(...args),
  },
  directPaymentService: { save: vi.fn(), logPayment: (...args: unknown[]) => logPaymentMock(...args) },
  dashboardService: {
    treatmentUsageCounts: () => [],
    serviceUsageCounts: () => [],
    recentVisits: () => [],
  },
  feedbackService: { requestFeedback: vi.fn() },
  bookingService: { markArrived: vi.fn(), linkAppointmentVisit: (...args: unknown[]) => linkAppointmentMock(...args) },
  consultationNoteService: { linkAppointmentNotesToVisit: vi.fn().mockResolvedValue(undefined) },
  advanceService: {
    openAdvancesWithBalance: () => Promise.resolve(openAdvances),
    applyAdvance: (...args: unknown[]) => applyAdvanceMock(...args),
  },
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(query: () => Promise<T> | T, deps: unknown[] = [], initial?: T) => {
      const [value, setValue] = React.useState<T | undefined>(() => {
        try {
          const res = query();
          if (res instanceof Promise) return initial;
          return res;
        } catch {
          return initial;
        }
      });
      React.useEffect(() => {
        let live = true;
        void Promise.resolve(query()).then((v) => {
          if (live) setValue(v);
        });
        return () => {
          live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return value !== undefined ? value : initial;
    },
  };
});

import { NewVisitPage } from './NewVisitPage';

beforeEach(() => {
  mockTherapists = allTherapists;
  mockPlan = {};
  mockRole = 'admin';
  mockCanWriteNotes = true;
  mockFound = [mockPatient];
  mockVisits = [lastVisit];
  mockEpisodes = [];
  delete (mockClinic as { clinicalDocsEnabled?: boolean }).clinicalDocsEnabled;
  searchParams = {};
  mockNotes = [];
  createVisitMock.mockClear();
  logPaymentMock.mockClear();
  mockAppointments = [];
  linkAppointmentMock.mockClear();
  applyAdvanceMock.mockReset().mockResolvedValue(undefined);
  openAdvances = [];
  updatePatientMock.mockClear();
});

afterEach(() => {
  cleanup();
});

async function selectPatient() {
  fireEvent.change(screen.getByPlaceholderText('Search ID, name or phone…'), { target: { value: 'Anita' } });
  const opt = await screen.findByText('Anita Roy');
  fireEvent.click(opt);
}

async function pickExerciseTherapy() {
  const combobox = screen.getByRole('combobox', { name: 'Service' });
  fireEvent.focus(combobox);
  fireEvent.mouseDown(screen.getByRole('option', { name: /Exercise Therapy/ }));
}

describe('NewVisitPage — who treated the patient', () => {
  const therapistButton = () => screen.getByRole('button', { name: /^Therapist/ });

  it("a clinic's only active therapist is chosen before a patient is, whoever is logging", () => {
    mockRole = 'front_desk';
    const [first, second] = allTherapists;
    mockTherapists = [{ ...first, userId: null }, { ...second, active: false }];
    render(<NewVisitPage />);
    expect(therapistButton()).toHaveTextContent(first.name);
  });

  it('with two active therapists it still asks', () => {
    render(<NewVisitPage />);
    expect(therapistButton()).toHaveTextContent('Choose therapist');
  });
});

describe('NewVisitPage — Brief A (always-open Treatments + unified + Share)', () => {
  it('Treatments stays always open with no fold control, caps at 8 chips, and "↺ Same as last visit" ticks last visit treatments only', async () => {
    render(<NewVisitPage />);
    await selectPatient();

    // No fold controls ("Edit ▾" / "Done ▴").
    expect(screen.queryByRole('button', { name: /Edit ▾/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Done ▴/ })).toBeNull();

    // Visible treatment chips capped at 8 + "+ 2 more".
    expect(screen.getByRole('button', { name: 'Treatment A' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Treatment H' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Treatment I' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ 2 more' })).toBeInTheDocument();

    // "↺ Same as last visit" is shown and ticks Treatment A & B without adding services.
    const sameBtn = await screen.findByRole('button', { name: '↺ Same as last visit' });
    fireEvent.click(sameBtn);

    expect(screen.getByRole('button', { name: 'Treatment A' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Treatment B' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Treatment C' })).toHaveAttribute('aria-pressed', 'false');
    // Still no service chosen (Save disabled until a service is picked).
    expect(screen.getByRole('button', { name: 'Save visit' })).toBeDisabled();
  });

  it('saves visit line with assistingTherapistId when "Did this service" is picked', async () => {
    render(<NewVisitPage />);
    await selectPatient();

    const combobox = screen.getByRole('combobox', { name: 'Service' });
    fireEvent.focus(combobox);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Exercise Therapy/ }));

    fireEvent.click(screen.getByRole('button', { name: '+ Share' }));
    fireEvent.click(screen.getByRole('button', { name: 'Did this service' }));

    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));

    const payload = createVisitMock.mock.calls[0]![0] as {
      lines: Array<{
        serviceCatalogId: string;
        assistingTherapistId: string | null;
        sessionShare?: { therapistId: string; pct: number } | null;
      }>;
    };
    expect(payload.lines).toHaveLength(1);
    expect(payload.lines[0]!.serviceCatalogId).toBe('s1');
    expect(payload.lines[0]!.assistingTherapistId).toBe('t2');
    expect(payload.lines[0]!.sessionShare ?? null).toBeNull();
  });

  it('saves visit line with sessionShare when 30% is picked', async () => {
    render(<NewVisitPage />);
    await selectPatient();

    const combobox = screen.getByRole('combobox', { name: 'Service' });
    fireEvent.focus(combobox);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Exercise Therapy/ }));

    fireEvent.click(screen.getByRole('button', { name: '+ Share' }));
    fireEvent.click(screen.getByRole('button', { name: '30%' }));

    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));

    const payload = createVisitMock.mock.calls[0]![0] as {
      lines: Array<{
        serviceCatalogId: string;
        assistingTherapistId: string | null;
        sessionShare?: { therapistId: string; pct: number } | null;
      }>;
    };
    expect(payload.lines).toHaveLength(1);
    expect(payload.lines[0]!.serviceCatalogId).toBe('s1');
    expect(payload.lines[0]!.assistingTherapistId).toBeNull();
    expect(payload.lines[0]!.sessionShare).toEqual({ therapistId: 't2', pct: 30 });
  });

  it('offers to update the patient condition when visit condition differs, and updates only on click', async () => {
    render(<NewVisitPage />);
    // No prompt before a patient is selected.
    expect(screen.queryByTestId('update-patient-condition-prompt')).toBeNull();

    await selectPatient();
    // Condition starts as "Knee pain" (matches patient.primaryCondition) → no prompt.
    expect(screen.queryByTestId('update-patient-condition-prompt')).toBeNull();

    // Open "+ Other" condition input and type a different condition.
    fireEvent.click(screen.getByRole('button', { name: '+ Other' }));
    const condInput = screen.getByPlaceholderText('Condition for this visit…');
    fireEvent.change(condInput, { target: { value: 'Shoulder pain' } });

    const prompt = screen.getByTestId('update-patient-condition-prompt');
    expect(prompt).toHaveTextContent('Update Anita\'s condition to “Shoulder pain”?');
    expect(updatePatientMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, update' }));
    await waitFor(() =>
      expect(updatePatientMock).toHaveBeenCalledWith('p1', { primaryCondition: 'Shoulder pain' })
    );
    expect(await screen.findByTestId('patient-condition-updated')).toHaveTextContent("Patient's condition updated");
  });
});

describe('NewVisitPage — times done and repeat on other dates', () => {
  it('a row done twice saves two identical lines and doubles the bill', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();

    expect(screen.getByTestId('row-quantity')).toHaveTextContent('×1');
    fireEvent.click(screen.getByTestId('row-quantity'));
    fireEvent.click(screen.getByRole('button', { name: 'More Exercise Therapy' }));
    expect(screen.getByTestId('row-quantity')).toHaveTextContent('×2');
    // Escape folds the stepper back into the chip, which keeps the count.
    fireEvent.keyDown(screen.getByRole('button', { name: 'More Exercise Therapy' }), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'More Exercise Therapy' })).toBeNull();
    expect(screen.getByTestId('row-quantity')).toHaveTextContent('×2');

    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
    const payload = createVisitMock.mock.calls[0]![0] as { lines: Array<{ serviceCatalogId: string }> };
    expect(payload.lines.map((l) => l.serviceCatalogId)).toEqual(['s1', 's1']);
  });

  const amounts = () => screen.getAllByLabelText(/^Amount \d/).map((e) => (e as HTMLInputElement).value);

  it('splits one collection across methods, filling the rest in', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(await screen.findByRole('button', { name: 'Split between methods' }));
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '300' } });
    const [, rest] = amounts();
    expect(Number(rest)).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Method 1'), { target: { value: 'cash' } });
    fireEvent.change(screen.getByLabelText('Method 2'), { target: { value: 'upi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(logPaymentMock).toHaveBeenCalledTimes(2));
    expect(logPaymentMock.mock.calls.map((c) => [c[2], c[3]])).toEqual([[30000, 'cash'], [Number(rest) * 100, 'upi']]);
  });

  it('records a part payment and leaves the rest due; more than the bill is refused', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(await screen.findByRole('button', { name: 'Part paid' }));
    // Nothing typed yet: not saved as a visit with no payment by accident.
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    expect(createVisitMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Received now'), { target: { value: '999999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    expect(createVisitMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Received now'), { target: { value: '300' } });
    // One box only: the rest is never filled in as a second payment.
    expect(screen.queryByLabelText('Amount 2')).toBeNull();
    expect(screen.getByTestId('split-payment')).toHaveTextContent('stays due');
    expect(screen.getByTestId('visit-save-bar')).toHaveTextContent(/₹[1-9][\d,]* due/);
    fireEvent.change(screen.getByLabelText('Note about the rest'), { target: { value: ' will pay Monday ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(logPaymentMock).toHaveBeenCalledTimes(1));
    expect(logPaymentMock.mock.calls[0][2]).toBe(30000);
    expect(createVisitMock.mock.calls[0]![0]).toMatchObject({ pendingPaymentNote: 'will pay Monday' });
  });

  it('a part payment in two methods records only what was typed', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(await screen.findByRole('button', { name: 'Part paid' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add another method' }));
    fireEvent.change(screen.getByLabelText('Received now'), { target: { value: '100' } });
    expect(screen.getByLabelText('Amount 2')).toHaveValue(null);
    fireEvent.change(screen.getByLabelText('Amount 2'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(logPaymentMock).toHaveBeenCalledTimes(2));
    expect(logPaymentMock.mock.calls.map((c) => c[2])).toEqual([10000, 5000]);
  });

  it('"Paid in full" refuses amounts that fall short of the bill, and points to Part paid', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(await screen.findByRole('button', { name: 'Split between methods' }));
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove payment 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    expect(await screen.findByText(/Choose "Part paid" to leave/)).toBeInTheDocument();
    expect(createVisitMock).not.toHaveBeenCalled();
  });

  it("starts the treatments from today's session note, and clears only those", async () => {
    Object.assign(mockClinic, { clinicalDocsEnabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    mockNotes = [{ id: 'n1', visitId: null, updatedAt: new Date().toISOString(), assessmentPayload: { kind: 'session', intervention: { treatments: [mockTreatments[1].name] } } }];
    render(<NewVisitPage />);
    await selectPatient();
    expect(await screen.findByText(/Filled in from today's session note/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: mockTreatments[1].name })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: mockTreatments[2].name }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: mockTreatments[1].name })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: mockTreatments[2].name })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/Filled in from/)).toBeNull();
  });

  it('"Pay later" records nothing, shows the whole bill as due and keeps the note', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    expect(screen.getByTestId('visit-save-bar')).toHaveTextContent(/Paid · /);
    fireEvent.click(await screen.findByRole('button', { name: 'Pay later' }));
    expect(screen.getByTestId('visit-save-bar')).toHaveTextContent('Pay later');
    fireEvent.change(screen.getByPlaceholderText(/will pay next Monday/), { target: { value: 'Friday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
    expect(createVisitMock.mock.calls[0]![0]).toMatchObject({ pendingPaymentNote: 'Friday' });
    expect(logPaymentMock).not.toHaveBeenCalled();
  });

  it('an advance that falls short is used up, with the rest offered to another method', async () => {
    openAdvances = [{ advance: { id: 'adv', receivedDate: '2026-10-01' }, remainingPaise: 20000 }];
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    await waitFor(() => expect(screen.getByTestId('advance-line')).toHaveTextContent('₹200 advance on file · ₹0 left after this visit'));
    fireEvent.click(screen.getByRole('button', { name: 'Split between methods' }));
    const [advance, rest] = amounts();
    expect(advance).toBe('200');
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(logPaymentMock).toHaveBeenCalledTimes(1));
    expect(applyAdvanceMock.mock.calls[0][3]).toBe(20000);
    expect(logPaymentMock.mock.calls[0][2]).toBe(Number(rest) * 100);
  });

  /** A day of the month on show (always last month here, so every day is in the past). */
  function day(n: number) {
    return [...screen.getByTestId('repeat-calendar').querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith(`${n} `)
    )!;
  }
  function openLastMonth() {
    fireEvent.click(screen.getByRole('button', { name: '+ Log on other dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  }
  function dragAcross(from: number, to: number) {
    fireEvent.pointerDown(day(from));
    for (let n = from + 1; n <= to; n += 1) fireEvent.pointerEnter(day(n));
    fireEvent.pointerUp(window);
  }
  const total = () => screen.getByTestId('repeat-total').textContent;

  it('repeats the whole visit on days dragged across, one visit per day', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    openLastMonth();

    dragAcross(3, 7);
    expect(total()).toMatch(/^6 visits/);
    // A tap on a chosen day takes it off.
    fireEvent.click(day(5));
    expect(total()).toMatch(/^5 visits/);
    expect(screen.queryByTestId('repeat-day-panel')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('repeat-summary')).toHaveTextContent('Also on 4 other days');
    fireEvent.click(screen.getByRole('button', { name: 'Save 5 visits' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(5));
    const dates = createVisitMock.mock.calls.map((c) => (c[0] as { visitDate: string }).visitDate);
    expect(new Set(dates).size).toBe(5);
    for (const call of createVisitMock.mock.calls) {
      expect((call[0] as { lines: unknown[] }).lines).toHaveLength(1);
    }
  });

  it('an advance that runs out over repeated days says so before and after saving', async () => {
    let left = 20000;
    const onFile = () => (left > 0 ? [{ advance: { id: 'adv', receivedDate: '2026-10-01' }, remainingPaise: left }] : []);
    openAdvances = onFile();
    applyAdvanceMock.mockImplementation(async (...args: unknown[]) => {
      left -= args[3] as number;
      openAdvances = onFile();
    });
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    await screen.findByTestId('advance-line');
    fireEvent.click(screen.getByRole('button', { name: 'Split between methods' }));
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '150' } });
    openLastMonth();
    dragAcross(3, 3);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('advance-line')).toHaveTextContent('₹0 left after these 2 visits · ₹100 still due after save');
    expect(screen.getByTestId('repeat-payment-note')).toHaveTextContent('the same amounts for each');
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 visits' }));
    const result = await screen.findByTestId('repeat-result');
    expect(applyAdvanceMock.mock.calls.map((c) => c[3])).toEqual([15000, 5000]);
    expect(result).toHaveTextContent('1 visit was not paid as entered');
    expect(result).toHaveTextContent(/Not collected: ₹100 for 03/);
  });

  it('a drag starting on a chosen day takes the days off; the weekday chips filter a drag', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    openLastMonth();

    // Leave Sundays out, then drag a whole fortnight: 12 days, not 14.
    fireEvent.click(screen.getByRole('button', { name: 'Sun' }));
    dragAcross(1, 14);
    expect(total()).toMatch(/^13 visits/);
    // Every other day (Sundays back in), from day 15 to 19: 15, 17 and 19.
    fireEvent.click(screen.getByRole('button', { name: 'Sun' }));
    fireEvent.click(screen.getByRole('button', { name: 'Every other day' }));
    dragAcross(15, 19);
    expect(total()).toMatch(/^16 visits/);
    // Starting on a chosen day takes days off.
    fireEvent.click(screen.getByRole('button', { name: 'Every other day' }));
    dragAcross(15, 19);
    expect(total()).toMatch(/^13 visits/);
  });

  it('a day opens with the visit\'s own treatments in Change a day, so one tap edits instead of replacing', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Treatment A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Treatment B' }));
    openLastMonth();
    dragAcross(3, 4);

    fireEvent.click(screen.getByRole('button', { name: 'Change a day' }));
    fireEvent.click(day(3));
    expect(total()).toMatch(/^3 visits/); // Change a day never adds or takes off
    const panel = screen.getByTestId('repeat-day-panel');
    const chip = (name: string) => [...panel.querySelectorAll('button')].find((b) => b.textContent === name)!;
    expect(chip('Treatment A')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Treatment B')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Treatment C'));
    expect(chip('Treatment A')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Treatment C')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('NewVisitPage — note buttons after saving', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const save = async () => {
    Object.assign(mockClinic, { clinicalDocsEnabled: true });
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    // Both tests have a visit of today on file.
    fireEvent.click(await screen.findByRole('button', { name: 'Save a second visit' }));
    await screen.findByText('Visit logged');
  };

  it('front desk, who cannot write notes, is offered none', async () => {
    mockRole = 'front_desk';
    mockCanWriteNotes = false;
    mockVisits = [{ ...lastVisit, visitDate: daysAgo(0) }]; // names the therapist, and today is still their first day
    await save();
    expect(screen.queryByText('Quick note')).toBeNull();
    expect(screen.queryByText(/clinical note|session note|^Add note$|^Assessment$/i)).toBeNull();
  });

  it("asks for the note by the patient's own review schedule", async () => {
    mockVisits = [
      { ...lastVisit, id: 'v1', visitDate: daysAgo(8) },
      { ...lastVisit, id: 'v2', visitDate: daysAgo(4) },
      { ...lastVisit, id: 'v-new', visitDate: daysAgo(0), clinicalStatus: 'pending' } as Visit,
    ];
    await save();
    expect(screen.getByText('Add note')).toBeInTheDocument(); // the standard schedule is not due yet: a quiet tile
    cleanup();
    mockEpisodes = [{ status: 'active', progressEvery: { visits: 3, days: null } }];
    await save();
    expect(await screen.findByText('Add session note')).toBeInTheDocument();
  });
});

describe('NewVisitPage — front desk does not see Treatments', () => {
  it('shows a prefilled condition but keeps the Treatments card behind a button', async () => {
    mockRole = 'front_desk';
    render(<NewVisitPage />);
    await selectPatient();

    // The condition copied from the patient's file is visible, so it is never saved unseen...
    expect(screen.getByText('Condition (this visit)')).toBeInTheDocument();
    // ...but the Treatments card is not shown until reception asks for it.
    expect(screen.queryByRole('button', { name: 'Treatment A' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Add treatments (optional)' }));
    expect(await screen.findByRole('button', { name: 'Treatment A' })).toBeInTheDocument();
  });
});

describe('NewVisitPage — front desk is asked for the condition when none is on file', () => {
  it('shows the Condition field, without a button to open it first', () => {
    mockRole = 'front_desk';
    render(<NewVisitPage />);
    expect(screen.getByPlaceholderText('e.g. Knee Pain')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Treatment A' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ Add treatments (optional)' })).toBeInTheDocument();
  });
});

describe('NewVisitPage — the monthly visit limit', () => {
  const starter = (visitsThisMonth: number) => ({ tier: 'lite', enforcementEnabled: true, planPending: false, visitCapPerMonth: 50, visitsThisMonth });

  it('past the limit a visit still saves, with a notice', async () => {
    mockPlan = starter(69);
    render(<NewVisitPage />);
    expect(screen.getByText(/You can log 1 more until/)).toBeInTheDocument();
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
  });

  it('with the extra visits used too, says so instead of showing the form', () => {
    mockPlan = starter(70);
    render(<NewVisitPage />);
    expect(screen.getByRole('heading', { name: 'This month’s visits are used up' })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search ID, name or phone…')).toBeNull();
    expect(screen.getByRole('button', { name: 'See plans' })).toBeInTheDocument();
  });

  it('a form already started stays, and its Save says why', async () => {
    mockPlan = starter(69);
    const { rerender } = render(<NewVisitPage />);
    fireEvent.pointerDown(screen.getByPlaceholderText('Search ID, name or phone…'));
    await selectPatient();
    await pickExerciseTherapy();
    mockPlan = starter(70);
    rerender(<NewVisitPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    expect(await screen.findByText(/No more visits can be saved this month on your plan. Nothing you entered is lost/)).toBeInTheDocument();
    expect(createVisitMock).not.toHaveBeenCalled();
  });
});

describe('NewVisitPage — repeating a package session', () => {
  it('“Log” on a package visit offers its next session, not the package again', async () => {
    mockCatalog.push({ id: 'pk', clinicId: 'c1', category: 'Services', name: 'Three Day Package', sessionCount: 3, basePricePaise: 540000, active: true, updatedAt: '2026-01-01' } as CatalogItem);
    mockVisits = [{ ...lastVisit, id: 'v-pk', serviceCatalogId: 'pk', packageGroupId: 'g1', packageTotal: 3, catalogPricePaise: 540000, actualBillPaise: 540000 } as Visit];
    searchParams = { repeatVisitId: 'v-pk' };
    try {
      render(<NewVisitPage />);
      expect(await screen.findByText(/Package session 2 of 3/)).toBeInTheDocument();
      expect(screen.queryByText(/This row starts a new one/)).toBeNull();
    } finally {
      mockCatalog.pop();
    }
  });

  it('knows the package size when the first session row does not carry it', async () => {
    mockCatalog.push({ id: 'pk', clinicId: 'c1', category: 'Services', name: 'Three Day Package', sessionCount: 3, basePricePaise: 540000, active: true, updatedAt: '2026-01-01' } as CatalogItem);
    const session = { ...lastVisit, serviceCatalogId: 'pk', packageGroupId: 'g1', catalogPricePaise: 540000 };
    mockVisits = [
      { ...session, id: 'v-pk1', packageTotal: null, actualBillPaise: 540000 } as unknown as Visit,
      { ...session, id: 'v-pk2', packageTotal: 3, actualBillPaise: 0 } as Visit,
    ];
    searchParams = { repeatVisitId: 'v-pk1' };
    try {
      render(<NewVisitPage />);
      expect(await screen.findByText(/Package session 3 of 3/)).toBeInTheDocument();
    } finally {
      mockCatalog.pop();
    }
  });
});

describe('NewVisitPage — changing the patient', () => {
  const notesBox = () => screen.getByPlaceholderText('Anything not in the list…') as HTMLTextAreaElement;
  async function pickSecond() {
    mockFound = [secondPatient];
    fireEvent.change(await screen.findByPlaceholderText('Search ID, name or phone…'), { target: { value: 'Bala' } });
    fireEvent.click(await screen.findByText('Bala Iyer'));
  }

  it("never saves the first patient's condition, notes or treatments on the second", async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Treatment C' }));
    fireEvent.change(notesBox(), { target: { value: 'Swelling after stairs' } });

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    const ask = await screen.findByRole('dialog', { name: 'Change patient?' });
    expect(ask).toHaveTextContent('Anita Roy');
    fireEvent.click(screen.getByRole('button', { name: 'Clear and change' }));
    await pickSecond();

    expect(notesBox().value).toBe('');
    expect(screen.getByRole('button', { name: 'Treatment C' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /^Therapist/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Dr Prem/ }));
    fireEvent.click(screen.getByText('+ Exercise Therapy'));
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
    const saved = createVisitMock.mock.calls[0][0] as { patientId: string; condition?: string | null; treatmentNotes?: string | null; treatmentIds?: string[] };
    expect(saved.patientId).toBe('p2');
    expect(saved.condition || null).toBeNull();
    expect(saved.treatmentNotes || null).toBeNull();
    expect(saved.treatmentIds ?? []).toEqual([]);
  });

  it('keeps everything when the answer is Keep this patient', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    fireEvent.change(notesBox(), { target: { value: 'Swelling after stairs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep this patient' }));
    expect(notesBox().value).toBe('Swelling after stairs');
    expect(screen.getByText('Anita Roy')).toBeInTheDocument();
  });

  it('changes at once, without asking, when only the condition on file had been filled in', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(await screen.findByPlaceholderText('Search ID, name or phone…')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Change patient?' })).toBeNull();
  });
});

describe('NewVisitPage — a visit already logged that day', () => {
  const day = clinicToday(mockClinic as never);
  const logged = { ...lastVisit, id: 'v-desk', visitDate: day } as Visit;
  const fill = async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
  };

  it('Save asks first, and saves once after "Save a second visit"', async () => {
    mockVisits = [logged, lastVisit];
    await fill();
    const dialog = await screen.findByRole('dialog', { name: 'Already logged' });
    expect(dialog).toHaveTextContent('Anita Roy already has a visit logged today by Dr Prem.');
    expect(createVisitMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save a second visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
  });

  it('does not ask again once the banner was answered', async () => {
    mockVisits = [logged, lastVisit];
    render(<NewVisitPage />);
    await selectPatient();
    fireEvent.click(await screen.findByRole('button', { name: 'This is a second visit' }));
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
  });

  it('closing the question saves nothing; a visit on another day is no reason to ask', async () => {
    mockVisits = [logged, lastVisit];
    await fill();
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Already logged' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Already logged' })).not.toBeInTheDocument());
    expect(createVisitMock).not.toHaveBeenCalled();
    cleanup();
    mockVisits = [lastVisit];
    await fill();
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(1));
    expect(linkAppointmentMock).not.toHaveBeenCalled();
  });

  it("joins the patient's own appointment of the day when logged without it", async () => {
    mockAppointments = [{ id: 'a1', patientId: 'p1', therapistId: 't1', status: 'arrived', visitId: null, scheduledAt: new Date().toISOString(), location: 'clinic' }];
    await fill();
    await waitFor(() => expect(linkAppointmentMock).toHaveBeenCalledWith('a1', 'v-new', 'p1'));
  });
});
