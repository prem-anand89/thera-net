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

const cells = (name: string) => [...(screen.getByText(name).closest('tr') as HTMLTableRowElement).cells].map((c) => c.textContent);

describe('TherapistComparisonTable', () => {
  it('shows one figure per cell, and the days worked under the name', () => {
    render(<TherapistComparisonTable rows={[row({ newPatients: 5, utilisation: 0.724, workedMinutes: 180, availableMinutes: 240 })]} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Therapist', 'Visits', 'Utilisation', 'New patients', 'Repeat visits', 'Packages', 'Avg / visit', 'Net share ↓']);
    expect(cells('Priya')).toEqual(['Priya4 days, 3.0 a day', '12', '72%', '5', '50%', '1', '₹67', '₹800']);
    expect(screen.queryByText('Top')).toBeNull();
  });

  it('leaves out Utilisation and New patients when nothing carries them', () => {
    render(<TherapistComparisonTable rows={[row()]} />);
    expect(screen.queryByRole('button', { name: 'Sort by Utilisation' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sort by New patients' })).toBeNull();
  });

  it('shows a minus amount as it is', () => {
    render(<TherapistComparisonTable rows={[row({ therapistName: 'Kiran', netPostTaxPaise: -50000 })]} />);
    expect(cells('Kiran').at(-1)).toMatch(/-.*500/);
  });

  it('has no percentage for people without shift hours, and names them once', () => {
    render(<TherapistComparisonTable rows={[row({ utilisation: 0.25, utilisationClinicHours: true }), row({ therapistName: 'Kiran', utilisation: 0.3, utilisationClinicHours: true })]} />);
    expect(screen.queryByText('25%')).toBeNull();
    expect(screen.getByText('Utilisation needs shift hours. Set them in Team for Priya, Kiran.')).toBeInTheDocument();
  });

  it('names work on days off, which is not in the percentage', () => {
    render(<TherapistComparisonTable rows={[row({ utilisation: 0.5, offHoursMinutes: 120 }), row({ therapistName: 'Kiran', utilisationClinicHours: true, offHoursMinutes: 60 })]} />);
    expect(screen.getByText('Not in utilisation, worked on days off: Priya 2h.')).toBeInTheDocument();
  });

  it('adds up the clinic', () => {
    render(<TherapistComparisonTable rows={[row()]} total={row({ therapistName: 'Total', patientsTreated: 30, activeDays: undefined })} />);
    expect(cells('Clinic')[1]).toBe('30');
  });

  it('selects on a tap', () => {
    const onSelect = vi.fn();
    render(<TherapistComparisonTable rows={[row()]} onSelectTherapist={onSelect} selectedTherapistName={null} />);
    fireEvent.click(screen.getByRole('button', { name: /Priya/ }));
    expect(onSelect).toHaveBeenCalledWith('Priya');
  });

  it('re-orders rows when a column header is clicked and restores on a second click', () => {
    render(<TherapistComparisonTable rows={[row({ patientsTreated: 25 }), row({ therapistName: 'Kiran', patientsTreated: 40 })]} />);
    const first = () => screen.getAllByRole('row')[1].textContent?.slice(0, 5);
    expect(first()).toBe('Priya');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Visits' }));
    expect(first()).toBe('Kiran');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Visits' }));
    expect(first()).toBe('Priya');
  });

  it('folds people with no activity into one line that can be expanded', () => {
    const idle = { patientsTreated: 0, netPostTaxPaise: 0, newPackages: 0, activeDays: 0 };
    render(<TherapistComparisonTable rows={[row(), row({ therapistName: 'Kiran', ...idle }), row({ therapistName: 'Meena', ...idle })]} />);
    expect(screen.getByText(/2 with no visits this period: Kiran, Meena/)).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: /Kiran/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getAllByText('Kiran').length).toBeGreaterThan(0);
  });
});

describe('TherapistComparisonTable on a phone', () => {
  it('draws one short row per therapist, opens the chosen one, and sorts from a picker', async () => {
    vi.resetModules();
    vi.doMock('@/components/useMediaQuery', () => ({ useMediaQuery: () => true }));
    const { TherapistComparisonTable: Phone } = await import('./TherapistComparisonTable');
    const onSelect = vi.fn();
    const rows = [row({ utilisation: 0.72 }), row({ therapistName: 'Kiran', utilisation: 0.6 })];
    const { rerender } = render(<Phone rows={rows} onSelectTherapist={onSelect} selectedTherapistName="Kiran" />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByLabelText('Sort by')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
    expect(screen.queryByText('72%')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Priya/ }));
    expect(onSelect).toHaveBeenCalledWith('Priya');
    rerender(<Phone rows={rows} onSelectTherapist={onSelect} selectedTherapistName="Priya" />);
    expect(screen.getByText('72%')).toBeInTheDocument();
    vi.doUnmock('@/components/useMediaQuery');
  });
});
