// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(cleanup);
import { SharesRing, assistantNamesShort } from './VisitSharedSplit';
import { VisitServicesList } from './VisitServiceDetails';

const shares = [
  { name: 'Prem', amountPaise: 160000 },
  { name: 'BM', amountPaise: 40000 },
];

describe('SharesRing', () => {
  it('shows the others\' percentage and the rupee line on hover', () => {
    render(<SharesRing shares={shares} primaryName="Prem" />);
    expect(screen.getByText('20%')).toBeTruthy();
    expect(screen.getByLabelText('Revenue share: 20% to others').getAttribute('title')).toContain("Prem ₹1,600 · BM ₹400");
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('is a button that edits only when allowed', () => {
    const onEdit = vi.fn();
    render(<SharesRing shares={shares} primaryName="Prem" onEdit={onEdit} edited />);
    fireEvent.click(screen.getByRole('button'));
    expect(onEdit).toHaveBeenCalled();
  });
  it('shows 100% when the primary has nothing', () => {
    render(<SharesRing shares={[{ name: 'Prem', amountPaise: 0 }, { name: 'BM', amountPaise: 30000 }]} primaryName="Prem" />);
    expect(screen.getByText('100%')).toBeTruthy();
  });
});

describe('VisitServicesList', () => {
  it('chips the assistant and collapses past max', () => {
    render(
      <VisitServicesList
        max={2}
        services={[
          { name: 'A', assistantName: null },
          { name: 'B', assistantName: 'Dr BM Rao' },
          { name: 'C', assistantName: null },
          { name: 'D', assistantName: null },
        ]}
      />
    );
    expect(screen.getByText('BR')).toBeTruthy();
    expect(screen.getByText('+2 more')).toBeTruthy();
    expect(screen.queryByText('C')).toBeNull();
  });
});

describe('assistantNamesShort', () => {
  it('keeps a short name, shortens a long one, and uses first names for several', () => {
    expect(assistantNamesShort(['Sneha Reddy'])).toBe('Sneha Reddy');
    expect(assistantNamesShort(['BM'])).toBe('BM');
    expect(assistantNamesShort(['Venkata Subramanian'])).toBe('Venkata S.');
    expect(assistantNamesShort(['Dr Sneha Reddy', 'BM'])).toBe('Sneha, BM');
    expect(assistantNamesShort([])).toBe('');
  });
});

describe('SharesRing identifies people by id', () => {
  it('two therapists with the same name: the primary is told apart by id', () => {
    const two = [
      { therapistId: 'a', name: 'Dr Rao', amountPaise: 160000 },
      { therapistId: 'b', name: 'Dr Rao', amountPaise: 40000 },
    ];
    render(<SharesRing shares={two} primaryId="a" primaryName="Dr Rao" />);
    expect(screen.getByText('20%')).toBeTruthy();
    cleanup();
    render(<SharesRing shares={two} primaryId="b" primaryName="Dr Rao" />);
    expect(screen.getByText('80%')).toBeTruthy();
  });
  it('a helper named like the primary gets no duplicate-key warning and the right split', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const three = [
      { therapistId: 'a', name: 'Dr Rao', amountPaise: 100000 },
      { therapistId: 'b', name: 'Dr Rao', amountPaise: 50000 },
      { therapistId: 'c', name: 'Dr Rao', amountPaise: 50000 },
    ];
    render(<SharesRing shares={three} primaryId="a" />);
    expect(screen.getAllByText('25%')).toHaveLength(2);
    expect(err.mock.calls.flat().join(' ')).not.toContain('same key');
    err.mockRestore();
  });
  it('builds the hover money with formatAmount', () => {
    render(<SharesRing shares={[{ therapistId: 'a', name: 'P', amountPaise: 123400000 }, { therapistId: 'b', name: 'Q', amountPaise: 100 }]} primaryId="a" />);
    expect(screen.getByLabelText(/Revenue share/).getAttribute('title')).toContain('P ₹12,34,000');
  });
});

describe('SharesRing hover reason', () => {
  it('says whether the split follows services or was set manually', () => {
    const services = [{ name: 'Kinesio Taping', assistantName: 'BM' }];
    const { rerender } = render(<SharesRing shares={shares} primaryName="Prem" services={services} />);
    expect(screen.getByLabelText('Revenue share: 20% to others').getAttribute('title')).toContain('Split from services — BM: Kinesio Taping');
    rerender(<SharesRing shares={shares} primaryName="Prem" services={services} edited />);
    expect(screen.getByLabelText('Revenue share: 20% to others').getAttribute('title')).toContain('Set manually');
  });

  it('uses the colleague colour on the ShareRing and renders one ring per sub-line for two colleagues', () => {
    const { container, rerender } = render(
      <SharesRing
        shares={[
          { name: 'Prem', amountPaise: 160000, color: '#0f766e' },
          { name: 'BM', amountPaise: 40000, color: '#2563eb' },
        ]}
        primaryName="Prem"
      />
    );
    const circles = container.querySelectorAll('svg circle');
    expect(circles[1]?.getAttribute('stroke')).toBe('#2563eb');

    rerender(
      <SharesRing
        shares={[
          { name: 'Prem', amountPaise: 100000, color: '#0f766e' },
          { name: 'BM', amountPaise: 40000, color: '#2563eb' },
          { name: 'Sama', amountPaise: 60000, color: '#7c3aed' },
        ]}
        primaryName="Prem"
      />
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    expect(svgs[0]!.querySelectorAll('circle')[1]?.getAttribute('stroke')).toBe('#2563eb');
    expect(svgs[1]!.querySelectorAll('circle')[1]?.getAttribute('stroke')).toBe('#7c3aed');
  });
});
