// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({ useParams: () => ({ token: 'tok' }) }));
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: (...a: unknown[]) => rpc(...a) }), publicLogoUrl: () => null }));

import { FeedbackFormPage } from './FeedbackFormPage';

afterEach(() => {
  cleanup();
  rpc.mockReset();
});

describe('FeedbackFormPage', () => {
  it('a dropped connection offers Try again and does not call the link expired', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } });
    rpc.mockResolvedValueOnce({ data: { clinicName: 'Sunrise', logoPath: null }, error: null });
    render(<FeedbackFormPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sunrise')).toBeInTheDocument();
  });

  it("the server's own refusal still reads as an invalid or expired link", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'This link is invalid or has expired.' } });
    render(<FeedbackFormPage />);
    expect(await screen.findByText(/invalid or has expired/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
