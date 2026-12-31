// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, onClick }: { children: ReactNode; to: string; onClick?: (e: React.MouseEvent) => void }) => (
    <a href={to} onClick={onClick}>{children}</a>
  ),
}));

import { RevenueTrendMonthTable } from './RevenueTrendMonthTable';

afterEach(cleanup);

describe('RevenueTrendMonthTable', () => {
  it('orders active months newest-first, folds away empty months from before the start, and previews on hover without pinning selection', () => {
    const onSelectIndex = vi.fn();
    const onHoverIndex = vi.fn();

    render(
      <RevenueTrendMonthTable
        monthLabels={["Jan '26", "Feb '26", "Nov '26", "Dec '26"]}
        revenuePaise={[0, 0, 700000, 800000]}
        visitCounts={[0, 0, 7, 8]}
        revenueColumnLabel="Post-Tax BM"
        inProgressIndices={[3]}
        onSelectIndex={onSelectIndex}
        onHoverIndex={onHoverIndex}
      />
    );

    // Leading empty months (Jan, Feb) are collapsed by default; Dec '26 sits above Nov '26
    expect(screen.queryByText("Jan '26")).not.toBeInTheDocument();
    expect(screen.queryByText("Feb '26")).not.toBeInTheDocument();
    const bodyRows = screen.getAllByRole('row').slice(1, -1);
    expect(bodyRows[0]).toHaveTextContent("Dec '26");
    expect(bodyRows[1]).toHaveTextContent("Nov '26");

    // Hovering previews transiently without pinning selection
    fireEvent.mouseEnter(bodyRows[0]);
    expect(onHoverIndex).toHaveBeenCalledWith(3);
    expect(onSelectIndex).not.toHaveBeenCalled();

    // Expanding earlier empty months never prints "+₹0"
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 empty months' }));
    expect(screen.getByText("Jan '26")).toBeInTheDocument();
    expect(screen.getByText("Feb '26")).toBeInTheDocument();
    expect(screen.queryByText('+₹0')).not.toBeInTheDocument();
  });

  it('gives each change a column of its own, with none for the first month', () => {
    render(
      <RevenueTrendMonthTable monthLabels={["Oct '26", "Nov '26", "Dec '26"]} revenuePaise={[1000000, 1450000, 500000]} visitCounts={[10, 8, 4]} revenueColumnLabel="Billed" inProgressIndices={[2]} />
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Month', 'Billed', 'Change', 'Change %', 'Visits', 'Change %', 'Avg / visit']);
    // The line under a figure is for phones only (hidden from the tablet width up).
    document.querySelectorAll('.tab\\:hidden').forEach((e) => e.remove());
    const cells = (i: number) => [...(screen.getAllByRole('row')[i] as HTMLTableRowElement).cells].map((c) => c.textContent);
    expect(cells(1)).toEqual(["Dec '26so far", '₹5,000', '−₹9,500', '−66%', '4', '−50%', '₹1,250']);
    expect(cells(2)).toEqual(["Nov '26", '₹14,500', '+₹4,500', '+45%', '8', '−20%', '₹1,813']);
    expect(cells(3)).toEqual(["Oct '26", '₹10,000', '—', '—', '10', '—', '₹1,000']);
    expect(cells(4)).toEqual(['Total', '₹29,500', '', '', '22', '', '₹1,341']);
  });
});
