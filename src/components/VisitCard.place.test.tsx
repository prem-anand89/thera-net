// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <a className={className}>{children}</a>
  ),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: false, canViewClinicalNotes: false }) }));

import { SharedVisitCard } from './VisitCard';
import type { VisitCardData } from './visit/types';

afterEach(cleanup);

const data = (over: Partial<VisitCardData>) =>
  ({
    visitId: 'v1',
    patientId: 'p1',
    patientName: 'Test Patient',
    mrno: 'P-1',
    visitDate: '2026-11-07',
    condition: null,
    serviceName: 'Exercise Therapy',
    sessionIndex: null,
    packageTotal: null,
    therapistName: 'Asha',
    treatmentNotes: null,
    treatmentNames: [],
    billPaise: 100000,
    collectedPaise: 0,
    paymentState: 'uninvoiced',
    canViewNotes: false,
    canAskForFeedback: false,
    needsNote: false,
    ...over,
  }) as unknown as VisitCardData;

function renderCard(d: VisitCardData) {
  render(<SharedVisitCard data={d} showDate showPatient={false} onInvoice={() => {}} onDelete={() => {}} />);
}

describe('SharedVisitCard status row', () => {
  it('holds only the payment and the note and feedback buttons; bill facts sit under the amount', () => {
    render(
      <SharedVisitCard
        data={data({ canViewNotes: true, needsNote: true, noteTarget: 'assessment', canAskForFeedback: true, invoiceId: 'i1', invoiceNo: 'INV-7', packageInvoicePending: true })}
        showDate
        showPatient={false}
        onInvoice={() => {}}
        onDelete={() => {}}
        onAskForFeedback={() => {}}
        canCollect={false}
      />
    );
    const row = screen.getByTestId('visit-card-actions');
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['+ Note ▾', '+ Feedback']);
    for (const text of ['INV-7', 'Not invoiced', 'Ask billing']) {
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(within(row).queryByText(text)).not.toBeInTheDocument();
    }
  });
  it('shows the Google review button in place of "Responded"', () => {
    const responded = { status: 'responded', googleReviewEligible: true } as unknown as VisitCardData['feedbackRequest'];
    render(
      <SharedVisitCard
        data={data({ canAskForFeedback: true, feedbackRequest: responded, googleReviewUrl: 'https://g.page/x' })}
        showDate
        showPatient={false}
        onInvoice={() => {}}
        onDelete={() => {}}
        onAskForGoogleReview={() => {}}
      />
    );
    expect(screen.getByRole('button', { name: '⭐ Review' })).toBeInTheDocument();
    expect(screen.queryByText('★ Responded')).not.toBeInTheDocument();
  });
});

describe('SharedVisitCard place', () => {
  it('shows the place inline with Service (without creating a separate Place row)', () => {
    renderCard(data({ placeLabel: 'Home visit' }));
    expect(screen.getByText('Home visit')).toBeInTheDocument();
    expect(screen.queryByText('Place')).not.toBeInTheDocument();
  });
  it('shows nothing for a clinic visit', () => {
    renderCard(data({ placeLabel: null }));
    expect(screen.queryByText('Home visit')).not.toBeInTheDocument();
    expect(screen.queryByText('Place')).not.toBeInTheDocument();
  });
  it('shows Inpatient for a ward visit inline with Service', () => {
    renderCard(data({ placeLabel: 'Inpatient' }));
    expect(screen.getByText('Inpatient')).toBeInTheDocument();
    expect(screen.queryByText('Place')).not.toBeInTheDocument();
  });
  it('allows long patient names to wrap rather than clipping/overlapping the bill amount', () => {
    render(
      <SharedVisitCard
        data={data({ patientName: 'Siva Venkata Subramanyam' })}
        showDate
        showPatient
        onInvoice={() => {}}
        onDelete={() => {}}
      />
    );
    const nameLink = screen.getByText('Siva Venkata Subramanyam');
    expect(nameLink.className).not.toContain('whitespace-nowrap');
    expect(nameLink.className).toContain('break-words');
  });
});

describe('SharedVisitCard bill link', () => {
  it('shows the bill number as a link only when the row carries one', () => {
    renderCard(data({ invoiceId: 'i1', invoiceNo: 'BM/26-27/0004' } as Partial<VisitCardData>));
    expect(screen.getByText('BM/26-27/0004')).toBeInTheDocument();
    cleanup();
    renderCard(data({ invoiceId: 'i1', invoiceNo: null } as Partial<VisitCardData>));
    expect(screen.queryByText('BM/26-27/0004')).not.toBeInTheDocument();
  });
});
