// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { upcastToV14 } from '@/domain/assessment/upcast';
import type { ConsultationNote, Patient } from '@/domain/types';
import { AthleteCard } from './AthleteCard';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => <a className={className}>{children}</a>,
}));

const athletePatient: Pick<Patient, 'id' | 'athleteProfile'> = {
  id: 'pat-1',
  athleteProfile: {
    sport: 'Football',
    level: 'state',
    position: 'Winger',
    seasonPhase: 'pre_season',
    legDominance: 'right',
    targetEvent: { name: 'State League', date: '2027-02-15' },
  },
};

function makeAclNote(overrides: { id?: string; date?: string; quadR?: number; quadL?: number; hopR?: number; hopL?: number; rsi?: number; restrictions?: string } = {}): ConsultationNote {
  const payload = upcastToV14({});
  payload.chiefComplaint.side = 'Right';
  payload.pathway = {
    kind: 'aclr',
    status: 'active',
    side: 'R',
    surgeryDate: '2026-05-12',
    graft: 'hamstring',
    procedures: [],
    phase: 3,
    templateVersion: 'aclTemplate@1',
    attachedAt: '2026-06-01',
    events: [{ type: 'phase_confirmed', date: '2026-10-01', phase: 3 }],
  };
  payload.objective.tests = [
    {
      measureId: 'strength.quad',
      unit: 'N',
      right: { trials: [overrides.quadR ?? 420] },
      left: { trials: [overrides.quadL ?? 500] },
    },
    {
      measureId: 'acl.hop.single',
      unit: 'cm',
      right: { trials: [overrides.hopR ?? 153] },
      left: { trials: [overrides.hopL ?? 170] },
      landing: { R: { quality: 'good' }, L: { quality: 'good' } },
    },
    {
      measureId: 'acl.rsi',
      value: overrides.rsi ?? 68,
    },
  ];
  payload.objective.swellingIncision = { sweepTest: 'Trace' };
  payload.treatment.loadManagement = {
    restrictions: overrides.restrictions ?? 'No cutting or contact until phase 4',
  };
  const raw = { ...payload, participation: 'modified' } as unknown as Record<string, unknown>;
  const date = overrides.date ?? '2026-12-08';
  return {
    id: overrides.id ?? 'note-1',
    clinicId: 'c1',
    patientId: 'pat-1',
    enrollmentId: 'enr-1',
    therapistId: 'th-1',
    noteMode: 'assessment',
    status: 'completed',
    reopenedAt: null,
    assessmentPayload: raw,
    createdAt: `${date}T09:00:00Z`,
    updatedAt: `${date}T10:00:00Z`,
    deleted: false,
  } as unknown as ConsultationNote;
}

afterEach(() => {
  cleanup();
  setAclPathwayEnabled(false);
});

describe('AthleteCard', () => {
  it('with sports off, an athlete without a pathway has no card, and a pathway stays visible', () => {
    setAclPathwayEnabled(false);
    const { container } = render(
      <AthleteCard
        patient={athletePatient}
        notes={[]}
        activeEnrollmentId="enr-1"
        visitDates={new Map()}
        today="2026-12-10"
        backTo="/ledger"
      />,
    );
    expect(container).toBeEmptyDOMElement();
    cleanup();
    render(<AthleteCard patient={athletePatient} notes={[makeAclNote()]} activeEnrollmentId="enr-1" visitDates={new Map()} today="2026-12-10" backTo="/ledger" />);
    expect(screen.getByTestId('athlete-stepper')).toBeInTheDocument();
  });

  it('renders nothing when the switch is on but the patient has no athlete profile or pathway', () => {
    setAclPathwayEnabled(true);
    const { container } = render(
      <AthleteCard
        patient={{ id: 'pat-2', athleteProfile: null }}
        notes={[]}
        activeEnrollmentId={null}
        visitDates={new Map()}
        today="2026-12-10"
        backTo="/ledger"
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders athlete identity and target event for an athlete without a pathway', () => {
    setAclPathwayEnabled(true);
    render(
      <AthleteCard
        patient={athletePatient}
        notes={[]}
        activeEnrollmentId={null}
        visitDates={new Map()}
        today="2026-12-10"
        backTo="/ledger"
      />,
    );
    expect(screen.getByTestId('athlete-identity')).toHaveTextContent('Football · State · Winger · Pre-season · R leg dom');
    expect(screen.getByText(/Target: State League/)).toBeInTheDocument();
    expect(screen.queryByTestId('athlete-stepper')).not.toBeInTheDocument();
    expect(screen.queryByTestId('athlete-tiles')).not.toBeInTheDocument();
  });

  it('renders pathway stepper, participation, due reminders, key tiles, and restrictions for an ACL athlete', () => {
    setAclPathwayEnabled(true);
    const prev = makeAclNote({ id: 'note-0', date: '2026-11-01', quadR: 380, quadL: 500, hopR: 145, hopL: 170, rsi: 54 });
    const latest = makeAclNote({ id: 'note-1', date: '2026-12-08', quadR: 420, quadL: 500, hopR: 153, hopL: 170, rsi: 68 });
    render(
      <AthleteCard
        patient={athletePatient}
        notes={[prev, latest]}
        activeEnrollmentId="enr-1"
        visitDates={new Map()}
        today="2026-12-10"
        backTo="/ledger"
      />,
    );

    expect(screen.getByTestId('athlete-identity')).toHaveTextContent('30 wk post-op ACL');
    expect(screen.getByTestId('athlete-status-strip')).toHaveTextContent('Modified');
    // Tested two days ago, so testing is not due yet.
    expect(screen.getByTestId('athlete-status-strip')).not.toHaveTextContent('Testing due');

    const stepper = screen.getByTestId('athlete-stepper');
    expect(within(stepper).getByText('3 Running and landing')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('athlete-phase-summary')).toHaveTextContent(/\d of \d goals met/);

    const tiles = screen.getByTestId('athlete-tiles');
    expect(within(tiles).getByText('84%')).toBeInTheDocument();
    expect(within(tiles).getByText('was 76%')).toBeInTheDocument();
    expect(within(tiles).getByText('90%')).toBeInTheDocument();

    expect(screen.getByTestId('athlete-limits')).toHaveTextContent('No cutting or contact until phase 4');
    expect(screen.getByText('Open phase 3 note')).toBeInTheDocument();
  });
  it('a non-operative pathway has no Pre-op step in the stepper', () => {
    setAclPathwayEnabled(true);
    const note = makeAclNote();
    const raw = note.assessmentPayload as unknown as { pathway: { kind: string; surgeryDate?: string } };
    raw.pathway.kind = 'nonop';
    delete raw.pathway.surgeryDate;
    render(
      <AthleteCard patient={athletePatient} notes={[note]} activeEnrollmentId="enr-1" visitDates={new Map()} today="2026-12-10" backTo="/ledger" />,
    );
    expect(within(screen.getByTestId('athlete-stepper')).queryByText('Pre-op')).not.toBeInTheDocument();
    expect(screen.getByTestId('athlete-identity')).toHaveTextContent('Non-op ACL (Right)');
  });
  it('shows the return-to-sport decision with its level, limits and review date', () => {
    setAclPathwayEnabled(true);
    const note = makeAclNote();
    const raw = note.assessmentPayload as unknown as { pathway: Record<string, unknown> };
    raw.pathway.status = 'cleared';
    raw.pathway.phase = 5;
    raw.pathway.clearance = { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', reviewOn: '2027-01-20', date: '2026-12-08', by: 'AK', at: '2026-12-08T09:00:00Z' };
    render(<AthleteCard patient={athletePatient} notes={[note]} activeEnrollmentId="enr-1" visitDates={new Map()} today="2026-12-10" backTo="/ledger" />);
    expect(screen.getByTestId('athlete-clearance')).toHaveTextContent('Return to sport: Cleared with limits · return to sport · limits: no pivoting · review 20/01');
  });

  it('a move on made in a session is what the card shows', () => {
    const assessment = makeAclNote({ date: '2026-11-01' });
    const pathway = (assessment.assessmentPayload as unknown as { pathway: { events: unknown[] } }).pathway;
    const session = {
      ...makeAclNote({ id: 'note-2', date: '2026-12-01' }), noteMode: 'session',
      assessmentPayload: { clinicalDate: '2026-12-01', pathway: { ...pathway, phase: 4, events: [...pathway.events, { type: 'phase_confirmed', date: '2026-12-01', phase: 4 }] } },
    } as unknown as ConsultationNote;
    render(<AthleteCard patient={athletePatient} notes={[assessment, session]} activeEnrollmentId="enr-1" visitDates={new Map()} today="2026-12-10" backTo="/ledger" />);
    expect(screen.getByText('Open phase 4 note')).toBeInTheDocument();
  });

  it('a session test newer than the assessment is the one shown', () => {
    setAclPathwayEnabled(true);
    const assessment = makeAclNote({ date: '2026-11-01', quadR: 300, quadL: 500 });
    const session = {
      ...makeAclNote({ id: 'note-2', date: '2026-12-01' }), noteMode: 'session',
      assessmentPayload: { clinicalDate: '2026-12-01', tests: [{ measureId: 'strength.quad', unit: 'N', right: { trials: [425] }, left: { trials: [500] } }] },
    } as unknown as ConsultationNote;
    render(<AthleteCard patient={athletePatient} notes={[assessment, session]} activeEnrollmentId="enr-1" visitDates={new Map()} today="2026-12-10" backTo="/ledger" />);
    const tiles = within(screen.getByTestId('athlete-tiles'));
    expect(tiles.getByText('85%')).toBeInTheDocument();
    expect(tiles.getByText(/was 60%/)).toBeInTheDocument();
  });
});
