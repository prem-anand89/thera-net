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

const visitPayload = {
  version: '1.1',
  noteDepth: 'visit',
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
  it('a visit note prints no "Progress reviews" card', () => {
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', visitPayload)]);
    expect(screen.queryByText('Progress reviews')).not.toBeInTheDocument();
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

  it('prints the exercises of a session with their doses, after the treatments', () => {
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', {
      ...emptySessionPayload('enr-1'),
      intervention: { treatments: ['IFT'], exercises: [{ name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '45 kg', effort: 7 }, { name: 'Bike', hold: 600 }] },
    })]);
    expect(screen.getByText('IFT, Exercises: Single-leg press (R) 3 × 10, 45 kg, RPE 7/10; Bike 10 min')).toBeInTheDocument();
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

describe('tracked symptoms in the session log (C10)', () => {
  it('prints each recorded symptom as previous → value, and nothing for an unrecorded one', () => {
    const p = {
      ...emptySessionPayload('enr-1'),
      trackedSymptoms: [
        { id: 'a', label: 'Bloating after meals', measure: '0-10', value: 4, previousValue: 7 },
        { id: 'b', label: 'Night waking', measure: 'per-week', value: 2 },
        { id: 'c', label: 'Not recorded today', measure: '0-10' },
      ],
    };
    const line = sessionDetailLine(p as never);
    expect(line).toContain('Symptoms: Bloating after meals 7 → 4 (0–10); Night waking 2 /wk');
    expect(line).not.toContain('Not recorded today');
    renderLog([sessionNote('s1', '2026-11-10T09:00:00Z', p)]);
    expect(screen.getByText('Session details')).toBeInTheDocument();
  });
});

describe('buildSessionLog dates (A5, A8)', () => {
  it('orders and dates by the visit date, and reads an unlinked note in the clinic zone', () => {
    const early = sessionNote('s-late-edit', '2026-12-01T08:00:00Z', visitPayload, { visitId: 'v1' });
    const later = sessionNote('s2', '2026-11-29T23:30:00Z', visitPayload); // 05:00 IST on 30 Nov
    const log = buildSessionLog([later, early], [therapist], new Map([['v1', '2026-11-20']]), 'Asia/Kolkata');
    expect(log.sessions.map((s) => s.note.id)).toEqual(['s-late-edit', 's2']);
    expect(log.sessions[0].clinicalDate).toBe('2026-11-20');
    expect(log.sessions[1].clinicalDate).toBe('2026-11-30');
  });
});

describe('SessionLogContent edited-after-completion print line (Part 5)', () => {
  it('prints "Edited after completion on <clinic-zone date>" only for stamped session notes', () => {
    const nyClinic = { id: 'c1', name: 'NY Clinic', timezone: 'America/New_York' } as unknown as Clinic;
    const edited = sessionNote('s-edited', '2026-12-01T15:00:00Z', visitPayload, {
      // 02:00 UTC on 9 Dec 2026 = 21:00 on 8 Dec 2026 in America/New_York
      editedAfterCompletionAt: '2026-12-09T02:00:00Z',
    });
    const plain = sessionNote('s-plain', '2026-12-02T15:00:00Z', visitPayload, {
      editedAfterCompletionAt: null,
    });
    const log = buildSessionLog([edited, plain], [therapist], undefined, 'America/New_York');
    render(
      <SessionLogContent
        patient={patient}
        clinic={nyClinic}
        sessions={log.sessions}
        therapistById={log.therapistById}
        treatingTherapists={log.treatingTherapists}
        logoUrl={null}
        partnerLogoUrl={null}
        signatureUrl={null}
      />
    );
    const lines = screen.getAllByTestId('session-log-edited-after-completion');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent('Edited after completion on 8 Dec 2026');
  });
});

describe('sports tests in the session log', () => {
  it('prints the tests with symmetry, extension in clinical words, and a change of phase', () => {
    const p = {
      ...emptySessionPayload('enr-1'),
      tests: [
        { measureId: 'strength.quad', unit: 'N', right: { trials: [400] }, left: { trials: [500] } },
        { measureId: 'knee.ext.rom', right: { value: -4 }, left: { value: 0 } },
      ],
      pathway: { kind: 'aclr', side: 'R', phase: 3, status: 'active', confirmations: [] },
    };
    const line = sessionDetailLine(p as never);
    expect(line).toMatch(/R 400 N, L 500 N; LSI 80%/);
    expect(line).toContain('R lacks 4°, L 0°');
    expect(line).toContain('Rehabilitation pathway: phase 3: Running and landing');
    const { pathway: _pathway, ...ordinary } = p;
    void _pathway;
    expect(sessionDetailLine(ordinary as never, 'R')).toMatch(/LSI 80%/);
    expect(sessionDetailLine(ordinary as never, 'R')).not.toContain('pathway');
    // Front desk holds no assessment, so the side comes from the note itself.
    expect(sessionDetailLine({ ...ordinary, testsInvolvedSide: 'R' } as never)).toMatch(/LSI 80%/);
  });
});
