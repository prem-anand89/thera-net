// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search, className }: { children: React.ReactNode; to: string; search?: Record<string, unknown>; className?: string }) => (
    <a href={to} data-search={JSON.stringify(search)} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useParams: () => ({ invoiceId: 'inv-1' }),
  useSearch: () => ({}),
}));

import { MissingClinicAddressNotice } from './InvoicePrintPage';

afterEach(cleanup);

describe('MissingClinicAddressNotice (InvoicePrintPage)', () => {
  it('shows a print-hidden link to Settings → General when clinic.address is empty or blank', () => {
    const { container, rerender } = render(<MissingClinicAddressNotice address={null} />);
    const link = screen.getByRole('link', { name: 'Add your clinic address and logo so they appear on bills →' });
    expect(link).toHaveAttribute('href', '/settings');
    expect(JSON.parse(link.getAttribute('data-search')!)).toEqual({ tab: 'general' });
    // Wrapper hides the prompt in browser print output
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain('print:hidden');
    expect(wrapper.className).toContain('no-print');

    rerender(<MissingClinicAddressNotice address="   " />);
    expect(screen.getByRole('link', { name: /Add your clinic address and logo/ })).toBeInTheDocument();
  });

  it('renders nothing for someone who cannot edit Settings, even with no address', () => {
    const { container } = render(<MissingClinicAddressNotice address={null} canEditSettings={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing once clinic.address is set', () => {
    const { container } = render(<MissingClinicAddressNotice address="1 Main Road" />);
    expect(container).toBeEmptyDOMElement();
  });
});
