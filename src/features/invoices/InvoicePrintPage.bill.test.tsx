// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic, Invoice, InvoicePayment, Payment } from '@/domain/types';

const m = vi.hoisted(() => ({
  clinic: {} as Partial<Clinic>,
  invoice: {} as Partial<Invoice>,
  others: [] as Partial<Invoice>[],
  status: undefined as Partial<InvoicePayment> | undefined,
  payments: [] as Partial<Payment>[],
  phone: '+91 98765 43210' as string | null,
  create: vi.fn(),
  openChat: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useParams: () => ({ invoiceId: 'i1' }),
  useSearch: () => ({}),
}));
vi.mock('dexie-react-hooks', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useLiveQuery: (fn: () => unknown, deps: unknown[] = []) => {
      const [value, setValue] = useState<unknown>(undefined);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => void Promise.resolve(fn()).then(setValue), deps);
      return value;
    },
  };
});
vi.mock('@/app/clinicContext', () => ({ useClinic: () => m.clinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canBill: true, canEditSettings: true, invoicingOnPlan: true, entitlementsLoading: false, role: 'admin' }) }));
vi.mock('./useIsClinicAdmin', () => ({ useIsClinicAdmin: () => false }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicLogoUrl: (p: string | null | undefined) => (p ? `https://img/${p}` : null) }));
vi.mock('@/lib/notify', () => ({ notify: { error: m.error, info: vi.fn() } }));
vi.mock('@/lib/pdfShare', () => ({ openPatientWhatsAppChat: m.openChat, openWhatsAppWithText: vi.fn(), canShareFiles: () => false }));
vi.mock('@/services/billLinkService', async (original) => ({ ...(await original<object>()), billLinkService: { create: m.create } }));
vi.mock('@/features/patients/EditPatientModal', () => ({ EditPatientModal: () => <p>Edit patient</p> }));
vi.mock('@/services', () => ({
  advanceService: { openAdvancesWithBalance: async () => [] },
  paymentService: { invoiceBalance: async () => ({ paidPaise: 0 }) },
  repos: {
    invoices: { get: async (id: string) => (id === 'i1' ? m.invoice : undefined), list: async () => [m.invoice, ...m.others] },
    therapists: { list: async () => [{ id: 't1', name: 'Asha', registrationNo: 'R1' }] },
    invoicePayments: { getByInvoiceId: async () => m.status },
    visits: { listByInvoiceId: async () => [{ id: 'v1', patientId: 'p1' }] },
    payments: { listByVisit: async () => m.payments },
    patientAdvances: { get: async () => undefined },
    patients: { get: async () => ({ phone: m.phone }) },
  },
}));

import { BillReadyActions } from './BillReadyActions';
import { InvoicePrintPage } from './InvoicePrintPage';

const line = { serviceName: 'Exercise Therapy', sessionCount: 2, sessionDates: ['2026-12-01', '2026-12-03'], catalogPricePaise: 160000, adjustmentPaise: -20000, adjustmentReason: 'Owner’s friend', adjustmentReasons: ['Owner’s friend'], totalPaise: 140000, lineItemVersion: 2 as const, billedSessionCount: 2, authorizedSessionCount: null, ratePerSessionPaise: 80000, therapistIds: ['t1'] };

beforeEach(() => {
  m.clinic = { id: 'c1', name: 'Physio Clinic', tagline: 'Move well', address: '1 Road', phone: '040 1', email: 'a@b.c', gstNo: 'G1', logoPath: 'l.png', hasPartner: true, partnerHospitalName: 'City Hospital', partnerHospitalLogoPath: 'h.png', timezone: 'Asia/Kolkata', signaturePath: 's.png', signatoryName: 'Dr S', registrationNo: 'C9', registrationPrint: 'both' };
  m.invoice = {
    id: 'i1', clinicId: 'c1', invoiceNo: 'BM/26-27/0001', issuedAt: '2026-12-03T10:00:00Z', totalPaise: 140000, paymentMode: 'Cash', therapistId: 't1', supersedesInvoiceId: null,
    patientSnapshot: { name: 'Test Patient', mrno: 'P-1', age: 30, sex: 'M', phone: '+91 +91 98765 00000' } as Invoice['patientSnapshot'],
    lineItems: [line] as Invoice['lineItems'],
    clinicalSnapshot: { diagnosis: 'Knee pain', diagnosisIcdCode: 'M25.5', referringPhysician: 'Dr R', physicianRegistrationNo: 'X', placeOfService: 'clinic', treatmentPerformed: 'Exercise', sourceNoteId: 'note-9' } as Invoice['clinicalSnapshot'],
  };
  m.others = [];
  m.status = { status: 'outstanding' };
  m.payments = [{ id: 'pay1', visitId: 'v1', amountPaise: 50000, method: 'upi', receivedDate: '2026-12-03', reference: 'UTR1' } as Partial<Payment>];
  m.phone = '+91 98765 43210';
  m.create.mockReset().mockResolvedValue({ token: 'tok', expiresAt: '2027-01-30T10:00:00Z' });
  m.openChat.mockReset();
  m.error.mockReset();
});
afterEach(cleanup);

const button = () => screen.findByRole('button', { name: 'Send on WhatsApp' });


describe('InvoicePrintPage, Send on WhatsApp', () => {
  it("opens the patient's own chat with the bill's link, using their present number", async () => {
    render(<InvoicePrintPage />);
    const send = await button();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(m.openChat).toHaveBeenCalled());
    const [text, phone] = m.openChat.mock.calls[0];
    expect(phone).toBe('+91 98765 43210');
    expect(text).toContain('Bill BM/26-27/0001 for Test Patient');
    expect(text).toContain(`${window.location.origin}/b/tok`);
    expect(text).toContain("This link works until 30/01/27.");
  });

  it('sends only what the bill prints', async () => {
    render(<InvoicePrintPage />);
    const send = await button();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(m.create).toHaveBeenCalled());
    const [id, bill] = m.create.mock.calls[0];
    expect(id).toBe('i1');
    expect(bill).toMatchObject({ invoiceNo: 'BM/26-27/0001', totalPaise: 140000, status: 'partial' });
    const sent = JSON.stringify(bill);
    for (const hidden of ['Owner’s friend', 't1', 'note-9', 'pay1', 'p1']) expect(sent).not.toContain(`"${hidden}"`);
  });

  it('asks for the number of a patient without one, and makes no link', async () => {
    m.phone = null;
    m.invoice.patientSnapshot = { ...m.invoice.patientSnapshot!, phone: null };
    render(<InvoicePrintPage />);
    const send = await button();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    expect(await screen.findByText('Edit patient')).toBeInTheDocument();
    expect(m.create).not.toHaveBeenCalled();
  });

  it('says why when the link could not be made', async () => {
    m.create.mockRejectedValue(new Error('Sending a bill needs a connection. Reconnect and try again.'));
    render(<InvoicePrintPage />);
    const send = await button();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(m.error).toHaveBeenCalledWith('Sending a bill needs a connection. Reconnect and try again.'));
    expect(m.openChat).not.toHaveBeenCalled();
    expect(await button()).toBeEnabled();
  });

  it.each([
    ['voided', () => { m.status = { status: 'void' }; }],
    ['replaced', () => { m.others = [{ id: 'i2', invoiceNo: 'BM/26-27/0002', supersedesInvoiceId: 'i1' }]; }],
  ])('is not offered for a %s bill, which can still be shared as a PDF', async (_name, set) => {
    set();
    render(<InvoicePrintPage />);
    await screen.findByText(/VOID$|SUPERSEDED$/, { selector: 'dd' });
    expect(screen.queryByRole('button', { name: 'Send on WhatsApp' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share PDF' })).toBeInTheDocument();
  });
});

describe('BillReadyActions, right after a bill is given', () => {
  it('makes the link before the tap, so WhatsApp opens at once', async () => {
    render(<BillReadyActions invoiceId="i1" returnTo="/workspace" onDone={() => {}} />);
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    const send = await button();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    // Nothing awaited between the tap and the window: the browser would refuse a late one.
    expect(m.openChat).toHaveBeenCalledTimes(1);
    expect(m.openChat.mock.calls[0][0]).toContain('/b/tok');
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it('keeps quiet when the link could not be made early, and tries again on the tap', async () => {
    m.create.mockRejectedValueOnce(new Error('offline'));
    render(<BillReadyActions invoiceId="i1" returnTo="/workspace" onDone={() => {}} />);
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    expect(m.error).not.toHaveBeenCalled();
    fireEvent.click(await button());
    await waitFor(() => expect(m.openChat).toHaveBeenCalledTimes(1));
  });

  it('makes no link early for a patient without a number', async () => {
    m.phone = null;
    m.invoice.patientSnapshot = { ...m.invoice.patientSnapshot!, phone: null };
    render(<BillReadyActions invoiceId="i1" returnTo="/workspace" onDone={() => {}} />);
    expect(await screen.findByText(/No phone number on file/)).toBeInTheDocument();
    expect(m.create).not.toHaveBeenCalled();
  });
});

describe('InvoicePrintPage, Change bill', () => {
  it('holds the four ways to change a bill, each with what it does', async () => {
    render(<InvoicePrintPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Change bill/ }));
    for (const name of [/Edit insurance details/, /Add a missed visit.*replaces this one/, /Fix a wrong visit/, /Cancel this bill.*VOID/]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('is gone from a voided bill', async () => {
    m.status = { status: 'void' };
    render(<InvoicePrintPage />);
    await screen.findByText(/VOID$/, { selector: 'dd' });
    expect(screen.queryByRole('button', { name: /Change bill/ })).toBeNull();
  });
});
