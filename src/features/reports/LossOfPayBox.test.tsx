// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LossItem } from '@/domain/lossOfPay';

const nextOpenMonth = vi.fn();
vi.mock('@/services', () => ({ therapistPayService: { nextOpenMonth: (...a: unknown[]) => nextOpenMonth(...a) } }));

import { ChangedAfterLock, LossOfPayBox } from './LossOfPayBox';

const NOV = { year: 2026, month: 11 };
const leave: LossItem = { id: 'l', why: 'unpaid', days: [{ date: '2026-11-12', part: 'full', why: 'unpaid' }, { date: '2026-11-13', part: 'full', why: 'unpaid' }], count: 2, amountPaise: 280000, changedAt: null };
const absent: LossItem = { id: 'a', why: 'absent', days: [{ date: '2026-11-21', part: 'full', why: 'absent' }], count: 1, amountPaise: 140000, changedAt: null };
const box = (over: Partial<Parameters<typeof LossOfPayBox>[0]> = {}) => {
  const onDeduct = vi.fn();
  const onSkip = vi.fn();
  render(<LossOfPayBox month={NOV} salaryPaise={4200000} items={[leave, absent]} late={null} handTypedPaise={0} absencesRead busy={false} onDeduct={onDeduct} onSkip={onSkip} {...over} />);
  return { onDeduct, onSkip };
};
afterEach(cleanup);

describe('LossOfPayBox', () => {
  it('starts with approved unpaid leave ticked and the absence not, and says what a day is', () => {
    box();
    expect(screen.getByText('One day is ₹1,400 (₹42,000 ÷ 30 days in November).')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /2 days unpaid leave · 12–13 Nov, approved/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /1 day absent, no leave · 21 Nov\. Could be a missed clock-in/ })).not.toBeChecked();
  });

  it('the button follows the ticks and hands over what is ticked', () => {
    const { onDeduct } = box();
    fireEvent.click(screen.getByRole('checkbox', { name: /absent/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Deduct ₹4,200' }));
    expect(onDeduct).toHaveBeenCalledWith([leave, absent]);
    screen.getAllByRole('checkbox').forEach((c) => fireEvent.click(c));
    expect(screen.getByRole('button', { name: 'Deduct ₹0' })).toBeDisabled();
  });

  it('starts with nothing ticked when loss of pay was typed by hand', () => {
    box({ handTypedPaise: 140000 });
    expect(screen.getByText('Loss of pay of ₹1,400 was already added by hand this month.')).toBeInTheDocument();
    screen.getAllByRole('checkbox').forEach((c) => expect(c).not.toBeChecked());
  });

  it('says when absences could not be read', () => {
    box({ items: [leave], absencesRead: false });
    expect(screen.getByText('Absences couldn’t be read.')).toBeInTheDocument();
  });

  it('names late leave from the month before, ticked, without this month’s daily rate', () => {
    const late: LossItem = { id: 'late', why: 'unpaid', days: [{ date: '2026-10-27', part: 'full', why: 'unpaid' }], count: 1, amountPaise: 135500, changedAt: null };
    box({ items: [], late: { month: { year: 2026, month: 10 }, items: [late] } });
    expect(screen.getByRole('checkbox', { name: /1 day unpaid leave · 27 Oct, added after October was locked/ })).toBeChecked();
    expect(screen.queryByText(/One day is/)).not.toBeInTheDocument();
  });
});

describe('ChangedAfterLock', () => {
  it('offers the day to the next month that is open', async () => {
    nextOpenMonth.mockResolvedValue({ year: 2027, month: 1 });
    const onAdd = vi.fn();
    const one = { ...leave, days: [{ date: '2026-11-27', part: 'full' as const, why: 'unpaid' as const }], count: 1, amountPaise: 140000 };
    render(<ChangedAfterLock clinicId="c1" month={NOV} items={[one]} busy={false} onAdd={onAdd} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add ₹1,400 to January' }));
    expect(onAdd).toHaveBeenCalledWith({ year: 2027, month: 1 }, [one]);
    expect(nextOpenMonth).toHaveBeenCalledWith('c1', NOV);
    expect(screen.getByText('1 day unpaid leave, 27 Nov (₹1,400). This pay has not changed. Unlock the month to deduct it, or add it to January.')).toBeInTheDocument();
  });
  it('still says what changed when the next month cannot be read', async () => {
    nextOpenMonth.mockRejectedValue(new Error('offline'));
    render(<ChangedAfterLock clinicId="c1" month={NOV} items={[leave]} busy={false} onAdd={vi.fn()} />);
    await waitFor(() => expect(nextOpenMonth).toHaveBeenCalled());
    expect(screen.getByText(/Unlock the month to deduct it\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
