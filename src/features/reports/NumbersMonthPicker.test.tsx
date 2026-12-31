// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NumbersMonthPicker } from './NumbersMonthPicker';

afterEach(cleanup);

const setup = (over: Partial<Parameters<typeof NumbersMonthPicker>[0]> = {}) => {
  const onMonth = vi.fn();
  const onPeriod = vi.fn();
  render(<NumbersMonthPicker month={{ year: 2027, month: 1 }} current={{ year: 2027, month: 1 }} period="6m" windowLabel="Aug 2026 – Jan 2027" onMonth={onMonth} onPeriod={onPeriod} {...over} />);
  return { onMonth, onPeriod };
};

describe('NumbersMonthPicker', () => {
  it('steps over the new year, and never past this month', () => {
    const { onMonth } = setup();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(onMonth).toHaveBeenCalledWith({ year: 2026, month: 12 });
  });

  it('picks a month of an earlier year, then closes', () => {
    const { onMonth } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Jan 2027/ }));
    expect(screen.getByRole('button', { name: 'Feb' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Year before' }));
    fireEvent.click(screen.getByRole('button', { name: 'Oct' }));
    expect(onMonth).toHaveBeenCalledWith({ year: 2026, month: 10 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('changes how much the charts show, and leaves that out for people without charts', () => {
    const { onPeriod } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Jan 2027/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Financial year' }));
    expect(onPeriod).toHaveBeenCalledWith('fy');
    cleanup();
    setup({ onPeriod: undefined });
    fireEvent.click(screen.getByRole('button', { name: /Jan 2027/ }));
    expect(screen.queryByText(/Charts show/)).toBeNull();
  });

  it('closes on Escape and on a tap elsewhere', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Jan 2027/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Jan 2027/ }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
