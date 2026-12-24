// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const put = vi.fn();
const therapists = [
  { id: 't1', clinicId: 'c1', name: 'Asha Rao', color: '#112233', active: true, userId: null },
  { id: 't2', clinicId: 'c1', name: 'Ravi Kumar', color: '#112233', active: true, userId: null },
  { id: 't3', clinicId: 'c1', name: 'Meena Iyer', color: '#112233', active: true, userId: null },
];

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T) => {
    const [v, setV] = useState<T | undefined>(undefined);
    useEffect(() => {
      void Promise.resolve(fn()).then(setV);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return v;
  },
}));
vi.mock('@tanstack/react-router', () => ({
  Navigate: () => null,
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/features/leave/useLeavePeople', () => ({ useLeavePeople: () => [] }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({ loading: false, enforcementEnabled: false, tier: 'clinic', maxMembers: 10, maxTherapists: 10, maxFrontDesk: null }),
}));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
  }),
  publicTherapistPhotoUrl: () => null,
  publicLogoUrl: () => null,
}));
vi.mock('@/services', () => ({
  repos: {
    therapists: { list: () => Promise.resolve(therapists), put: (...a: unknown[]) => put(...a) },
    shiftTemplates: { list: () => Promise.resolve([]) },
    therapistShiftAssignments: { listByClinic: () => Promise.resolve([]) },
    appointments: { listByClinic: () => Promise.resolve([]) },
  },
  clinicStaffService: { list: () => Promise.resolve([]) },
  therapistService: {},
}));

import { Therapists } from './TeamSection';

beforeEach(() => put.mockReset());
afterEach(cleanup);

describe('Staff tab: Needs attention box (real TeamSection logic)', () => {
  it('an admin sees the box with the unlinked line and one colour line naming all three', async () => {
    render(<Therapists canAdmin />);
    const box = await screen.findByTestId('needs-attention');
    expect(box).toHaveTextContent('3 therapists are not linked to a login');
    expect(box).toHaveTextContent('Asha Rao, Meena Iyer and Ravi Kumar share a schedule colour');
  });

  it('a manager (canAdmin false) sees no box', async () => {
    render(<Therapists canAdmin={false} />);
    await screen.findAllByText(/Asha Rao/);
    expect(screen.queryByTestId('needs-attention')).toBeNull();
  });

  it('Show unlinked sets the unlinked filter', async () => {
    const onFilterChange = vi.fn();
    render(<Therapists canAdmin onFilterChange={onFilterChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show unlinked' }));
    expect(onFilterChange).toHaveBeenCalledWith('unlinked');
  });

  it('a colour pill saves that therapist with a colour nobody else uses', async () => {
    render(<Therapists canAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Give Ravi a new colour' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const saved = put.mock.calls[0][0] as { id: string; color: string };
    expect(saved.id).toBe('t2');
    expect(saved.color).not.toBe('#112233');
    expect(screen.queryByRole('button', { name: 'Give Asha a new colour' })).toBeNull();
  });
});
