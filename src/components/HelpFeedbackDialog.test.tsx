// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const invoke = vi.fn(async (..._: unknown[]) => ({ error: null as Error | null }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'City Clinic' }) }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1', email: 'a@example.com', user_metadata: {} } } }) }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ functions: { invoke } }) }));

import { HelpFeedbackDialog } from './HelpFeedbackDialog';
import { findGuides, GUIDES } from './helpGuides';

afterEach(() => {
  cleanup();
  invoke.mockClear();
});
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Help', () => {
  it('closed, it shows nothing', () => {
    expect(render(<HelpFeedbackDialog isOpen={false} onClose={() => {}} />).container).toBeEmptyDOMElement();
  });

  it('finds a guide by the words people use', () => {
    expect(findGuides('upgrade').map((g) => g.title)).toEqual(['See or change your plan']);
    expect(findGuides('notifications')[0].title).toBe('Turn on alerts');
    expect(findGuides('  ')).toHaveLength(GUIDES.length);
    render(<HelpFeedbackDialog isOpen onClose={() => {}} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search help' }), { target: { value: 'zebra' } });
    expect(screen.getByText('No guide for that yet. Ask us below.')).toBeInTheDocument();
  });

  it('asks for a call in the form the support mail already takes', async () => {
    render(<HelpFeedbackDialog isOpen start="call" onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'After 6' } });
    press('Send');
    expect(await screen.findByRole('status')).toHaveTextContent('Thank you.');
    expect(invoke).toHaveBeenCalledWith('brevo-mailer', { body: expect.objectContaining({ type: 'feedback', category: 'support', message: 'Topic: Setup call\n\nAfter 6', clinicId: 'c1' }) });
  });

  it('keeps what was written when it could not be sent', async () => {
    invoke.mockResolvedValueOnce({ error: new Error('down') });
    render(<HelpFeedbackDialog isOpen onClose={() => {}} />);
    press('Report a problem');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'It stopped' } });
    press('Send');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    expect(screen.getByRole('textbox')).toHaveValue('It stopped');
    expect(invoke.mock.calls[0][1]).toMatchObject({ body: { category: 'bug' } });
  });

  it('offers WhatsApp only once there is a number for it', () => {
    render(<HelpFeedbackDialog isOpen onClose={() => {}} />);
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
  });
});
