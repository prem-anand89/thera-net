// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import type { PendingNotes } from '@/domain/pendingNotes';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search, params, className, title }: { children: React.ReactNode; to?: string; search?: unknown; params?: unknown; className?: string; title?: string }) => (
    <a href={to ?? '#'} className={className} title={title} data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>
      {children}
    </a>
  ),
}));

import { PendingNotesSheet } from './PendingNotesSheet';

const names: Record<string, string> = { p1: 'Asha Rao', p2: 'Ravi Kumar', p3: 'Meena Iyer' };
const base: PendingNotes = {
  drafts: [
    { noteId: 'n1', patientId: 'p3', noteMode: 'session', updatedAt: '2026-11-29T08:00:00Z' },
    { noteId: 'n2', patientId: 'p2', noteMode: 'assessment', updatedAt: '2026-11-20T08:00:00Z' },
  ],
  visits: [
    { visitId: 'v1', patientId: 'p1', visitDate: '2026-11-30', target: 'session' },
    { visitId: 'v2', patientId: 'p1', visitDate: '2026-11-28', target: 'session' },
    { visitId: 'v3', patientId: 'p2', visitDate: '2026-11-27', target: 'assessment' },
  ],
  olderCount: 0,
  total: 5,
};
const renderSheet = (pending: PendingNotes) =>
  render(<PendingNotesSheet open onClose={() => undefined} pending={pending} patientNameOf={(id) => names[id] ?? 'Patient'} timeZone="Asia/Kolkata" />);
const search = (el: HTMLElement) => JSON.parse(el.getAttribute('data-search') ?? 'null');

describe('PendingNotesSheet', () => {
  it('shows the day a draft was saved in the clinic zone, not UTC', () => {
    renderSheet({ ...base, drafts: [{ ...base.drafts[0], updatedAt: '2026-11-29T20:00:00Z' }], visits: [] });
    expect(screen.getByText(/saved 30\/11/)).toBeInTheDocument();
  });

  afterEach(cleanup);

  it('lists drafts with type, last saved and a Continue link to the note', () => {
    renderSheet(base);
    const drafts = within(screen.getByRole('region', { name: 'Drafts to finish' }));
    expect(drafts.getByText('Meena Iyer')).toBeInTheDocument();
    expect(drafts.getByText('Session note · saved 29/11')).toBeInTheDocument();
    expect(drafts.getByText('Assessment · saved 20/11')).toBeInTheDocument();
    const cont = drafts.getAllByRole('link', { name: 'Continue' })[0];
    expect(cont).toHaveAttribute('href', '/patients/$patientId/notes/$noteId');
    expect(JSON.parse(cont.getAttribute('data-params')!)).toEqual({ patientId: 'p3', noteId: 'n1' });
    expect(search(cont)).toEqual({ from: '/workspace' });
  });

  it('names each visit button by its target and links to the right editor with visitId', () => {
    renderSheet(base);
    const visits = within(screen.getByRole('region', { name: 'Visits needing a note' }));
    fireEvent.click(visits.getByRole('button', { name: /^\+ Note/ }));
    const assessment = screen.getByRole('link', { name: 'Assessment' });
    expect(assessment).toHaveAttribute('href', '/patients/$patientId/notes/new');
    expect(search(assessment)).toEqual({ visitId: 'v3', from: '/workspace' });
    const session = visits.getAllByRole('link', { name: '+ Session note' });
    expect(session).toHaveLength(2);
    expect(session[0]).toHaveAttribute('href', '/patients/$patientId/notes/new-session');
    expect(search(session[0])).toEqual({ visitId: 'v1', from: '/workspace' });
  });

  it('offers one batch link per patient with 2+ session-note visits, carrying their visit ids', () => {
    renderSheet(base);
    const batch = screen.getAllByRole('link', { name: 'Add the missing notes (2)' });
    expect(batch).toHaveLength(1);
    expect(batch[0]).toHaveAttribute('href', '/patients/$patientId/notes/session-batch');
    expect(search(batch[0])).toEqual({ visitIds: ['v2', 'v1'], from: '/workspace' });
  });

  it('no batch link for a single visit or for assessment targets', () => {
    renderSheet({ ...base, visits: [base.visits[0], base.visits[2]] });
    expect(screen.queryByText(/Add the missing notes/)).toBeNull();
  });

  it('shows the older footer only when something is older', () => {
    const { unmount } = renderSheet(base);
    expect(screen.queryByText(/older/)).toBeNull();
    unmount();
    renderSheet({ ...base, olderCount: 4 });
    const link = screen.getByRole('link', { name: '+4 older → Ledger (Needs a note)' });
    expect(link).toHaveAttribute('href', '/ledger');
    expect(search(link)).toEqual({ tab: 'visits', filter: 'not_documented' });
  });
});
