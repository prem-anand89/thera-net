// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ShareRing } from './ShareRing';

afterEach(cleanup);

const CIRC = 2 * Math.PI * 9;

describe('ShareRing', () => {
  it('draws pct% of the circumference and a full circle at 100%', () => {
    const { container, rerender } = render(<ShareRing pct={30} color="#2c5f63" />);
    const arc30 = container.querySelectorAll('circle')[1];
    expect(arc30.getAttribute('stroke-dasharray')).toBe(
      `${((30 / 100) * CIRC).toFixed(2)} ${CIRC.toFixed(2)}`
    );
    expect(arc30.getAttribute('stroke')).toBe('#2c5f63');

    rerender(<ShareRing pct={100} color="#2c5f63" size={22} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('22');
    const arc100 = container.querySelectorAll('circle')[1];
    expect(arc100.getAttribute('stroke-dasharray')).toBe(
      `${CIRC.toFixed(2)} ${CIRC.toFixed(2)}`
    );
  });

  it('falls back to var(--teal) for invalid or unreadable colors', () => {
    const { container, rerender } = render(<ShareRing pct={50} color="not-a-color" />);
    expect(container.querySelectorAll('circle')[1].getAttribute('stroke')).toBe('var(--teal)');

    rerender(<ShareRing pct={50} color="#ffffff" />);
    expect(container.querySelectorAll('circle')[1].getAttribute('stroke')).toBe('var(--teal)');
  });

  it('is aria-hidden with no accessible name unless label is passed', () => {
    const { container, rerender } = render(<ShareRing pct={20} color="#2c5f63" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('img')).toBeNull();

    rerender(<ShareRing pct={20} color="#2c5f63" label="20% share" />);
    expect(screen.getByRole('img', { name: '20% share' })).toBeInTheDocument();
  });
});
