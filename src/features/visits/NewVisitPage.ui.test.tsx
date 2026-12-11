// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canBill: true,
    canCollectPayment: true,
    role: 'admin',
    isAdmin: true,
    canViewClinicalNotes: true,
    therapistId: 't1',
  }),
}));

vi.mock('@/app/useSession', () => ({
  useSession: () => ({ session: { user: { id: 'u1' } } }),
}));

vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({ withinCap: true, maxMonthlyVisits: 100 }),
}));

let searchParams: Record<string, string> = {};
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

const mockTherapists: Therapist[] = [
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

const createVisitMock = vi.fn().mockResolvedValue({ id: 'v-new', billPaise: 100000 });
const updatePatientMock = vi.fn().mockResolvedValue({});

vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => mockTherapists },
    patients: {
      search: () => [mockPatient],
      get: (id: string) => (id === 'p1' ? mockPatient : undefined),
      list: () => [mockPatient],
    },
    catalog: { list: () => mockCatalog },
    treatmentCatalog: { list: () => mockTreatments },
    visits: {
      list: () => [lastVisit],
      get: () => undefined,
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
    invoices: { get: () => undefined },
    appointments: {
      listByClinic: () => [],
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
  directPaymentService: { save: vi.fn(), logPayment: vi.fn().mockResolvedValue({}) },
  dashboardService: {
    treatmentUsageCounts: () => [],
    serviceUsageCounts: () => [],
    recentVisits: () => [],
  },
  feedbackService: { requestFeedback: vi.fn() },
  bookingService: { markArrived: vi.fn() },
  consultationNoteService: { linkAppointmentNotesToVisit: vi.fn() },
  advanceService: {
    openAdvancesWithBalance: () => Promise.resolve([]),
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
  searchParams = {};
  createVisitMock.mockClear();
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
  async function pickExerciseTherapy() {
    const combobox = screen.getByRole('combobox', { name: 'Service' });
    fireEvent.focus(combobox);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Exercise Therapy/ }));
  }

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

  it('repeats the whole visit on a range of earlier days, one visit per ticked day', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();

    // The form is one line until days are chosen; they are picked in a sheet.
    fireEvent.click(screen.getByRole('button', { name: '+ Log on other dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    const total = () => screen.getByTestId('repeat-total').textContent;
    expect(total()).toMatch(/^8 visits/);

    // A tap on a chosen day takes it off.
    const calendar = screen.getByTestId('repeat-calendar');
    const logged = [...calendar.querySelectorAll('button')].filter((b) => /: logged$/.test(b.getAttribute('aria-label') ?? ''));
    expect(logged.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(logged[0]!);
    expect(total()).toMatch(/^7 visits/);
    expect(screen.queryByTestId('repeat-day-panel')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('repeat-summary')).toHaveTextContent('Also on 6 other days');
    expect(screen.getByRole('button', { name: 'Save 7 visits' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save 7 visits' }));
    await waitFor(() => expect(createVisitMock).toHaveBeenCalledTimes(7));
    const dates = createVisitMock.mock.calls.map((c) => (c[0] as { visitDate: string }).visitDate);
    expect(new Set(dates).size).toBe(7);
    for (const call of createVisitMock.mock.calls) {
      expect((call[0] as { lines: unknown[] }).lines).toHaveLength(1);
    }
  });

  it('a day opens with the visit\'s own treatments, so one tap edits instead of replacing', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: 'Treatment A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Treatment B' }));

    fireEvent.click(screen.getByRole('button', { name: '+ Log on other dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change a day' }));
    const calendar = screen.getByTestId('repeat-calendar');
    const first = [...calendar.querySelectorAll('button')].find((b) => /: logged$/.test(b.getAttribute('aria-label') ?? ''))!;
    fireEvent.click(first);

    const panel = screen.getByTestId('repeat-day-panel');
    const chip = (name: string) => [...panel.querySelectorAll('button')].find((b) => b.textContent === name)!;
    expect(chip('Treatment A')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Treatment B')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Treatment C'));
    expect(chip('Treatment A')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('Treatment C')).toHaveAttribute('aria-pressed', 'true');
  });

  it('in Pick days a tap takes a chosen day off and the next puts it back; Change a day never toggles', async () => {
    render(<NewVisitPage />);
    await selectPatient();
    await pickExerciseTherapy();
    fireEvent.click(screen.getByRole('button', { name: '+ Log on other dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    const total = () => screen.getByTestId('repeat-total').textContent;
    expect(total()).toMatch(/^8 visits/);

    const first = [...screen.getByTestId('repeat-calendar').querySelectorAll('button')].find((b) =>
      /: logged$/.test(b.getAttribute('aria-label') ?? '')
    )!;
    const label = first.getAttribute('aria-label')!.split(':')[0];
    const byLabel = () =>
      [...screen.getByTestId('repeat-calendar').querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') ?? '').startsWith(`${label}:`)
      )!;
    fireEvent.click(byLabel());
    expect(byLabel().getAttribute('aria-label')).toMatch(/not in the list$/);
    expect(total()).toMatch(/^7 visits/);
    fireEvent.click(byLabel());
    expect(byLabel().getAttribute('aria-label')).toMatch(/logged$/);
    expect(total()).toMatch(/^8 visits/);

    fireEvent.click(screen.getByRole('button', { name: 'Change a day' }));
    fireEvent.click(byLabel());
    expect(byLabel().getAttribute('aria-label')).toMatch(/logged$/);
    expect(screen.getByTestId('repeat-day-panel')).toBeInTheDocument();
    expect(total()).toMatch(/^8 visits/);
  });
});
