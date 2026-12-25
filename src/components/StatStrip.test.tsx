// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StatStrip } from './ui';

describe('StatStrip', () => {
  afterEach(cleanup);

  it('shows each number with its label; only cells with a target are buttons', () => {
    const onDues = vi.fn();
    render(
      <StatStrip
        cells={[
          { label: 'Collected', value: '₹4,500', kind: 'money' },
          { label: 'Dues · 3', value: '₹8,200', kind: 'money', onClick: onDues },
        ]}
      />
    );
    expect(screen.getByText('₹4,500')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Dues/ }));
    expect(onDues).toHaveBeenCalled();
  });

  it('beside money, a count stays compact on phones and money takes the room; one kind only is split evenly', () => {
    const money = { label: 'Collected', value: '₹4,500', kind: 'money' as const };
    const { container, rerender } = render(<StatStrip cells={[money, { label: 'Enquiries', value: 2 }]} />);
    const row = () => container.firstElementChild!;
    expect(row()).toHaveClass('flex');
    expect(row()).not.toHaveClass('grid');
    expect(row().children[0]).toHaveClass('flex-1');
    expect(row().children[1]).toHaveClass('shrink-0');
    expect(row().children[1]).not.toHaveClass('flex-1');
    rerender(<StatStrip cells={[money, { ...money, label: 'Dues' }]} />);
    expect(row()).toHaveClass('grid', 'grid-cols-2');
  });
});
