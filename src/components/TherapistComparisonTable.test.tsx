// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TherapistComparisonTable, type TherapistComparisonRow } from './TherapistComparisonTable';

afterEach(cleanup);

const row = (over: Partial<TherapistComparisonRow> = {}): TherapistComparisonRow => ({
  therapistName: 'Priya',
  billPaise: 100000,
  postTaxPaise: 0,
  netPostTaxPaise: 80000,
  visitCount: 12,
  patientsTreated: 12,
  activeDays: 4,
  retentionPct: 50,
  newPackages: 1,
  ...over,
});

describe('TherapistComparisonTable scorecard columns', () => {
  it('omits redundant accounting columns (Bill amount, Post tax) and shows productivity & yield metrics', () => {
    render(<TherapistComparisonTable rows={[row()]} showPostTax ownLabel="BM" />);
    expect(screen.queryByText('Bill amount')).not.toBeInTheDocument();
    expect(screen.queryByText(/Post tax/i)).not.toBeInTheDocument();
    expect(screen.getByText('Visits / day')).toBeInTheDocument();
    expect(screen.getByText('3.0 / day')).toBeInTheDocument();
    expect(screen.getByText('12 sessions')).toBeInTheDocument();
    expect(screen.getByText('Avg / visit')).toBeInTheDocument();
    expect(screen.getByText('Net share')).toBeInTheDocument();
  });

  it('hides Utilisation when no row carries utilisation', () => {
    render(<TherapistComparisonTable rows={[row()]} showPostTax={false} ownLabel="BM" />);
    expect(screen.queryByText('Utilisation')).not.toBeInTheDocument();
  });

  it('shows a rounded percentage ("Worked ÷ shift hrs") and a dash when nothing was available', () => {
    render(
      <TherapistComparisonTable
        rows={[
          row({ utilisation: 0.724, workedMinutes: 180, availableMinutes: 240 }),
          row({ therapistName: 'Kiran', utilisation: null }),
        ]}
        showPostTax={false}
        ownLabel="BM"
      />
    );
    expect(screen.getByText('Utilisation')).toBeInTheDocument();
    expect(screen.getByText('Worked ÷ shift hrs')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
    expect(screen.getByText('3h / 4h')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('shows a "Set shift hours" prompt instead of a misleading clinic-hours percentage when personal hours are unset', () => {
    render(
      <TherapistComparisonTable
        rows={[row({ utilisation: 0.25, utilisationClinicHours: true, workedMinutes: 120 })]}
        showPostTax={false}
        ownLabel="BM"
      />
    );
    expect(screen.getByText('Set shift hours')).toBeInTheDocument();
    expect(screen.getByText('2h worked')).toBeInTheDocument();
    expect(screen.queryByText('25%')).not.toBeInTheDocument();
    expect(screen.queryByText('25%*')).not.toBeInTheDocument();
    expect(screen.getByText(/set their hours in Settings/i)).toBeInTheDocument();
  });

  it('renders a progress bar for utilisation in row and in the total footer', () => {
    render(
      <TherapistComparisonTable
        rows={[row({ utilisation: 0.724 })]}
        total={row({ therapistName: 'Total', utilisation: 0.65 })}
        showPostTax={false}
        ownLabel="BM"
      />
    );
    const progressBars = screen.getAllByRole('progressbar');
    expect(progressBars.length).toBe(2);
    expect(progressBars[0]).toHaveAttribute('aria-valuenow', '72');
    expect(progressBars[1]).toHaveAttribute('aria-valuenow', '65');
  });

  it('calls onSelectTherapist when clicking a therapist name button', () => {
    const onSelect = vi.fn();
    render(
      <TherapistComparisonTable
        rows={[row({ therapistName: 'Priya' })]}
        onSelectTherapist={onSelect}
        selectedTherapistName={null}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Priya/ }));
    expect(onSelect).toHaveBeenCalledWith('Priya');
  });
});

describe('TherapistComparisonTable ranking', () => {
  const two = [
    row({ therapistName: 'Priya', visitCount: 25, patientsTreated: 25, activeDays: 10, netPostTaxPaise: 50000 }),
    row({ therapistName: 'Kiran', visitCount: 40, patientsTreated: 40, activeDays: 8, netPostTaxPaise: 30000 }),
  ];

  it('marks the leader of each column to the left of the value and explains the minimum', () => {
    render(<TherapistComparisonTable rows={two} showPostTax={false} ownLabel="BM" />);
    const topBadges = screen.getAllByText('Top');
    expect(topBadges.length).toBeGreaterThan(0);
    for (const badge of topBadges) {
      const cell = badge.closest('td') as HTMLElement;
      expect(cell.firstElementChild).toBe(badge);
    }
    expect(screen.getByText(/at least 20 patients treated/)).toBeInTheDocument();
  });

  it('shows no marks when only one therapist is eligible', () => {
    render(
      <TherapistComparisonTable
        rows={[two[0], row({ therapistName: 'New', visitCount: 3, patientsTreated: 3, activeDays: 1 })]}
        showPostTax={false}
        ownLabel="BM"
      />
    );
    expect(screen.queryByText('Top')).not.toBeInTheDocument();
  });

  it('re-orders rows when a column header is clicked and restores on a second click', () => {
    render(<TherapistComparisonTable rows={two} showPostTax={false} ownLabel="BM" />);
    const names = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent?.slice(0, 5));
    expect(names()[0]).toBe('Priya');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Visits / day' }));
    expect(names()[0]).toBe('Kiran');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Visits / day' }));
    expect(names()[0]).toBe('Priya');
  });
});

describe('TherapistComparisonTable idle people and shift-hour prompts', () => {
  it('folds people with no activity into one line that can be expanded', () => {
    render(
      <TherapistComparisonTable
        rows={[row({ therapistName: 'Priya' }), row({ therapistName: 'Kiran', patientsTreated: 0, visitCount: 0, netPostTaxPaise: 0, newPackages: 0, activeDays: 0 }), row({ therapistName: 'Meena', patientsTreated: 0, visitCount: 0, netPostTaxPaise: 0, newPackages: 0, activeDays: 0 })]}
      />
    );
    expect(screen.getByText(/2 with no visits this period: Kiran, Meena/)).toBeInTheDocument();
    expect(screen.queryByText('Kiran', { selector: 'span.block' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText('Kiran', { selector: 'span.block' })).toBeInTheDocument();
  });

  it('shows the "Set shift hours" prompt once, not on every row', () => {
    render(
      <TherapistComparisonTable
        rows={[row({ therapistName: 'Priya', utilisation: 0.2, utilisationClinicHours: true }), row({ therapistName: 'Kiran', utilisation: 0.3, utilisationClinicHours: true })]}
      />
    );
    expect(screen.getAllByText('Set shift hours')).toHaveLength(1);
    expect(screen.getByText(/for Priya, Kiran/)).toBeInTheDocument();
  });
});

describe('TherapistComparisonTable on a phone', () => {
  it('draws one card per therapist, with a sort picker, and selects on tap', async () => {
    vi.resetModules();
    vi.doMock('@/features/schedule/useIsPhone', () => ({ useIsPhone: () => true }));
    const { TherapistComparisonTable: Phone } = await import('./TherapistComparisonTable');
    const onSelect = vi.fn();
    render(<Phone rows={[row({ therapistName: 'Priya', utilisation: 0.72, workedMinutes: 180, availableMinutes: 240 })]} onSelectTherapist={onSelect} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sort by')).toBeInTheDocument();
    expect(screen.getByText('72%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Priya/ }));
    expect(onSelect).toHaveBeenCalledWith('Priya');
    vi.doUnmock('@/features/schedule/useIsPhone');
  });
});
