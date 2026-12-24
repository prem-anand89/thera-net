// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params }: { children: React.ReactNode; to: string; params?: Record<string, string> }) => (
    <a href={Object.entries(params ?? {}).reduce((s, [k, v]) => s.replace(`$${k}`, v), to)}>{children}</a>
  ),
  useParams: () => ({ patientId: 'p1', noteId: 'n1', enrollmentId: 'e1' }),
  useSearch: () => ({}),
}));
const perms = { role: 'front_desk', canPrintNotes: true };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/app/clinicContext', () => {
  const clinic = { id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' };
  return { useClinic: () => clinic };
});
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (q: () => unknown) => q() }));
const patient = { id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' };
vi.mock('@/services', () => ({
  repos: {
    consultationNotes: { get: () => undefined, listByEnrollment: () => [] },
    patients: { get: () => patient },
    therapists: { list: () => [{ id: 'th-1', name: 'Dr Author' }] },
    referringSourceCatalog: { list: () => [] },
    visits: { list: () => [] },
  },
}));
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ publicLogoUrl: () => null, getSupabase: () => ({ rpc }) }));

import { FrontDeskNotesTab } from './FrontDeskNotesTab';
import { NotePrintPage } from './NotePrintPage';
import { SessionLogPrintPage } from './SessionLogPrintPage';

const row = (id: string, note_mode: string, updated_at: string, enrollment_id = 'e1') => ({
  id, note_mode, updated_at, enrollment_id, therapist_id: 'th-1', visit_id: null, patient_id: 'p1', clinic_id: 'c1', status: 'completed', notes_text: 'Knee better', assessment_payload: null,
});
const tab = () =>
  render(<FrontDeskNotesTab patientId="p1" therapistName={() => 'Dr Author'} visitDates={new Map()} timezone="Asia/Kolkata" backTo="/patients" />);

describe('front desk notes', () => {
  beforeEach(() => rpc.mockReset());
  afterEach(cleanup);

  it('lists completed assessments and one session log per episode, print only', async () => {
    rpc.mockResolvedValue({ data: [row('n1', 'initial', '2026-12-01T06:00:00Z'), row('s1', 'session', '2026-12-05T06:00:00Z'), row('s2', 'session', '2026-12-08T06:00:00Z')], error: null });
    tab();
    const links = await screen.findAllByRole('link', { name: 'View and print' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/patients/p1/notes/n1/print', '/patients/p1/session-log/e1']);
    expect(screen.getByText('Session notes (2)')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('front_desk_note_list', { p_patient_id: 'p1' });
  });

  it('says so when loading fails, and tries again', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'x' } }).mockResolvedValue({ data: [], error: null });
    tab();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No completed notes yet.')).toBeInTheDocument();
  });

  it('prints a completed note fetched from the server', async () => {
    rpc.mockResolvedValue({ data: [row('n1', 'initial', '2026-12-01T06:00:00Z')], error: null });
    render(<NotePrintPage />);
    expect(await screen.findByText('Knee better')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toBeInTheDocument();
  });

  it('refuses a note that is not completed', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    render(<NotePrintPage />);
    expect(await screen.findByText(/only the therapist can print it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print / Save PDF' })).toBeNull();
  });

  it('holds the session log back until its notes are in', async () => {
    let answer: (v: unknown) => void = () => {};
    rpc.mockReturnValue(new Promise((r) => (answer = r)));
    render(<SessionLogPrintPage />);
    expect(screen.queryByRole('button', { name: 'Print / Save PDF' })).toBeNull();
    answer({ data: [{ ...row('s1', 'session', '2026-12-05T06:00:00Z'), assessment_payload: {} }], error: null });
    expect(await screen.findByRole('button', { name: 'Print / Save PDF' })).toBeInTheDocument();
    expect(screen.getByText('1 session')).toBeInTheDocument();
  });

  it('asks the server nothing for a therapist', () => {
    perms.role = 'therapist';
    render(<NotePrintPage />);
    expect(rpc).not.toHaveBeenCalled();
    perms.role = 'front_desk';
  });
});
