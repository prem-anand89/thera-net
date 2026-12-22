// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clinicToday } from '@/domain/clinicRegion';
import type { Department } from '@/domain/departments';

// useLiveQuery stand-in: run the query once per deps change.
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T, deps: unknown[] = []) => {
    const [value, setValue] = useState<T | undefined>(undefined);
    useEffect(() => {
      let live = true;
      void Promise.resolve(fn()).then((v) => live && setValue(v));
      return () => {
        live = false;
      };
    }, deps); // eslint-disable-line react-hooks/exhaustive-deps
    return value;
  },
}));

const department: Department = 'clinic';
vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({ department, departments: ['clinic', 'home'], canSwitch: true, setDepartment: () => undefined }),
}));

const clinic = {
  id: 'c1',
  name: 'Beyond Mechanics',
  invoicePrefix: 'BM',
  fyStartMonth: 4,
  hasPartner: true,
  partnerCollects: false,
  partnerHospitalName: 'Holistic',
  clinicSplitPct: 80,
  taxPct: 0,
  tdsBasis: 'gross_bill',
  careLocations: ['clinic', 'home'],
  placeSplits: { home: { mode: 'keep_all' } },
};
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: false }) }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a> }));

const total = (bill: number, partner: number) => ({
  rows: [],
  total: {
    therapistId: 'total', therapistName: 'Total', billPaise: bill, clinicSharePaise: bill - partner, tdsPaise: 0,
    postTaxPaise: bill - partner, partnerSharePaise: partner, adjustmentPaise: 0, sharedPaise: 0,
    netClinicSharePaise: bill - partner, netPostTaxPaise: bill - partner, visitCount: 1, patientsTreated: 1,
    assistedVisitCount: 0, billedSessionCount: 1, uniquePatients: 1,
  },
});
const monthly = vi.fn(async (_c: string, _m: unknown, d?: Department) =>
  d === 'clinic' ? total(100000, 20000) : d === 'home' ? total(50000, 0) : total(150000, 20000)
);
const collection = { settlementVisits: [], partnerCollectedPaise: 0, partnerCollectedVisitCount: 0 };
let payments: { id: string; amountReceivedPaise: number; receivedDate: string | null; notes: string | null }[] = [];
const deletePayment = vi.fn(async (_id: string) => undefined);
let earlierRows: { year: number; month: number; duePaise: number; clinicPays: boolean; receivedPaise: number; openPaise: number }[] = [];
const confirmAnswer = { value: true };
vi.mock('@/lib/notify', () => ({ askConfirm: async () => confirmAnswer.value }));
vi.mock('@/services', () => ({
  payoutsYearService: { partnerYear: async () => earlierRows },
  reportService: { monthly: (c: string, m: unknown, d?: Department) => monthly(c, m, d), toCsv: () => '' },
  dashboardService: { monthlyCollection: async () => collection },
  settlementService: { listPayments: async () => payments, deletePayment: (id: string) => deletePayment(id) },
}));

import { PartnerSettlementPanel } from './PartnerSettlement';

afterEach(() => {
  cleanup();
  payments = [];
  earlierRows = [];
  confirmAnswer.value = true;
  deletePayment.mockClear();
});

describe('Payouts: partner settlement across places', () => {
  it('settles the whole month and lists each place with its cut', async () => {
    render(<PartnerSettlementPanel month={{ year: 2026, month: 11 }} />);
    const line = await screen.findByTestId('settlement-by-place');
    expect(line.textContent).toContain('OP');
    expect(line.textContent).toContain('20% contractual cut');
    expect(line.textContent).toContain('Home');
    expect(line.textContent).toContain('Clinic keeps 100%');
    // The settlement reads every place (no department), not only the OP view's report.
    await waitFor(() => expect(monthly).toHaveBeenCalledWith('c1', expect.anything(), undefined));
  });

  it('"Pay the balance" opens the form with the open amount and today\'s date', async () => {
    render(<PartnerSettlementPanel month={{ year: 2026, month: 11 }} />);
    fireEvent.click(await screen.findByRole('button', { name: /Pay the balance/ }));
    const date = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(date.value).toBe(clinicToday(clinic as never));
    expect((screen.getByLabelText('Amount paid') as HTMLInputElement).value).toContain('200');
  });

  it('shows no balance button once the month is fully paid', async () => {
    payments = [{ id: 'p1', amountReceivedPaise: 20000, receivedDate: null, notes: null }];
    render(<PartnerSettlementPanel month={{ year: 2026, month: 11 }} />);
    await screen.findByText(/Total paid to/);
    expect(screen.queryByRole('button', { name: /Pay the balance/ })).toBeNull();
  });

  it('asks before removing a payment, and removes nothing when the answer is no', async () => {
    payments = [{ id: 'p1', amountReceivedPaise: 5000, receivedDate: null, notes: null }];
    confirmAnswer.value = false;
    render(<PartnerSettlementPanel month={{ year: 2026, month: 11 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(deletePayment).not.toHaveBeenCalled();
    confirmAnswer.value = true;
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletePayment).toHaveBeenCalledWith('p1'));
  });

  it('lists earlier months that still have a balance, and opens one', async () => {
    earlierRows = [{ year: 2026, month: 10, duePaise: 30000, clinicPays: true, receivedPaise: 10000, openPaise: 20000 }];
    const onOpen = vi.fn();
    render(
      <PartnerSettlementPanel
        month={{ year: 2026, month: 11 }}
        earlierMonths={[{ year: 2026, month: 10 }]}
        onOpenMonth={onOpen}
      />
    );
    const list = await screen.findByTestId('settlement-earlier');
    expect(list.textContent).toContain('October 2026');
    expect(list.textContent).toContain('still to pay');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, month: 10 }));
  });
});
