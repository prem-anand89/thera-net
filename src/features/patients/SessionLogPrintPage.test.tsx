// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { emptySessionPayload } from '@/domain/sessionNote';
import type { Clinic, ConsultationNote, Patient, Therapist } from '@/domain/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useParams: () => ({}),
  useSearch: () => ({}),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canPrintNotes: true }) }));
vi.mock('@/services', () => ({ repos: {} }));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));

import { SessionLogContent, buildSessionLog, sessionDetailLine } from './SessionLogPrintPage';

const therapist = { id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist;
const clinic = { id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' } as unknown as Clinic;
const patient = { id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' } as unknown as Patient;

function sessionNote(id: string, updatedAt: string, payload: unknown, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', authorizedSessionCount: null,
    notesText: null, assessmentPayload: payload as Record<string, unknown>, noteMode: 'session', nrsScore: null, psfsMean: null,
    redFlagCount: 0, status: 'completed', updatedAt, ...over,
  } as ConsultationNote;
}

const legacyV10 = {
  version: '1.0',
  kind: 'session',
  enrollmentId: 'enr-1',
  subjective: { painNrs: 4, oneLiner: 'Less stiffness' },
  objective: 'Flexion 110',
  intervention: { treatments: ['IFT'] },
  assessment: 'improving',
  plan: 'continue',
};

function renderLog(notes: ConsultationNote[], visitDates?: ReadonlyMap<string, string>) {
  const log = buildSessionLog(notes, [therapist], visitDates, 'Asia/Kolkata');
  return render(
    <SessionLogContent
      patient={patient}
      clinic={clinic}
      sessions={log.sessions}
      therapistById={log.therapistById}
      treatingTherapists={log.treatingTherapists}
      logoUrl={null}
      partnerLogoUrl={null}
      signatureUrl={null}
    />
  );
}

afterEach(cleanup);

describe('SessionLogContent', () => {
  it('prints an old v1.0 session exactly as before: no "Progress reviews" card, no session details (A1)', () => {
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', legacyV10)]);
    expect(screen.queryByText('Progress reviews')).not.toBeInTheDocument();
    expect(screen.queryByText('Session details')).not.toBeInTheDocument();
    expect(screen.getByText('Improving')).toBeInTheDocument(); // the trend grid still shows its assessment
    expect(screen.getByText('Less stiffness')).toBeInTheDocument();
  });

  it('prints a v1.1 progress review with its goals and outcomes (A1, A6)', () => {
    const review = {
      ...emptySessionPayload('enr-1'),
      noteDepth: 'progress',
      assessment: 'on_track',
      plan: 'continue',
      measures: [{ findingId: 'rom:knee:flexion', name: 'Knee flexion', value: '110°', afterValue: '118°' }],
      goalCheckins: [{ goalId: 'goal-0-x', description: 'Walk 1 km', status: 'on_track' }],
      outcomes: [{ id: 'lefs', score: 52, last: { score: 38 } }],
    };
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', review)]);
    expect(screen.getByText('Progress reviews')).toBeInTheDocument();
    expect(screen.getByText(/Knee flexion: 110° → 118°/)).toBeInTheDocument();
    expect(screen.getByText(/Walk 1 km: on track/)).toBeInTheDocument();
    expect(screen.getByText(/Impression:/).parentElement).toHaveTextContent('On track');
  });

  it('does not show a review card for a visit-depth note even if review fields linger (A12)', () => {
    const visit = { ...emptySessionPayload('enr-1'), noteDepth: 'visit', assessment: 'plateaued', plan: 'discharge' };
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', visit)]);
    expect(screen.queryByText('Progress reviews')).not.toBeInTheDocument();
    expect(screen.queryByText('Plateaued')).not.toBeInTheDocument();
  });

  it('prints safety flags and daily measures (before to after) on one line per session (A6)', () => {
    const daily = {
      ...emptySessionPayload('enr-1'),
      safety: { ok: false, flags: ['Post-session soreness / flare'], action: 'Rest 24h' },
      measures: [{ name: 'Knee flexion', value: '110°', afterValue: '118°' }],
      hepAdherence: 'partly',
      nextVisitMemo: 'Re-check flexion',
    };
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', daily)]);
    expect(screen.getByText('Session details')).toBeInTheDocument();
    const line = sessionDetailLine(daily as never);
    expect(line).toContain('Safety: Post-session soreness / flare → Rest 24h');
    expect(line).toContain('Knee flexion 110° → 118°');
    expect(line).toContain('HEP: Partial');
    expect(line).toContain('Next visit: Re-check flexion');
  });
});

describe('buildSessionLog dates (A5, A8)', () => {
  it('orders and dates by the visit date, and reads an unlinked note in the clinic zone', () => {
    const early = sessionNote('s-late-edit', '2026-12-01T08:00:00Z', legacyV10, { visitId: 'v1' });
    const later = sessionNote('s2', '2026-11-29T23:30:00Z', legacyV10); // 05:00 IST on 30 Nov
    const log = buildSessionLog([later, early], [therapist], new Map([['v1', '2026-11-20']]), 'Asia/Kolkata');
    expect(log.sessions.map((s) => s.note.id)).toEqual(['s-late-edit', 's2']);
    expect(log.sessions[0].clinicalDate).toBe('2026-11-20');
    expect(log.sessions[1].clinicalDate).toBe('2026-11-30');
  });
});
