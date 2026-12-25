// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VisitLoggedCard, type VisitLoggedCardProps } from './VisitLoggedCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className, ...rest }: { to: string; children: React.ReactNode; className?: string; 'data-testid'?: string }) => (
    <a href={to} className={className} data-testid={rest['data-testid']}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

function baseSaved() {
  return {
    visitId: 'visit-123',
    patientId: 'patient-456',
    patientName: 'Eeshaan Sharma',
    patientPhone: '9876543210',
    serviceLabel: 'Physiotherapy Assessment',
    isPackage: false,
    alreadyCollected: true,
    collectedLabel: 'UPI',
    therapistId: 'therapist-789',
    billPaise: 150000,
    visitDate: '2026-10-25',
    mrno: '1042',
  };
}

function renderCard(props: Partial<VisitLoggedCardProps> = {}) {
  const defaultProps: VisitLoggedCardProps = {
    justSaved: {
      visitId: 'visit-123',
      patientId: 'patient-456',
      patientName: 'Eeshaan Sharma',
      patientPhone: '9876543210',
      serviceLabel: 'Physiotherapy Assessment',
      isPackage: false,
      alreadyCollected: true,
      collectedLabel: 'UPI',
      therapistId: 'therapist-789',
      billPaise: 150000,
      visitDate: '2026-10-25',
      mrno: '1042',
    },
    therapistName: 'Dr. Anand',
    paymentDue: 0,
    canBill: true,
    clinicalDocsEnabled: true,
    enablePatientComms: true,
    feedbackRequested: false,
    onRequestFeedback: vi.fn(),
    onTakePayment: vi.fn(),
    onGiveBill: vi.fn(),
    onNewVisitSamePatient: vi.fn(),
    onNewVisitNextPatient: vi.fn(),
    onDone: vi.fn(),
    ...props,
  };

  return { ...render(<VisitLoggedCard {...defaultProps} />), props: defaultProps };
}

describe('VisitLoggedCard', () => {
  it('renders receipt summary with patient, service, date, and therapist', () => {
    renderCard();

    expect(screen.getByRole('heading', { name: 'Visit logged' })).toBeInTheDocument();
    expect(screen.getByText('Eeshaan Sharma')).toBeInTheDocument();
    expect(screen.getByText('Patient ID 1042')).toBeInTheDocument();
    expect(screen.getByText('Physiotherapy Assessment')).toBeInTheDocument();
    expect(screen.getByText('25 Oct 2026')).toBeInTheDocument();
    expect(screen.getByText('Dr. Anand')).toBeInTheDocument();

    const collectedLine = screen.getByTestId('collected-line');
    expect(collectedLine).toHaveTextContent('₹1,500 collected · UPI');
  });

  it('renders payment due badge and take payment button when payment is pending', () => {
    const onTakePayment = vi.fn();
    renderCard({
      paymentDue: 150000,
      justSaved: {
        visitId: 'visit-123',
        patientId: 'patient-456',
        patientName: 'Eeshaan Sharma',
        patientPhone: '9876543210',
        serviceLabel: 'Physiotherapy Assessment',
        isPackage: false,
        alreadyCollected: false,
        therapistId: 'therapist-789',
        billPaise: 150000,
        visitDate: '2026-10-25',
        mrno: '1042',
      },
      onTakePayment,
    });

    expect(screen.getByText('Payment due · ₹1,500')).toBeInTheDocument();
    const takePaymentBtn = screen.getByRole('button', { name: /Take payment · ₹1,500/ });
    expect(takePaymentBtn).toBeInTheDocument();
    fireEvent.click(takePaymentBtn);
    expect(onTakePayment).toHaveBeenCalledTimes(1);
  });

  it('shows clinical docs link when enabled, and hides when disabled', () => {
    const { rerender, props } = renderCard({ clinicalDocsEnabled: true });
    expect(screen.getByTestId('clinical-note-link')).toHaveTextContent('Add clinical note');

    rerender(<VisitLoggedCard {...props} clinicalDocsEnabled={false} />);
    expect(screen.queryByTestId('clinical-note-link')).not.toBeInTheDocument();
  });

  it('opens a session note for a follow-up and the full assessment otherwise, as the main button or a tile', () => {
    const { rerender, props } = renderCard({ clinicalDocsEnabled: true, noteTarget: 'session' });
    const link = () => screen.getByTestId('clinical-note-link');
    expect(link()).toHaveTextContent('Add session note');
    expect(link()).toHaveAttribute('href', '/patients/$patientId/notes/new-session');
    rerender(<VisitLoggedCard {...props} noteTarget="session" paymentDue={5000} canBill />);
    expect(link()).toHaveTextContent('Add note');
    expect(link()).toHaveAttribute('href', '/patients/$patientId/notes/new-session');
    rerender(<VisitLoggedCard {...props} noteTarget="assessment" />);
    expect(link()).toHaveAttribute('href', '/patients/$patientId/notes/new');
    rerender(<VisitLoggedCard {...props} noteTarget="assessment" paymentDue={5000} />);
    expect(link()).toHaveTextContent('Assessment');
  });

  it('a visit the clinic wants no reminder for keeps the note as a tile, so the bill leads', () => {
    renderCard({ clinicalDocsEnabled: true, noteTarget: 'session', noteDue: false, canBill: true });
    expect(screen.getByTestId('clinical-note-link')).toHaveTextContent('Add note');
    expect(screen.getAllByRole('button', { name: 'Give bill' })).toHaveLength(1);
  });

  it('a first visit also offers a quick note; a follow-up does not', () => {
    const { rerender, props } = renderCard({ clinicalDocsEnabled: true, noteTarget: 'assessment' });
    expect(screen.getByTestId('quick-note-link')).toHaveAttribute('href', '/patients/$patientId/notes/new-session');
    rerender(<VisitLoggedCard {...props} noteTarget="session" />);
    expect(screen.queryByTestId('quick-note-link')).toBeNull();
  });

  it('no Give bill for a free visit', () => {
    renderCard({ justSaved: { ...baseSaved(), billPaise: 0, alreadyCollected: false }, clinicalDocsEnabled: false });
    expect(screen.queryByRole('button', { name: /Give bill/ })).not.toBeInTheDocument();
  });

  it('Give bill still shows for a priced visit and for a package continuation', () => {
    const { unmount } = renderCard({ justSaved: baseSaved(), clinicalDocsEnabled: false });
    expect(screen.getByRole('button', { name: /Give bill/ })).toBeInTheDocument();
    unmount();
    renderCard({
      justSaved: { ...baseSaved(), billPaise: 0, isPackage: true, packageSessionNumber: 2, packageTotalSessions: 5 },
      clinicalDocsEnabled: false,
    });
    expect(screen.getByRole('button', { name: /Give bill/ })).toBeInTheDocument();
  });

  it('handles give bill button', () => {
    const onGiveBill = vi.fn();
    renderCard({ canBill: true, onGiveBill });

    const billBtn = screen.getByRole('button', { name: 'Give bill' });
    fireEvent.click(billBtn);
    expect(onGiveBill).toHaveBeenCalledTimes(1);
  });

  it('handles feedback / review button states', () => {
    const onRequestFeedback = vi.fn();
    const { rerender, props } = renderCard({
      enablePatientComms: true,
      feedbackRequested: false,
      onRequestFeedback,
    });

    const reviewBtn = screen.getByRole('button', { name: 'Request review' });
    fireEvent.click(reviewBtn);
    expect(onRequestFeedback).toHaveBeenCalledTimes(1);

    rerender(<VisitLoggedCard {...props} feedbackRequested={true} />);
    expect(screen.getByRole('button', { name: 'Review requested ✓' })).toBeDisabled();
  });

  it('calls onNewVisitSamePatient when clicking another visit for same patient', () => {
    const onNewVisitSamePatient = vi.fn();
    renderCard({ onNewVisitSamePatient });

    const btn = screen.getByRole('button', { name: 'Another visit for Eeshaan' });
    fireEvent.click(btn);
    expect(onNewVisitSamePatient).toHaveBeenCalledTimes(1);
  });

  it('calls onNewVisitNextPatient when clicking log visit for next patient', () => {
    const onNewVisitNextPatient = vi.fn();
    renderCard({ onNewVisitNextPatient });

    const btn = screen.getByRole('button', { name: 'Log visit for next patient' });
    fireEvent.click(btn);
    expect(onNewVisitNextPatient).toHaveBeenCalledTimes(1);
  });

  it('calls onDone when clicking Done button at the bottom', () => {
    const onDone = vi.fn();
    renderCard({ onDone });

    const doneBtn = screen.getByRole('button', { name: 'Done' });
    fireEvent.click(doneBtn);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  describe('one solid button at a time', () => {
    const solid = (el: HTMLElement) => el.className.includes('bg-[var(--teal)]');
    const base = {
      justSaved: {
        visitId: 'v', patientId: 'p', patientName: 'Eeshaan Sharma', patientPhone: null, serviceLabel: 'Assessment',
        isPackage: false, alreadyCollected: false, therapistId: 't', billPaise: 150000, visitDate: '2026-10-25', mrno: '1042',
      },
    };

    it('payment owed: only Take payment is solid', () => {
      renderCard({ ...base, paymentDue: 150000 });
      expect(solid(screen.getByRole('button', { name: /Take payment/ }))).toBe(true);
      expect(solid(screen.getByTestId('clinical-note-link'))).toBe(false);
    });

    it('nothing owed: the note is solid, Give bill is not', () => {
      renderCard({ justSaved: { ...base.justSaved, alreadyCollected: true } });
      expect(solid(screen.getByTestId('clinical-note-link'))).toBe(true);
      expect(solid(screen.getByRole('button', { name: /Give bill/ }))).toBe(false);
    });

    it('no clinical notes: Give bill is the solid one', () => {
      renderCard({ justSaved: { ...base.justSaved, alreadyCollected: true }, clinicalDocsEnabled: false });
      expect(solid(screen.getByRole('button', { name: /Give bill/ }))).toBe(true);
    });
  });

  it('does not say "Settled" for a visit billed elsewhere', () => {
    renderCard({
      justSaved: {
        visitId: 'v', patientId: 'p', patientName: 'Eeshaan Sharma', patientPhone: null, serviceLabel: 'Assessment',
        isPackage: false, alreadyCollected: false, therapistId: 't', billPaise: 150000, visitDate: '2026-10-25', mrno: '1042',
      },
    });
    expect(screen.queryByText('Settled')).toBeNull();
    expect(screen.getByText('Billing handled separately')).toBeInTheDocument();
  });

  it('sizes the action tiles to how many there are, so none sits alone on a second row', () => {
    const grid = () => screen.getByRole('button', { name: 'Another visit for Eeshaan' }).parentElement!;
    // note is the hero (docs on, nothing owed): bill + review + another visit = 3
    renderCard({ noteTarget: 'session' });
    expect(grid().className).toContain('grid-cols-3');
    cleanup();
    // without the review request: bill + another visit = 2
    renderCard({ enablePatientComms: false, noteTarget: 'session' });
    expect(grid().className).toContain('grid-cols-2');
    cleanup();
    // payment hero: note + bill + review + another = 4 -> two by two on a phone
    renderCard({ paymentDue: 50000, noteTarget: 'session' });
    expect(grid().className).toContain('grid-cols-2');
    expect(grid().className).toContain('sm:grid-cols-4');
    cleanup();
    // first visit: the quick note makes 5 -> three and two
    renderCard({ paymentDue: 50000 });
    expect(grid().className).toContain('grid-cols-3');
  });

  it('calls onEdit when the Edit button is clicked', () => {
    const onEdit = vi.fn();
    renderCard({ onEdit });
    const editBtn = screen.getByRole('button', { name: 'Edit visit' });
    expect(editBtn).toBeInTheDocument();
    fireEvent.click(editBtn);
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  describe('after the bill is edited (payments on record decide)', () => {
    const saved = (over = {}) => ({
      visitId: 'v', patientId: 'p', patientName: 'Eeshaan Sharma', patientPhone: null, serviceLabel: 'Assessment',
      isPackage: false, alreadyCollected: false, therapistId: 't', billPaise: 200000, visitDate: '2026-10-25', mrno: '1042',
      ...over,
    });

    it('a bill raised after payment shows what is still owed, not "collected" for the new total', () => {
      renderCard({ justSaved: saved(), paymentDue: 50000, receivedPaise: 150000 });
      expect(screen.getByText(/Payment due · ₹500/)).toBeInTheDocument();
      expect(screen.getByText(/paid ₹1,500/)).toBeInTheDocument();
      expect(screen.queryByTestId('collected-line')).toBeNull();
    });

    it('a fully paid, edited visit still reads collected, for the amount received', () => {
      renderCard({ justSaved: saved({ billPaise: 150000 }), paymentDue: 0, receivedPaise: 150000 });
      expect(screen.getByTestId('collected-line')).toHaveTextContent('✓ ₹1,500 collected');
    });
  });

  it('shows Edit only when an edit handler is given (the page withholds it from who cannot save)', () => {
    renderCard({ onEdit: undefined });
    expect(screen.queryByRole('button', { name: 'Edit visit' })).toBeNull();
    const onEdit = vi.fn();
    cleanup();
    renderCard({ onEdit });
    fireEvent.click(screen.getByRole('button', { name: 'Edit visit' }));
    expect(onEdit).toHaveBeenCalled();
  });

  it('renders package progress with session number and total sessions', () => {
    renderCard({
      justSaved: {
        visitId: 'v-pkg',
        patientId: 'p-1',
        patientName: 'Ram Kumar',
        patientPhone: '9876543210',
        serviceLabel: 'Manual Therapy 3d',
        isPackage: true,
        packageSessionNumber: 2,
        packageTotalSessions: 3,
        alreadyCollected: false,
        therapistId: 't-1',
        billPaise: 0,
        visitDate: '2026-10-28',
        mrno: 'A26-0024',
      },
    });

    expect(screen.getByText('Package session (2 of 3) · ₹0')).toBeInTheDocument();
  });

  it('formats repeated service names cleanly as count (e.g. Manual Therapy (×2))', () => {
    renderCard({
      justSaved: {
        visitId: 'v-repeat',
        patientId: 'p-1',
        patientName: 'Aaron',
        patientPhone: null,
        serviceLabel: 'Manual Therapy + Manual Therapy',
        isPackage: false,
        alreadyCollected: true,
        therapistId: 't-1',
        billPaise: 130000,
        visitDate: '2026-10-28',
        mrno: '2345',
      },
      therapistName: 'Prem Anand',
    });

    expect(screen.getByText('Manual Therapy (×2)')).toBeInTheDocument();
  });

  it('shows the bill lock it is given, once', () => {
    renderCard({ canBill: false, billLock: <button type="button">Send a bill with Solo</button> });
    expect(screen.getAllByRole('button', { name: 'Send a bill with Solo' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Give bill' })).toBeNull();
  });
});
