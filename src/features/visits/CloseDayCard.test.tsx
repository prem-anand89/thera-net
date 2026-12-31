// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DayClose } from '@/domain/dayClose';

const get = vi.fn(async (..._a: unknown[]): Promise<DayClose | null> => null);
const close = vi.fn(async (..._a: unknown[]): Promise<DayClose> => saved);
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/services/dayCloseService', () => ({ dayCloseService: { get: (...a: unknown[]) => get(...a), close: (...a: unknown[]) => close(...a) } }));

import { CloseDayCard } from './CloseDayCard';

const saved: DayClose = { expectedPaise: 500000, countedPaise: 480000, note: 'Tea', closedAt: '2026-12-31T14:00:00Z', closedByName: 'Asha', timesCounted: 1 };
const show = (expectedPaise = 500000) => render(<CloseDayCard day="2026-12-31" place="all" showPlace expectedPaise={expectedPaise} />);

describe('CloseDayCard', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(null);
    close.mockClear();
  });
  afterEach(cleanup);

  it('shows the difference while counting, then saves the count with what was expected', async () => {
    show();
    const box = await screen.findByLabelText(/Counted cash/);
    expect(screen.getByText('₹5,000')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: '4800' } });
    expect(screen.getByText('₹200 short')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: 'Tea' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close the day' }));
    expect(await screen.findByText('Closed')).toBeInTheDocument();
    expect(close).toHaveBeenCalledWith('c', '2026-12-31', 'all', { expectedPaise: 500000, countedPaise: 480000, note: 'Tea' });
  });

  it('asks for a count before saving', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Close the day' }));
    expect(screen.getByText('Enter the cash you counted.')).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
  });

  it('says when the day\'s cash changed after it was closed, and lets it be counted again', async () => {
    get.mockResolvedValue(saved);
    show(520000);
    expect(await screen.findByText(/it is now ₹5,200/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Count again' }));
    expect(screen.getByLabelText(/Counted cash/)).toHaveValue(4800);
  });
});
