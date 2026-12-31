// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const today = new Date();
const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const access = { departments: ['clinic', 'home', 'ward'], canCloseDay: true };
const day = {
  visits: [
    { id: 'v1', patientId: 'p1', location: 'clinic', adjustmentPaise: 0, therapistId: 't1' },
    { id: 'v2', patientId: 'p2', location: 'home', adjustmentPaise: 0, therapistId: 't1' },
  ],
  patients: [{ id: 'p1', name: 'Asha' }, { id: 'p2', name: 'Ravi' }, { id: 'p3', name: 'Meena' }],
  payments: [
    { id: 'a', visitId: 'v1', amountPaise: 100000, method: 'cash', receivedDate: iso },
    { id: 'b', visitId: 'v2', amountPaise: 50000, method: 'cash', receivedDate: iso },
    { id: 'c', visitId: 'v2', amountPaise: 30000, method: 'upi', receivedDate: iso },
  ],
  advances: [{ id: 'd', patientId: 'p3', department: 'ward', amountPaise: 20000, method: 'cash', receivedDate: iso }],
};
const closeCard = vi.fn((_p: object) => null);
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/services', () => ({ repos: {} }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c', name: 'Apex' }) }));
vi.mock('@/app/DepartmentContext', () => ({ useDepartment: () => ({ department: 'clinic', departments: access.departments }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canChangePayments: false, canCloseDay: access.canCloseDay }) }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn: () => unknown) => (fn.toString().includes('therapists') ? [{ id: 't1', name: 'Dr Rao' }] : day) }));
vi.mock('./CloseDayCard', () => ({ CloseDayCard: (p: object) => closeCard(p) }));
vi.mock('@/components/PaymentsSheet', () => ({ PaymentsSheet: () => null }));

import { DaybookPage } from './DaybookPage';

const rowOf = (name: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.startsWith(name))!).getAllByRole('cell').map((c) => c.textContent);

describe('DaybookPage places', () => {
  afterEach(() => {
    cleanup();
    access.departments = ['clinic', 'home', 'ward'];
    access.canCloseDay = true;
    closeCard.mockClear();
  });

  it('opens on the place in the top bar, and closes the day for that place', () => {
    render(<DaybookPage />);
    expect(rowOf('Cash')).toEqual(['Cash', '₹1,000']);
    expect(closeCard).toHaveBeenLastCalledWith({ day: iso, place: 'clinic', showPlace: true, expectedPaise: 100000 });
    expect(screen.queryByText('To hand over')).toBeNull();
  });

  it('shows every place side by side with a total for each', () => {
    render(<DaybookPage />);
    fireEvent.click(screen.getByRole('button', { name: 'All places' }));
    expect(rowOf('Cash')).toEqual(['Cash', '₹1,000', '₹500', '₹200', '₹1,700']);
    expect(rowOf('UPI')).toEqual(['UPI', '₹0', '₹300', '₹0', '₹300']);
    expect(rowOf('Total Collected')).toEqual(['Total Collected', '₹1,000', '₹800', '₹200', '₹2,000']);
    expect(closeCard).toHaveBeenLastCalledWith({ day: iso, place: 'all', showPlace: true, expectedPaise: 170000 });
    // Home's own list stays home's money only.
    expect(screen.getByText('To hand over')).toBeInTheDocument();
    expect(rowOf('Total to hand over').at(-1)).toBe('₹800');
  });

  it('has no place buttons for a clinic with one place, and no closing for someone who may not', () => {
    access.departments = ['clinic'];
    access.canCloseDay = false;
    render(<DaybookPage />);
    expect(screen.queryByRole('button', { name: 'All places' })).toBeNull();
    expect(closeCard).not.toHaveBeenCalled();
  });
});
