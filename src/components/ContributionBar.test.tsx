// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ContributionBar } from './ContributionBar';

afterEach(cleanup);

const people = [
  { name: 'Priya', netPaise: 60000, billedPaise: 100000 },
  { name: 'Kiran', netPaise: 40000, billedPaise: 25000 },
  { name: 'Meena', netPaise: -5000, billedPaise: 0 },
];
const shares = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('ContributionBar', () => {
  it('starts on net, switches to billed, and never gives a minus amount a share', () => {
    render(<ContributionBar people={people} />);
    expect(shares()).toEqual(['Priya60%', 'Kiran40%', 'Meena0%']);
    fireEvent.click(screen.getByRole('button', { name: 'Billed' }));
    expect(shares()).toEqual(['Priya80%', 'Kiran20%']);
  });

  it('picks a therapist, and draws nothing in a month without revenue', () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(<ContributionBar people={people} selected="Priya" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: /Kiran/ }));
    expect(onSelect).toHaveBeenCalledWith('Kiran');
    rerender(<ContributionBar people={[{ name: 'Priya', netPaise: 0, billedPaise: 0 }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
