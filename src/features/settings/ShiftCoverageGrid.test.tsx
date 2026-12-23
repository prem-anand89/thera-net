// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ShiftCoverageGrid } from './ShiftCoverageGrid';
import type { Clinic, Therapist } from '@/domain/types';

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));

const baseClinic: Clinic = {
  id: 'c1',
  name: 'Test Clinic',
  bookingSlug: 'test-clinic',
  enablePatientComms: true,
  bookingStartHour: 9,
  bookingEndHour: 17, // 9:00 AM to 5:00 PM (8-hour day)
  closedWeekdays: [0], // Closed Sundays
  slotDurationMinutes: 30,
  logoPath: null,
  googleReviewUrl: null,
} as Clinic;

const therapist: Therapist = {
  id: 't1',
  clinicId: 'c1',
  name: 'Dr Anita Desai',
  active: true,
  publicBookable: true,
  updatedAt: '',
};

describe('ShiftCoverageGrid', () => {
  it('is a "Weekly shifts" card with a phone card per therapist showing full name, hours and schedule line', () => {
    render(<ShiftCoverageGrid therapists={[therapist]} templates={[]} approvedAssignments={[]} clinic={baseClinic} />);
    expect(screen.getByRole('heading', { name: 'Weekly shifts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Assign shift' })).toBeInTheDocument();
    // The phone card (below tab:) shows the whole name and a readable schedule line, no cut words.
    expect(screen.getAllByText('Dr Anita Desai').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('48h a week')).toBeInTheDocument();
    expect(screen.getByText('Mon–Sat 9–5')).toBeInTheDocument();
    expect(screen.queryByText('Cust')).toBeNull();
    expect(screen.queryByText('Close')).toBeNull();
  });

  it('notes a session no one covers on a clinic that closes at midday', () => {
    const splitClinic = {
      ...baseClinic,
      bookingEndHour: 20,
      operatingHours: Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [String(d), [[540, 780], [960, 1200]]])),
    } as Clinic;
    const morningTemplate = {
      id: 'mo', clinicId: 'c1', name: 'Morning', startMinute: 540, endMinute: 780,
      breakDurationMinutes: 0, defaultBreakStartMinute: null, active: true, updatedAt: '',
    };
    const row = {
      id: 'a1', clinicId: 'c1', therapistId: 't1', shiftTemplateId: 'mo', customHours: null, weekdays: [1, 2, 3, 4, 5, 6],
      breakStartMinute: null, status: 'approved', createdAt: '2026-10-01', updatedAt: '2026-10-01',
    } as never;
    render(<ShiftCoverageGrid therapists={[therapist]} templates={[morningTemplate]} approvedAssignments={[row]} clinic={splitClinic} />);
    expect(screen.getByTestId('gap-note')).toHaveTextContent('No one on shift: Mon–Sat evening');
    expect(screen.getAllByText('Evening gap').length).toBeGreaterThan(0);
  });

  it('renders dynamic clinic default hours label based on clinic settings', () => {
    render(
      <ShiftCoverageGrid
        therapists={[therapist]}
        templates={[]}
        approvedAssignments={[]}
        clinic={baseClinic}
      />
    );

    // With bookingStartHour: 9 and bookingEndHour: 17, label should be "9–5", not hardcoded "Default (9–6)"
    const defaultLabels = screen.getAllByText('9–5');
    expect(defaultLabels.length).toBeGreaterThan(0);
  });

  it('renders sticky classes on therapist column and weekly total column', () => {
    const { container } = render(
      <ShiftCoverageGrid
        therapists={[therapist]}
        templates={[]}
        approvedAssignments={[]}
        clinic={baseClinic}
      />
    );

    // Left sticky column header and body
    const stickyLeft = container.querySelector('.sticky.left-0');
    expect(stickyLeft).toBeInTheDocument();

    // Right sticky weekly total column header and body
    const stickyRight = container.querySelector('.sticky.right-0');
    expect(stickyRight).toBeInTheDocument();
  });

  it('renders Edit button next to therapist name and day cells are read-only divs', () => {
    const { container } = render(
      <ShiftCoverageGrid
        therapists={[therapist]}
        templates={[]}
        approvedAssignments={[]}
        clinic={baseClinic}
      />
    );

    // Edit button is present next to therapist name
    const editBtn = screen.getAllByRole('button', { name: `Edit ${therapist.name}'s schedule` })[0];
    expect(editBtn).toBeInTheDocument();

    // Verify day cells in the table do not contain buttons
    const dayCells = container.querySelectorAll('tbody td');
    // Cell 0 is the therapist name column (which has the Edit button)
    // Cells 1 to 7 are the weekday cells
    for (let i = 1; i <= 7; i++) {
      expect(dayCells[i].querySelector('button')).toBeNull();
    }
  });

  it('renders compact range for custom hours and split shifts instead of hardcoded Custom', () => {
    const customTherapist: Therapist = {
      id: 't-custom',
      clinicId: 'c1',
      name: 'Dr Consultant',
      active: true,
      publicBookable: true,
      workingHours: {
        '1': [[540, 780], [840, 1020]], // Mon: 9-1 & 2-5 -> span 9-5
        '2': [[600, 780]],              // Tue: 10-1
      },
      updatedAt: '',
    };

    render(
      <ShiftCoverageGrid
        therapists={[customTherapist]}
        templates={[]}
        approvedAssignments={[]}
        clinic={baseClinic}
      />
    );

    // Mon shows 9–5, Tue shows 10–1
    expect(screen.getAllByText('9–5').length).toBeGreaterThan(0);
    expect(screen.getByText('10–1')).toBeInTheDocument();
    expect(screen.queryByText('Custom')).toBeNull();
  });
});

