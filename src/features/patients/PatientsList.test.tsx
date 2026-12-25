// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientsList } from './PatientsPage';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="#test" className={className}>
      {children}
    </a>
  ),
}));

// Runs the query when the mocked repos answer at once; anything else (async, or a repo this test does not mock) is [].
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (q: () => unknown) => {
    try {
      const r = q();
      return r instanceof Promise ? [] : r;
    } catch {
      return [];
    }
  },
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({
    id: 'c1',
    name: 'Test Clinic',
    fyStartMonth: 4,
  }),
}));

const data = vi.hoisted(() => ({ patients: [] as unknown[], visits: [] as unknown[], payments: [] as unknown[] }));
const scopeMock = vi.hoisted(() => ({ clinicWide: false }));
vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({
    myTherapistId: 't1',
    isFrontDesk: false,
    isClinicWideView: scopeMock.clinicWide,
  }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canBill: true,
    isAdmin: true,
  }),
}));

vi.mock('@/services', () => ({
  repos: {
    referringSourceCatalog: { list: () => [] },
    visits: { list: () => data.visits },
    patients: { list: () => data.patients },
    therapists: { list: () => [{ id: 't1', name: 'Asha', active: true }, { id: 't2', name: 'Ravi', active: true }] },
    appointments: { listByClinic: () => [] },
    invoicePayments: { list: () => [] },
    payments: { list: () => data.payments },
  },
  patientService: {},
  feedbackService: {},
}));

afterEach(cleanup);

describe('Seen by filter', () => {
  it('is offered to admin and front desk, and choosing a therapist drops My patients', async () => {
    scopeMock.clinicWide = true;
    render(<PatientsList />);
    const select = await screen.findByRole('combobox', { name: 'Seen by' });
    fireEvent.click(screen.getByRole('button', { name: 'My patients' }));
    expect(screen.getByRole('button', { name: 'My patients' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(select, { target: { value: 't2' } });
    expect(screen.getByRole('button', { name: 'My patients' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    scopeMock.clinicWide = false;
  });

  it('is not shown to a therapist', async () => {
    scopeMock.clinicWide = false;
    render(<PatientsList />);
    await screen.findByRole('button', { name: 'All' });
    expect(screen.queryByRole('combobox', { name: 'Seen by' })).toBeNull();
  });
});

describe('Amount due', () => {
  it('counts only the rest of a part-paid visit', () => {
    data.patients = [{ id: 'p1', clinicId: 'c1', mrno: 'TN-1', name: 'Meera', phone: null }];
    data.visits = [
      { id: 'v1', patientId: 'p1', therapistId: 't1', visitDate: '2026-11-10', actualBillPaise: 700000, invoiceId: null, deleted: false },
    ];
    data.payments = [{ visitId: 'v1', amountPaise: 300000 }];
    render(<PatientsList />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Fiscal year' }), { target: { value: 'all' } });
    expect(screen.getAllByText('₹4,000 due').length).toBeGreaterThan(0);
    expect(screen.queryByText('₹7,000 due')).toBeNull();
    data.patients = [];
    data.visits = [];
    data.payments = [];
  });

  it('leaves out inpatient visits, as the profile does: the partner or the stay bill pays for them', () => {
    data.patients = [{ id: 'p1', clinicId: 'c1', mrno: 'TN-1', name: 'Meera', phone: null }];
    const visit = { patientId: 'p1', therapistId: 't1', visitDate: '2026-11-10', invoiceId: null, deleted: false };
    data.visits = [
      { ...visit, id: 'v1', actualBillPaise: 50000, location: 'clinic' },
      { ...visit, id: 'v2', actualBillPaise: 90000, location: 'ward', admissionId: 'a1' },
    ];
    render(<PatientsList />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Fiscal year' }), { target: { value: 'all' } });
    expect(screen.getAllByText('₹500 due').length).toBeGreaterThan(0);
    expect(screen.queryByText('₹1,400 due')).toBeNull();
    data.patients = [];
    data.visits = [];
  });
});

describe('PatientsList chips', () => {
  it('renders only "All" and "My patients" chips, with "Needs invoice" removed', () => {
    render(<PatientsList />);
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My patients' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /needs invoice/i })).not.toBeInTheDocument();
  });

  it('uses FY and Month dropdowns directly on the toolbar without duplicating period tabs or a Filters drawer', () => {
    render(<PatientsList />);
    expect(screen.queryByRole('group', { name: 'Patient period' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Filters/ })).not.toBeInTheDocument();

    const fySelect = screen.getByRole('combobox', { name: 'Fiscal year' });
    const monthSelect = screen.getByRole('combobox', { name: 'Period within fiscal year' });
    expect(fySelect).toBeInTheDocument();
    expect(monthSelect).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search patients' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ Add/i })).toBeInTheDocument();

    // Selecting "All time" hides the month selector cleanly
    fireEvent.change(fySelect, { target: { value: 'all' } });
    expect(screen.queryByRole('combobox', { name: 'Period within fiscal year' })).not.toBeInTheDocument();

    // Selecting "Custom range…" reveals From / To date pickers
    fireEvent.change(fySelect, { target: { value: 'custom' } });
    expect(screen.getByLabelText('From date')).toBeInTheDocument();
    expect(screen.getByLabelText('To date')).toBeInTheDocument();
  });
});
