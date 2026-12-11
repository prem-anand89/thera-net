// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
vi.mock('@/services', () => ({
  reportService: { monthly: (c: string, m: unknown, d?: Department) => monthly(c, m, d), toCsv: () => '' },
  dashboardService: { monthlyCollection: async () => collection },
  settlementService: { listPayments: async () => [] },
}));

import { PartnerSettlementPanel } from './PartnerSettlement';

afterEach(cleanup);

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
});
