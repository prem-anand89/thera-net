// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import { PatientClinicalPicture } from './PatientClinicalPicture';

// A date of another year is shown with its year, so these run on a day of the year their notes are from.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    className,
  }: {
    children: React.ReactNode;
    to: string;
    params?: Record<string, string>;
    className?: string;
  }) => (
    <a href={to.replace('$patientId', params?.patientId ?? '').replace('$noteId', params?.noteId ?? '')} className={className}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

const fullPicture: ClinicalPicture = {
  noteId: 'n1',
  therapistId: 't1',
  asOf: '2026-10-02',
  impression: 'Post-TKR stiffness',
  region: 'Knee (right)',
  phase: 'Subacute',
  irritability: 'Low',
  prognosis: 'Favorable',
  precautions: 'No kneeling; no resisted extension past 60°',
  pins: [
    { id: 'rom:knee:flexion', kind: 'rom', name: 'Knee flexion', region: 'Knee', value: 'R 112°', previousValue: 'R 95°', changed: true },
    { id: 'rom:knee:ext', kind: 'rom', name: 'Knee extension', region: 'Knee', value: '0°', previousValue: '0°', changed: false },
  ],
  goals: [
    { description: 'Walk 1 km without a stick', targetDate: '2026-12-15', term: 'Short-term', status: 'Active' },
  ],
  moreGoals: 2,
  nextReview: '2026-11-20',
  lastSession: {
    noteId: 's1',
    date: '2026-11-26',
    therapistId: 't1',
    painNrs: 3,
    response: 'improving',
    plan: 'progress',
    oneLiner: 'Step-downs 15 cm, flexion 112°',
  },
  painTrend: [7, 6, 5, 4, 3],
  reassessDue: 'review-date-passed',
};

describe('PatientClinicalPicture', () => {
  it('renders nothing when picture is null (no completed assessment)', () => {
    const { container } = render(
      <PatientClinicalPicture patientId="p1" picture={null} today="2026-11-29" />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders line 1, chips in order when populated, and hides chips whose data is absent', () => {
    const minimal: ClinicalPicture = {
      noteId: 'n2',
      therapistId: 't1',
      asOf: '2026-11-20',
      impression: 'Lumbar strain',
      region: 'Lumbar spine',
      pins: [],
      goals: [],
      moreGoals: 0,
      painTrend: [],
      reassessDue: null,
    };
    render(
      <PatientClinicalPicture
        patientId="p1"
        picture={minimal}
        therapistName="Dheeraj"
        today="2026-11-29"
      />
    );
    expect(screen.getByText('Lumbar strain · Lumbar spine')).toBeInTheDocument();
    expect(screen.getByText(/assessed/i)).toHaveTextContent('assessed 20/11/26 · Dheeraj');
    expect(screen.getByRole('link', { name: 'Open →' })).toHaveAttribute('href', '/patients/p1/notes/n2');
    expect(screen.queryByTestId('clinical-picture-chips')).toBeNull();
    expect(screen.queryByText('Re-assessment due')).toBeNull();
    expect(screen.queryByTestId('clinical-picture-pain')).toBeNull();
  });

  it('shows Details closed by default, persists open/closed in localStorage per user, and shows "was …" only when changed', () => {
    const { unmount } = render(
      <PatientClinicalPicture
        patientId="p1"
        picture={fullPicture}
        therapistName="Dheeraj"
        today="2026-11-29"
        userId="u1"
      />
    );
    expect(screen.getByText('Re-assessment due')).toBeInTheDocument();
    expect(screen.getByText(/Precautions: No kneeling/)).toBeInTheDocument();
    expect(screen.getByTestId('clinical-picture-pain')).toHaveTextContent('Pain 7 → 3');
    expect(screen.getByText('Last 26/11 · Improving · Plan: Progress')).toBeInTheDocument();

    // Closed by default
    expect(screen.queryByTestId('clinical-picture-details')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));

    const details = screen.getByTestId('clinical-picture-details');
    expect(details).toHaveTextContent('Step-downs 15 cm, flexion 112°');
    expect(details).toHaveTextContent('Irritability: Low');
    expect(details).toHaveTextContent('Prognosis: Favorable');
    // "was R 95°" shown for changed pin, NOT for unchanged pin
    expect(details).toHaveTextContent('was R 95°');
    expect(details).not.toHaveTextContent('was 0°');
    expect(details).toHaveTextContent('Walk 1 km without a stick');
    expect(details).toHaveTextContent('+2 more');
    expect(details).toHaveTextContent('20/11/26 (passed)');

    // Remounting for the same user remembers Details open
    unmount();
    render(
      <PatientClinicalPicture
        patientId="p1"
        picture={fullPicture}
        therapistName="Dheeraj"
        today="2026-11-29"
        userId="u1"
      />
    );
    expect(screen.getByTestId('clinical-picture-details')).toBeInTheDocument();
  });

  it('renders the Home program chip with habitPercent or exercises-only fallback and switches to Home program tab on click', () => {
    const onOpenHomeProgram = vi.fn();
    const { rerender } = render(
      <PatientClinicalPicture
        patientId="p1"
        picture={fullPicture}
        today="2026-11-29"
        homeProgram={{ habitPercent: 80, exerciseCount: 5 }}
        onOpenHomeProgram={onOpenHomeProgram}
      />
    );
    const chip = screen.getByRole('button', { name: 'Home program · 80% done · 5 exercises' });
    fireEvent.click(chip);
    expect(onOpenHomeProgram).toHaveBeenCalledTimes(1);

    rerender(
      <PatientClinicalPicture
        patientId="p1"
        picture={fullPicture}
        today="2026-11-29"
        homeProgram={{ habitPercent: null, exerciseCount: 3 }}
        onOpenHomeProgram={onOpenHomeProgram}
      />
    );
    expect(screen.getByRole('button', { name: 'Home program · 3 exercises' })).toBeInTheDocument();
  });
});
