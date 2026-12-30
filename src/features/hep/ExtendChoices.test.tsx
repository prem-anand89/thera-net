// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtendChoices } from './ExtendChoices';

afterEach(cleanup);

describe('ExtendChoices', () => {
  it('shows the new last day and blocks a length that does not fit', () => {
    const onPick = vi.fn();
    render(<ExtendChoices startDate="2026-12-01" durationDays={80} today="2026-12-05" onPick={onPick} />);
    expect(screen.getByText('Last day 25/02')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '14 days' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    expect(onPick).toHaveBeenCalledWith(7);
  });
  it('points to the next program when nothing fits', () => {
    render(<ExtendChoices startDate="2026-06-01" durationDays={28} today="2026-12-30" onPick={() => {}} />);
    expect(screen.getByText(/Prescribe the next program instead/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
