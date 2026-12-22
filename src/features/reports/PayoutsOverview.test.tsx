// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T, deps: unknown[] = []) => {
    const [v, setV] = useState<T | undefined>(undefined);
    useEffect(() => { let live = true; void Promise.resolve(fn()).then((x) => live && setV(x)); return () => { live = false; }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
    return v;
  },
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'C', timezone: 'Asia/Kolkata' }) }));
const download = vi.fn(async (..._a: unknown[]) => true);
vi.mock('./payRegisterDownload', () => ({ downloadPayRegister: (...a: unknown[]) => download(...a) }));
vi.mock('@/services', () => ({
  payoutsYearService: {
    partnerYear: async () => [],
    therapistYear: async () => [],
    lockedMonths: async () => [true, false],
  },
}));

import { PayoutsOverview } from './PayoutsOverview';

afterEach(() => { cleanup(); download.mockClear(); });

describe('PayoutsOverview accountant download', () => {
  it('downloads the latest locked month by default and the chosen month otherwise', async () => {
    render(<PayoutsOverview months={[{ year: 2026, month: 4 }, { year: 2026, month: 5 }]} showPartner={false} onOpen={() => {}} />);
    const button = await screen.findByRole('button', { name: 'Download for accountant (CSV)' });
    fireEvent.click(button);
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.anything(), 2026, 4));
    fireEvent.change(screen.getByLabelText('Month for the accountant file'), { target: { value: '2026-5' } });
    fireEvent.click(button);
    await waitFor(() => expect(download).toHaveBeenLastCalledWith(expect.anything(), 2026, 5));
  });
});
