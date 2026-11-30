// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search }: { children: React.ReactNode; to: string; params: Record<string, string>; search?: Record<string, string> }) => (
    <a href={`${to.replace('$patientId', params.patientId)}?visitId=${search?.visitId ?? ''}`}>{children}</a>
  ),
}));

import { VisitNoteLink } from './VisitNotesFeedback';
import type { VisitCardData } from './types';

afterEach(cleanup);

const row = (over: Partial<VisitCardData>) =>
  ({ visitId: 'v1', patientId: 'p1', canViewNotes: true, needsNote: true, ...over }) as unknown as VisitCardData;

describe('VisitNoteLink', () => {
  it('opens a new assessment when the patient has none', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'assessment' })} />);
    const a = screen.getByRole('link', { name: '+ Assessment' });
    expect(a).toHaveAttribute('href', '/patients/p1/notes/new?visitId=v1');
  });

  it('opens a session note once the patient has an assessment', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'session' })} />);
    expect(screen.getByRole('link', { name: '+ Session note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
  });

  it('keeps "+ Note" to the session note when the target is unknown', () => {
    render(<VisitNoteLink data={row({})} />);
    expect(screen.getByRole('link', { name: '+ Note' })).toHaveAttribute('href', '/patients/p1/notes/new-session?visitId=v1');
  });

  it('is unchanged for a visit that already has a note', () => {
    render(<VisitNoteLink data={row({ noteTarget: 'assessment', consultationNoteId: 'n1', noteStatus: 'draft' })} />);
    expect(screen.queryByText('+ Assessment')).not.toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });
});
