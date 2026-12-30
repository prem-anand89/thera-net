// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const heavy = (id: string, visitId: string, updatedAt: string) => ({ id, visitId, updatedAt, status: 'completed', noteMode: 'initial', therapistId: 't', assessmentPayload: {} });
// Oldest save first, as the repository lists them: the October assessment was edited last.
const notes = [heavy('dec', 'v-dec', '2026-12-10T06:00:00Z'), heavy('oct', 'v-oct', '2026-12-20T06:00:00Z')];
const visits = [{ id: 'v-oct', visitDate: '2026-10-05' }, { id: 'v-dec', visitDate: '2026-12-10' }];

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useParams: () => ({ patientId: 'p', enrollmentId: 'e' }),
  useSearch: () => ({}),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c', name: 'Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canPrintNotes: true }) }));
vi.mock('@/lib/supabase', () => ({ publicLogoUrl: () => null, getSupabase: () => null }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (q: () => unknown) => q() }));
vi.mock('@/services', () => ({
  repos: {
    patients: { get: () => ({ id: 'p', name: 'Test', mrno: '1' }) },
    therapists: { list: () => [] },
    referringSourceCatalog: { list: () => [] },
    consultationNotes: { listByEnrollment: () => notes },
    visits: { listByIds: () => visits },
    invoices: { get: () => undefined },
  },
}));
vi.mock('./NotePrintPage', () => ({
  NoteContent: ({ note, visitDate }: { note: { id: string }; visitDate?: string }) => <p data-testid="packet-note">{`${note.id} ${visitDate}`}</p>,
  resolveReferredBy: () => null,
}));
vi.mock('./SessionLogPrintPage', () => ({
  SessionLogContent: () => null,
  buildSessionLog: () => ({ sessions: [], therapistById: new Map(), treatingTherapists: [] }),
}));

import { InsurerPacketPage } from './InsurerPacketPage';

afterEach(cleanup);

it('holds the latest assessment by visit date, also after an older one was edited', () => {
  render(<InsurerPacketPage />);
  expect(screen.getByTestId('packet-note')).toHaveTextContent('dec 2026-12-10');
});
