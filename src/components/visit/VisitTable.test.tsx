// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search, onClick }: { children: React.ReactNode; to?: string; onClick?: () => void; search?: { visitId?: string } }) => <a href={`${to}?visitId=${search?.visitId}`} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>,
}));

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Clinic' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: false, canViewClinicalNotes: false }) }));

import { VisitTable } from './VisitTable';
import type { VisitCardData } from './types';

afterEach(cleanup);

const row = (over: Partial<VisitCardData>) =>
  ({
    visitId: 'v1',
    patientId: 'p1',
    patientName: 'Test Patient',
    visitDate: '2026-11-07',
    billPaise: 100000,
    collectedPaise: 0,
    paymentState: 'uninvoiced',
    serviceNames: ['Exercise Therapy'],
    treatmentNames: [],
    canViewNotes: false,
    canAskForFeedback: false,
    needsNote: false,
    ...over,
  }) as unknown as VisitCardData;

const columnPrefs = { therapist: true, condition: true, treatments: true, service: true } as never;

function renderTable(rows: VisitCardData[]) {
  render(
    <VisitTable
      rows={rows}
      showDate
      showPatient
      columnPrefs={columnPrefs}
      onColumnPrefsChange={() => {}}
      onInvoice={() => {}}
      onDelete={() => {}}
      onAskForFeedback={() => {}}
      canInvoice
    />
  );
}

describe('VisitTable Actions column', () => {
  it('is left out when nobody on screen can use the note or feedback links', () => {
    renderTable([row({})]);
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
  });

  it('shows for front desk once feedback may be asked, with the Feedback button', () => {
    renderTable([row({ canAskForFeedback: true })]);
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Feedback' })).toBeInTheDocument();
  });

  it('shows when notes can be viewed', () => {
    renderTable([row({ canViewNotes: true })]);
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
  });
});

describe('VisitTable place', () => {
  it('names the place under the service when the row carries one, and says nothing otherwise', () => {
    renderTable([row({ serviceName: 'Exercise Therapy', placeLabel: 'Home visit' })]);
    expect(screen.getByText('Home visit')).toBeInTheDocument();
    cleanup();
    renderTable([row({ serviceName: 'Exercise Therapy', placeLabel: null })]);
    expect(screen.queryByText('Home visit')).not.toBeInTheDocument();
  });
});

describe('VisitTable bill link', () => {
  it('shows the bill number when the row carries one, and not otherwise', () => {
    renderTable([row({ invoiceId: 'i1', invoiceNo: 'BM/26-27/0004', paymentState: 'paid' } as Partial<VisitCardData>)]);
    expect(screen.getByText('BM/26-27/0004')).toBeInTheDocument();
    cleanup();
    renderTable([row({ invoiceId: 'i1', invoiceNo: null, paymentState: 'paid' } as Partial<VisitCardData>)]);
    expect(screen.queryByText('BM/26-27/0004')).not.toBeInTheDocument();
  });
});

describe('VisitTable action pills', () => {
  it('use the compact ladder: feedback is the accent pill (teal outline, about 24px tall)', () => {
    renderTable([row({ canAskForFeedback: true })]);
    const pill = screen.getByRole('button', { name: '+ Feedback' });
    expect(pill.className).toContain('border-[var(--teal)]');
    expect(pill.className).toContain('min-h-6');
  });

  it('keeps a first visit to two buttons: + Note opens Assessment or Quick note, beside + Feedback', () => {
    renderTable([row({ canViewNotes: true, needsNote: true, noteTarget: 'assessment', canAskForFeedback: true })]);
    expect(screen.queryByText('Quick note')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Feedback' })).toBeInTheDocument();
    const note = screen.getByRole('button', { name: '+ Note' });
    fireEvent.click(note);
    expect(note).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Quick note' })).toHaveAttribute('href', '/patients/$patientId/notes/new-session?visitId=v1');
    fireEvent.click(screen.getByRole('link', { name: 'Assessment' }));
    expect(screen.queryByText('Quick note')).not.toBeInTheDocument();
  });

  it('opens a follow-up session note straight away, with no menu', () => {
    renderTable([row({ canViewNotes: true, needsNote: true, noteTarget: 'session' })]);
    expect(screen.getByRole('link', { name: '+ Session note' })).toBeInTheDocument();
  });
});

describe('VisitTable missing condition or treatment', () => {
  const show = (over: Partial<VisitCardData>, onAddDetails = vi.fn()) => {
    render(
      <VisitTable
        rows={[row({ condition: null, treatmentNotes: null, canViewNotes: true, canEdit: true, ...over })]}
        showDate
        showPatient
        columnPrefs={columnPrefs}
        onColumnPrefsChange={() => {}}
        onInvoice={() => {}}
        onDelete={() => {}}
        canInvoice
        onAddDetails={onAddDetails}
      />
    );
    return onAddDetails;
  };

  it('offers each one in its own column', () => {
    const open = show({});
    fireEvent.click(screen.getByRole('button', { name: '+ Condition for Test Patient' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '+ Treatment for Test Patient' })).toBeInTheDocument();
  });

  it('offers only what is missing, and nothing on a complete visit', () => {
    show({ condition: 'Knee pain' });
    expect(screen.queryByRole('button', { name: /^\+ Condition/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^\+ Treatment/ })).toBeInTheDocument();
    cleanup();
    show({ condition: 'Knee pain', treatmentNotes: 'FM' });
    expect(screen.queryByRole('button', { name: /^\+ (Condition|Treatment|Details)/ })).toBeNull();
  });

  it('offers nothing to the front desk or to someone who may not change the visit', () => {
    show({ canViewNotes: false });
    expect(screen.queryByRole('button', { name: /^\+ (Condition|Treatment|Details)/ })).toBeNull();
    cleanup();
    show({ canEdit: false });
    expect(screen.queryByRole('button', { name: /^\+ (Condition|Treatment|Details)/ })).toBeNull();
  });
});
