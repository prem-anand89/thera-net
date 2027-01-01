// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import { SessionContextCard } from './SessionContextCard';

// A date of another year is shown with its year, so these run on a day of the year their notes are from.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children: React.ReactNode }) => <a {...props}>{children}</a>,
}));

vi.mock('@/features/hep/HomeProgramNoteLine', () => ({
  HomeProgramNoteLine: () => <div data-testid="mock-hep-line" />,
}));

afterEach(cleanup);

describe('SessionContextCard — post-op load status (C8)', () => {
  it('renders loadStatus with its date when present on ClinicalPicture', () => {
    const picture: ClinicalPicture = {
      noteId: 'n1',
      therapistId: 't1',
      asOf: '2026-11-12',
      impression: 'Post-op ACL reconstruction',
      region: 'Knee (right)',
      pins: [],
      goals: [],
      moreGoals: 0,
      painTrend: [],
      reassessDue: null,
      loadStatus: { text: 'PWB · hinged brace · 0–90°', date: '2026-11-12' },
    };

    render(
      <SessionContextCard
        patientId="p1"
        picture={picture}
        safetyAssessment={null}
        previousSession={null}
        careSetting="clinic"
        progressEvery={{ visits: 6, days: 14 }}
        visitDate="2026-11-20"
        readOnly={false}
        onChangeCareSetting={vi.fn()}
        onChangeProgressEvery={vi.fn()}
      />
    );

    const card = screen.getByTestId('session-load-status');
    expect(card.textContent).toContain('PWB · hinged brace · 0–90°');
    expect(card.textContent).toContain('(12/11)');
  });
});

describe('SessionContextCard — no assessment yet', () => {
  it('offers to start one', () => {
    render(
      <SessionContextCard
        patientId="p1"
        picture={null}
        safetyAssessment={null}
        previousSession={null}
        careSetting="clinic"
        progressEvery={{ visits: 6, days: 14 }}
        visitDate="2026-11-20"
        readOnly={false}
        onChangeCareSetting={vi.fn()}
        onChangeProgressEvery={vi.fn()}
      />
    );
    expect(screen.getByText(/No completed assessment on file yet/)).toBeTruthy();
    expect(screen.getByText(/Start assessment/)).toBeTruthy();
  });
});
