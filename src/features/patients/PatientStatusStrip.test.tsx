// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Appointment } from '@/domain/types';
import type { OpenPackageRow } from '@/services/dashboardService';
import { PatientStatusStrip } from './PatientStatusStrip';

// A date of another year is shown with its year, so these run on a day of the year their notes are from.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Ortho Physio', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    className,
  }: {
    children: React.ReactNode;
    to?: string;
    search?: unknown;
    className?: string;
  }) => (
    <a href={to ?? '#'} className={className} data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

const makePkg = (id: string, over: Partial<OpenPackageRow> = {}): OpenPackageRow =>
  ({
    packageGroupId: id,
    patientId: 'p1',
    patientName: 'Meera Iyer',
    phone: null,
    mrno: '001',
    serviceName: `Package ${id}`,
    sessionsLogged: 4,
    packageTotal: 10,
    startedOn: '2026-11-01',
    lastVisitOn: '2026-11-28',
    lastVisitId: 'v1',
    daysSinceLastVisit: 2,
    stale: false,
    nearingCompletion: false,
    expiresOn: null,
    expiry: 'none',
    startedByTherapistId: 'th-1',
    startedByTherapistName: 'Dheeraj',
    ...over,
  }) as OpenPackageRow;

const basePayments = {
  billedPaise: 500000,
  collectedPaise: 350000,
  outstandingPaise: 150000,
  billCount: 3,
  advancePaise: 0,
  onViewBills: vi.fn(),
  onRecordAdvance: vi.fn(),
  onCollect: vi.fn(),
};

const baseSchedule = {
  next: {
    id: 'a1',
    clinicId: 'c1',
    patientId: 'p1',
    therapistId: 'th-1',
    scheduledAt: '2099-11-18T12:00:00Z',
    status: 'scheduled',
  } as unknown as Appointment,
  nextMore: 2,
  nextPlace: 'Clinic',
  nextTherapist: 'Dheeraj',
  lastVisit: { date: '2026-11-28', daysAgo: 2, therapist: 'Dheeraj' },
  totalVisits: 6,
  firstVisitOn: '2026-10-02',
};

describe('PatientStatusStrip', () => {
  it('renders nothing when every column is empty', () => {
    const { container } = render(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: true, canCollect: true }}
        payments={null}
        packages={[]}
        schedule={null}
        stay={null}
        attention={null}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows Collect button only when outstandingPaise > 0 and canCollect, and handles Advance pill vs + Advance', () => {
    const onCollect = vi.fn();
    const onRecordAdvance = vi.fn();
    const { rerender } = render(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: true, canCollect: true }}
        payments={{ ...basePayments, advancePaise: 100000, onCollect, onRecordAdvance }}
        packages={[]}
        schedule={baseSchedule}
        stay={null}
        attention={null}
      />
    );

    const payCol = within(screen.getByTestId('status-col-payments'));
    expect(payCol.getByText('No open package')).toBeInTheDocument();
    const collectBtn = payCol.getByRole('button', { name: 'Collect ₹1,500' });
    fireEvent.click(collectBtn);
    expect(onCollect).toHaveBeenCalledTimes(1);

    expect(payCol.getByRole('button', { name: 'Advance ₹1,000' })).toBeInTheDocument();
    const plusAdv = payCol.getByRole('button', { name: '+ Advance' });
    fireEvent.click(plusAdv);
    expect(onRecordAdvance).toHaveBeenCalledTimes(1);

    // Non-collect role hides Collect button and + Advance.
    rerender(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: true, canCollect: false }}
        payments={{ ...basePayments, advancePaise: 100000, onCollect, onRecordAdvance }}
        packages={[]}
        schedule={baseSchedule}
        stay={null}
        attention={null}
      />
    );
    expect(within(screen.getByTestId('status-col-payments')).queryByRole('button', { name: /Collect/ })).toBeNull();
    expect(within(screen.getByTestId('status-col-payments')).queryByRole('button', { name: '+ Advance' })).toBeNull();
  });

  it('shows first 2 packages with +N more toggle and inline treatments toggle', () => {
    const counts = new Map<string, Map<string, number>>([
      ['p1', new Map([['Manual Therapy', 3], ['IFT', 2]])],
    ]);
    render(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: true, canCollect: true }}
        payments={basePayments}
        packages={[
          makePkg('p1', { serviceName: 'Knee 10-pack', nearingCompletion: true, expiresOn: '2026-12-31' }),
          makePkg('p2', { serviceName: 'Shoulder 5-pack', stale: true }),
          makePkg('p3', { serviceName: 'Back 8-pack' }),
        ]}
        treatmentCounts={counts}
        schedule={baseSchedule}
        stay={null}
        attention={null}
      />
    );

    const payCol = within(screen.getByTestId('status-col-payments'));
    expect(payCol.getByText('Knee 10-pack')).toBeInTheDocument();
    expect(payCol.getByText('Shoulder 5-pack')).toBeInTheDocument();
    expect(payCol.queryByText('Back 8-pack')).toBeNull();
    expect(payCol.getByText('Renew soon')).toBeInTheDocument();
    expect(payCol.getByText('⚠ Stale')).toBeInTheDocument();
    expect(payCol.getByText('expires 31/12/26')).toBeInTheDocument();

    fireEvent.click(payCol.getByRole('button', { name: /treatments/ }));
    expect(payCol.getByText('Manual Therapy: 3')).toBeInTheDocument();
    expect(payCol.getByText('IFT: 2')).toBeInTheDocument();

    fireEvent.click(payCol.getByRole('button', { name: '+1 more packages ▾' }));
    expect(payCol.getByText('Back 8-pack')).toBeInTheDocument();
  });

  it('renders schedule details with next appointment, +N more booked, and none fallback', () => {
    const { rerender } = render(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: false, canCollect: true }}
        payments={basePayments}
        packages={[]}
        schedule={baseSchedule}
        followUp={<span>Follow-up slot</span>}
        onBook={vi.fn()}
        stay={null}
        attention={null}
      />
    );

    const sched = within(screen.getByTestId('status-col-schedule'));
    expect(sched.getByText(/18 Nov at/)).toBeInTheDocument();
    expect(sched.getByText('+2 more booked')).toBeInTheDocument();
    expect(sched.getByText('Follow-up slot')).toBeInTheDocument();
    expect(sched.getByText(/6 in total/)).toBeInTheDocument();

    rerender(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: false, canCollect: true }}
        payments={basePayments}
        packages={[]}
        schedule={{ ...baseSchedule, next: undefined, nextMore: 0, lastVisit: undefined, totalVisits: 0 }}
        stay={null}
        attention={null}
      />
    );
    expect(within(screen.getByTestId('status-col-schedule')).queryByText('Next appointment')).toBeNull();
    expect(within(screen.getByTestId('status-col-schedule')).getByText('No visits yet')).toBeInTheDocument();
  });

  it('shows Needs attention only for clinical roles with singular/plural wording and batch visitIds', () => {
    const onReviewPain = vi.fn();
    const onOpenNotesTab = vi.fn();
    const { rerender } = render(
      <PatientStatusStrip
        patientId="p1"
        backTo="/patients"
        roles={{ clinical: true, canCollect: true }}
        payments={basePayments}
        packages={[]}
        schedule={baseSchedule}
        stay={<div>Stay details</div>}
        attention={{
          recentMissing: 1,
          olderMissing: 4,
          painToReview: true,
          batchVisitIds: ['v1'],
          onReviewPain,
          onOpenNotesTab,
        }}
      />
    );

    expect(screen.getByTestId('status-col-stay')).toHaveTextContent('Stay details');
    const attCol = screen.getByTestId('status-col-attention');
    expect(attCol).toHaveTextContent('1 visit in the last 30 days needs a note');
    const att = within(attCol);
    const addLink = att.getByRole('link', { name: 'Add notes' });
    expect(addLink).toHaveAttribute('data-search', JSON.stringify({ visitIds: ['v1'], from: '/patients' }));

    fireEvent.click(att.getByRole('button', { name: 'Notes tab →' }));
    expect(onOpenNotesTab).toHaveBeenCalledTimes(1);

    fireEvent.click(att.getByRole('button', { name: 'Review' }));
    expect(onReviewPain).toHaveBeenCalledTimes(1);

    // Plural wording when 2+ visits are missing notes.
    rerender(
      <PatientStatusStrip
        patientId="p1"
        backTo="/patients"
        roles={{ clinical: true, canCollect: true }}
        payments={basePayments}
        packages={[]}
        schedule={baseSchedule}
        stay={null}
        attention={{
          recentMissing: 2,
          olderMissing: 0,
          painToReview: false,
          batchVisitIds: ['v1', 'v2'],
          onReviewPain,
          onOpenNotesTab,
        }}
      />
    );
    expect(screen.getByTestId('status-col-attention')).toHaveTextContent('2 visits in the last 30 days need a note');

    // Front desk (clinical: false) never sees Needs attention.
    rerender(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: false, canCollect: true }}
        payments={basePayments}
        packages={[]}
        schedule={baseSchedule}
        stay={null}
        attention={{
          recentMissing: 2,
          olderMissing: 0,
          painToReview: false,
          batchVisitIds: ['v1', 'v2'],
          onReviewPain,
          onOpenNotesTab,
        }}
      />
    );
    expect(screen.queryByTestId('status-col-attention')).toBeNull();
    expect(screen.queryByTestId('status-col-stay')).toBeNull();
  });

  it('toggles mobile Billed & collected disclosure while keeping a single Collect button', () => {
    render(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: false, canCollect: true }}
        payments={{ ...basePayments, onCollect: vi.fn() }}
        packages={[]}
        schedule={null}
        stay={null}
        attention={null}
      />
    );

    const payCol = within(screen.getByTestId('status-col-payments'));
    expect(payCol.getAllByRole('button', { name: 'Collect ₹1,500' })).toHaveLength(1);
    const toggle = payCol.getByRole('button', { name: 'Show billed & collected' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(payCol.getByRole('button', { name: 'Hide billed & collected' })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('PatientStatusStrip: review fixes', () => {
  const full = (over: Partial<React.ComponentProps<typeof PatientStatusStrip>> = {}) => (
    <PatientStatusStrip
      patientId="p1"
      roles={{ clinical: true, canCollect: true }}
      payments={{ ...basePayments, onCollect: vi.fn() }}
      packages={[]}
      schedule={baseSchedule}
      stay={<span>stay body</span>}
      attention={null}
      {...over}
    />
  );

  it('labels Collect with the dues it will actually record when that differs from Outstanding', () => {
    render(full({ payments: { ...basePayments, collectDuePaise: 90000, onCollect: vi.fn() } }));
    expect(screen.getByRole('button', { name: 'Collect ₹900' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Collect ₹1,500' })).toBeNull();
  });

  it('"View in schedule" uses the clinic-zone date of an early-morning appointment (05:00 IST)', () => {
    const next = { ...baseSchedule.next, scheduledAt: '2026-12-01T23:30:00Z' } as Appointment; // 05:00 on 2 Dec in India
    render(full({ schedule: { ...baseSchedule, next } }));
    const link = screen.getByRole('link', { name: 'View in schedule →' });
    expect(JSON.parse(link.getAttribute('data-search') ?? '{}')).toEqual({ date: '2026-12-02' });
  });

  it('uses no divide-* rules; at the two-column width each cell has its own borders and a lone last cell spans both', () => {
    render(full());
    const pay = screen.getByTestId('status-col-payments');
    const sched = screen.getByTestId('status-col-schedule');
    const stay = screen.getByTestId('status-col-stay');
    expect(pay.parentElement?.className).not.toMatch(/divide-/);
    expect(pay.className).toContain('tab:border-r');
    expect(sched.className).toContain('tab:border-t-0');
    expect(stay.className).toContain('tab:border-t');
    expect(stay.className).toContain('tab:col-span-2');
  });

  it('stacks the money tiles 2-up when three or more columns share the row, and 3-up with fewer', () => {
    const { unmount } = render(full());
    expect(screen.getByTestId('payments-tiles').className).not.toContain('sm:grid-cols-3');
    unmount();
    render(full({ stay: null }));
    expect(screen.getByTestId('payments-tiles').className).toContain('sm:grid-cols-3');
  });

  it('lets the Collect pill wrap and makes the phone totals toggle a 44px control wired to what it shows', () => {
    render(full());
    const collect = screen.getByRole('button', { name: 'Collect ₹1,500' });
    expect(collect.className).toContain('whitespace-normal');
    expect(collect.parentElement?.className).toContain('flex-wrap');
    const toggle = screen.getByRole('button', { name: 'Show billed & collected' });
    expect(toggle.className).toContain('min-h-11');
    const ids = (toggle.getAttribute('aria-controls') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(document.getElementById(id)).not.toBeNull();
  });

  it('keeps each open package\'s session count and last visit under it', () => {
    render(full({ packages: [makePkg('a', { sessionsLogged: 4, lastVisitOn: '2026-11-28', daysSinceLastVisit: 2 })] }));
    expect(screen.getByTestId('package-last-visit')).toHaveTextContent('4 sessions · last 28/11 · 2 days ago');
  });
});

