// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search, className, title }: { children: React.ReactNode; to: string; params: Record<string, string>; search?: Record<string, string>; className?: string; title?: string }) => (
    <a href={`${to.replace('$patientId', params.patientId)}?visitId=${search?.visitId ?? ''}`} className={className} title={title}>{children}</a>
  ),
}));

import { VisitNoteLink } from './VisitNotesFeedback';
import type { VisitCardData } from './types';

afterEach(cleanup);

const row = (over: Partial<VisitCardData>) =>
  ({ visitId: 'v1', patientId: 'p1', canViewNotes: true, needsNote: true, ...over }) as unknown as VisitCardData;

describe('VisitNoteLink', () => {
  it('opens a new assessment or a quick note from one button when the patient has none, on cards too', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'assessment' })} inline />);
    expect(screen.queryByText('Quick note')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^\+ Note/ }));
    expect(screen.getByRole('link', { name: 'Quick note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
    const a = screen.getByRole('link', { name: 'Assessment' });
    expect(a).toHaveAttribute('href', '/patients/p1/notes/new?visitId=v1');
  });

  it('opens a session note once the patient has an assessment', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'session' })} />);
    expect(screen.getByRole('link', { name: '+ Session note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
  });

  it('says only "+ Note" on a phone card, so its row stays one line', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'session' })} inline />);
    expect(screen.getByRole('link', { name: '+ Note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
  });

  it('keeps "+ Note" to the session note when the target is unknown', () => {
    render(<VisitNoteLink data={row({})} />);
    expect(screen.getByRole('link', { name: '+ Note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
  });

  it('stays available, but plain, on a visit the clinic wants no reminder for', () => {
    const { rerender } = render(<VisitNoteLink data={row({ noteTarget: 'session' })} />);
    const amber = screen.getByRole('link', { name: '+ Session note' }).className;
    rerender(<VisitNoteLink data={row({ noteTarget: 'session', noteDue: false })} />);
    const plain = screen.getByRole('link', { name: '+ Session note' });
    expect(plain.className).not.toBe(amber);
    expect(plain).toHaveAttribute('title', 'Add a note for this visit (optional)');
  });

  it('is unchanged for a visit that already has a note', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'assessment', consultationNoteId: 'n1', noteStatus: 'draft' })} />);
    expect(screen.queryByText(/^\+ Note/)).not.toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });
});
