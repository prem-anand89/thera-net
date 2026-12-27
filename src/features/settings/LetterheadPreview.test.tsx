// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LetterheadPreview } from './LetterheadPreview';
import type { Clinic } from '@/domain/types';

const mockClinic = {
  id: 'c1',
  name: 'Real Clinic Name',
  address: 'Real Address',
  phone: '1234567890',
  email: 'real@example.com',
  gstNo: 'GST123',
  partnerHospitalName: 'Partner Hospital',
  logoPath: 'real-logo.png',
  signaturePath: null,
  clinicType: 'individual',
  partnerHospitalLogoPath: null,
  invoicingAccess: 'everyone' as const,
  invoicePrefix: 'INV',
  billingEnabled: true,
  invoicePolicy: 'on_request' as const,
  fyStartMonth: 4,
  clinicalDocsEnabled: false,
};

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic as unknown as Clinic,
}));

describe('LetterheadPreview', () => {
  beforeEach(() => {
    global.ResizeObserver = vi.fn().mockImplementation(() => ({
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('renders clinic name and address from draft', () => {
    render(
      <LetterheadPreview
        draft={{
          name: 'Draft Clinic',
          address: 'Draft Address',
          phone: null,
          email: null,
          gstNo: null,
          partnerHospitalName: null,
        }}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );

    expect(screen.getByText('Draft Clinic')).toBeInTheDocument();
    expect(screen.getByText('Draft Address')).toBeInTheDocument();
  });

  it('shows placeholder when draft name is empty', () => {
    render(
      <LetterheadPreview
        draft={{
          name: '',
          address: null,
          phone: null,
          email: null,
          gstNo: null,
          partnerHospitalName: null,
        }}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );

    expect(screen.getByText('Your clinic name')).toBeInTheDocument();
  });

  it('shows logo img only when logoUrl is provided', () => {
    const { rerender } = render(
      <LetterheadPreview
        draft={{ name: 'Draft Clinic', address: null, phone: null, email: null, gstNo: null, partnerHospitalName: null }}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );

    expect(screen.queryByRole('presentation', { hidden: true })).not.toBeInTheDocument();

    rerender(
      <LetterheadPreview
        draft={{ name: 'Draft Clinic', address: null, phone: null, email: null, gstNo: null, partnerHospitalName: null }}
        logoUrl="https://example.com/logo.png"
        partnerLogoUrl={null}
      />
    );

    const logo = screen.getByRole('presentation', { hidden: true });
    expect(logo).toBeInTheDocument();
    expect(logo).toHaveAttribute('src', 'https://example.com/logo.png');
  });

  it('lays the letterhead out as a full page whatever the screen width', () => {
    const { container } = render(
      <LetterheadPreview draft={{ ...mockClinic, tagline: null } as unknown as Clinic} logoUrl={null} partnerLogoUrl={null} />
    );
    const header = container.querySelector('header')!;
    expect(header.closest('.doc-fixed-page')).not.toBeNull();
    // `sm:` follows the phone's width, not the page's, and would drop the address under the logo.
    expect(container.querySelector('.doc-fixed-page')!.innerHTML).not.toMatch(/[\s"]sm:/);
  });

  describe('measuring its own size', () => {
    const observers: { run: () => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
    const draft = { name: 'Draft', address: null, phone: null, email: null, gstNo: null, partnerHospitalName: null };
    const preview = (expanded = false) => <LetterheadPreview draft={draft} logoUrl={null} partnerLogoUrl={null} expanded={expanded} />;
    beforeEach(() => {
      observers.length = 0;
      global.ResizeObserver = vi.fn().mockImplementation((run: () => void) => {
        const disconnect = vi.fn();
        observers.push({ run, disconnect });
        return { observe: vi.fn(), unobserve: vi.fn(), disconnect };
      });
    });

    it('a measurement that arrives after the preview is gone does nothing', () => {
      const view = render(preview(true));
      expect(observers).toHaveLength(2);
      view.unmount();
      for (const o of observers) expect(o.run).not.toThrow();
    });

    it('the expanded page keeps one observer while it is open, and stops it when it closes', () => {
      const view = render(preview(true));
      view.rerender(preview(true));
      view.rerender(preview(true));
      expect(observers).toHaveLength(2);
      view.rerender(preview(false));
      expect(observers.filter((o) => o.disconnect.mock.calls.length > 0)).toHaveLength(1);
    });
  });
});
