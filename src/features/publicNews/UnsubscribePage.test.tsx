// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: (...a: unknown[]) => rpc(...a) }) }));
vi.mock('@tanstack/react-router', () => ({ useParams: () => ({ messageId: 'm1' }) }));
const { UnsubscribePage } = await import('./UnsubscribePage');
afterEach(cleanup);

describe('stopping product news', () => {
  it('does nothing until pressed, stops, and can be undone', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    render(<UnsubscribePage />);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stop product news' }));
    expect(await screen.findByText('Product news is stopped')).toBeInTheDocument();
    expect(rpc).toHaveBeenLastCalledWith('set_product_news', { p_message: 'm1', p_stop: true });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Product news is on again')).toBeInTheDocument();
  });

  it('says so when the link is not one of ours, or the call fails', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('down') }).mockResolvedValueOnce({ data: false, error: null });
    render(<UnsubscribePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop product news' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop product news' }));
    expect(await screen.findByText('This link does not work')).toBeInTheDocument();
  });
});
