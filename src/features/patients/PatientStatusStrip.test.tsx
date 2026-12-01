// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Appointment } from '@/domain/types';
import type { OpenPackageRow } from '@/services/dashboardService';
import { PatientStatusStrip } from './PatientStatusStrip';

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
        roles={{ clinical: true, canCollect: true, canBill: true }}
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
        roles={{ clinical: true, canCollect: true, canBill: true }}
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
        roles={{ clinical: true, canCollect: false, canBill: true }}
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
        roles={{ clinical: true, canCollect: true, canBill: true }}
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
        roles={{ clinical: false, canCollect: true, canBill: true }}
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
        roles={{ clinical: false, canCollect: true, canBill: true }}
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
        roles={{ clinical: true, canCollect: true, canBill: true }}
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
    expect(attCol).toHaveTextContent('1 visit this month has no note');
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
        roles={{ clinical: true, canCollect: true, canBill: true }}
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
    expect(screen.getByTestId('status-col-attention')).toHaveTextContent('2 visits this month have no note');

    // Front desk (clinical: false) never sees Needs attention.
    rerender(
      <PatientStatusStrip
        patientId="p1"
        roles={{ clinical: false, canCollect: true, canBill: true }}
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
        roles={{ clinical: false, canCollect: true, canBill: true }}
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
