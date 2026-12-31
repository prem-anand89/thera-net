// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { BillView } from '@/features/invoices/billView';

const m = vi.hoisted(() => ({ rpc: vi.fn(), pdf: vi.fn(), download: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useParams: () => ({ token: 'tok' }) }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: m.rpc }), publicLogoUrl: () => null }));
vi.mock('@/lib/pdfShare', () => ({ renderElementToPdf: m.pdf, downloadFile: m.download, telHref: (p: string) => `tel:${p}` }));

import { SharedBillPage } from './SharedBillPage';

const bill: BillView = {
  invoiceNo: 'BM/26-27/0001', totalPaise: 70000, issuedOn: '2026-12-31', asOf: '2026-12-31', status: 'due',
  clinic: { name: 'Physio Clinic', tagline: null, address: null, phone: null, email: null, gstNo: null, hasPartner: false, partnerHospitalName: null },
  logoPath: null, partnerLogoPath: null, signaturePath: null, signerName: null, signerDetail: null,
  patient: { name: 'Test Patient', mrno: 'P-1', ageSex: null, phone: null }, therapists: ['Asha'], clinicalLeft: [], clinicalRight: [],
  lines: [{ serviceName: 'Initial Consultation', sessionCount: 1, sessionDates: ['2026-12-31'], catalogPricePaise: 70000, adjustmentPaise: 0, adjustmentReason: null, totalPaise: 70000, lineItemVersion: 2, ratePerSessionPaise: 70000 }],
  ledger: { rows: [], grossPaise: 70000, paidPaise: 0, balancePaise: 70000, excessPaise: 0 },
};
const answers = (data: unknown) => m.rpc.mockResolvedValue({ data, error: null });

beforeEach(() => {
  m.rpc.mockReset();
  m.pdf.mockReset().mockResolvedValue(new File(['x'], 'x.pdf'));
  m.download.mockReset();
});
afterEach(cleanup);

describe('SharedBillPage', () => {
  it('shows the bill, says when the link ends, and saves the PDF', async () => {
    answers({ state: 'open', bill, expiresAt: '2027-01-30T10:00:00Z' });
    render(<SharedBillPage />);
    expect(await screen.findByText('Initial Consultation')).toBeInTheDocument();
    expect(m.rpc).toHaveBeenCalledWith('get_shared_bill', { p_token: 'tok' });
    expect(screen.getByText(/This link works until 30\/01\/27/)).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    fireEvent.click(screen.getByRole('button', { name: 'Save PDF' }));
    await waitFor(() => expect(m.download).toHaveBeenCalled());
    expect(m.pdf.mock.calls[0][1]).toBe('BM-26-27-0001.pdf');
  });

  it('a phone shows the whole A4 page, shrunk to its width, not a rearranged bill', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(397);
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1123);
    answers({ state: 'open', bill, expiresAt: '2027-01-30T10:00:00Z' });
    render(<SharedBillPage />);
    const page = (await screen.findByText('Initial Consultation')).closest('.doc-fixed-page') as HTMLElement;
    expect(page.parentElement).toHaveStyle({ transform: 'scale(0.5)' });
    expect(page.parentElement?.parentElement).toHaveStyle({ height: '562px' });
    // `sm:` follows the phone's width, not the page's.
    expect(page.outerHTML).not.toMatch(/[\s"]sm:/);
    width.mockRestore();
    height.mockRestore();
  });

  it('says so when the bill was voided or replaced, without showing it', async () => {
    answers({ state: 'withdrawn', clinicName: 'Physio Clinic', clinicPhone: '040 1' });
    render(<SharedBillPage />);
    expect(await screen.findByText('This bill has changed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Call 040 1' })).toHaveAttribute('href', 'tel:040 1');
    expect(screen.queryByRole('button', { name: 'Save PDF' })).not.toBeInTheDocument();
  });

  it('says when the link has ended', async () => {
    answers({ state: 'ended' });
    render(<SharedBillPage />);
    expect(await screen.findByText('This link has ended')).toBeInTheDocument();
  });

  it('a dropped connection offers another try, and is not called ended', async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    render(<SharedBillPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    answers({ state: 'open', bill, expiresAt: '2027-01-30T10:00:00Z' });
    await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2));
  });
});
