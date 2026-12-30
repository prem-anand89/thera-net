// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { makePinId } from '@/domain/assessment/pins';
import type { ConsultationNote, Patient, PatientModuleEnrollment, Therapist } from '@/domain/types';

let mockCareSetting: 'clinic' | 'home' = 'clinic';
let mockNotes: ConsultationNote[] = [];
/** Unset: the visit list cannot be read, so a note starts with no problems. */
let mockVisits: unknown[] | undefined;
const saveSessionNoteMock = vi.fn();
const enrollmentPutMock = vi.fn();
const navigateMock = vi.fn();
const getOrCreateEnrollmentMock = vi.fn();
let mockSearch: Record<string, string> = { visitId: 'v1' };
let mockOpenDraft: ConsultationNote | undefined;

// Plan locks have their own tests; here nothing is locked.
vi.mock('@/components/PlanLock', () => ({ usePlanLock: () => null, PlanLock: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to?: string; className?: string }) => (
    <a href={to ?? '#'} className={className}>{children}</a>
  ),
  useBlocker: () => undefined,
  useNavigate: () => navigateMock,
  useParams: () => ({ patientId: 'p1' }),
  useSearch: () => mockSearch,
}));

vi.mock('@/app/clinicContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/clinicContext')>()),
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canViewClinicalNotes: true,
    canCollectPayment: true,
    canPrintNotes: true,
    canUseExercises: true,
  }),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({ isAdmin: true, myTherapistId: 'th-1', isUnlinkedTherapist: false }),
}));

vi.mock('@/lib/unsavedWork', () => ({ useUnsavedWorkProbe: () => undefined }));
vi.mock('@/features/hep/HomeProgramNoteLine', () => ({
  HomeProgramNoteLine: () => <div>HEP summary</div>,
}));
vi.mock('@/lib/db', () => ({
  db: {
    outbox: {
      filter: () => ({ first: async () => undefined, toArray: async () => [] }),
    },
  },
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[]) => {
      const [val, setVal] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let active = true;
        void Promise.resolve(querier()).then((res) => {
          if (active) setVal(res);
        });
        return () => {
          active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return val;
    },
  };
});

let mockTreatmentIds: string[] = [];

vi.mock('@/services/hepService', () => ({ hepService: { listCachedExercises: async () => [] } }));
vi.mock('@/services', () => ({
  repos: {
    patients: {
      get: async () => ({ id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' }) as unknown as Patient,
    },
    therapists: {
      list: async () => [{ id: 'th-1', name: 'Dr. Dheeraj' }] as Therapist[],
    },
    visits: {
      get: async () => ({ id: 'v1', visitDate: '2026-11-30', therapistId: 'th-1', treatmentIds: mockTreatmentIds }),
      get list() {
        return mockVisits ? async () => mockVisits : undefined;
      },
    },
    treatmentCatalog: {
      list: async () => [{ id: 't1', name: 'Exercise Therapy' }, { id: 't2', name: 'Taping' }],
    },
    appointments: { get: async () => undefined },
    consultationNotes: {
      listByClinic: async () => [],
      get: async () => undefined,
      getOpenDraft: async () => mockOpenDraft,
    },
    patientModuleEnrollments: {
      get: async () =>
        ({
          id: 'enr-1',
          clinicId: 'c1',
          patientId: 'p1',
          moduleType: 'consultation_notes',
          status: 'active',
          careSetting: mockCareSetting,
          progressEvery: { visits: 6, days: 14 },
          enrolledAt: '2026-10-01T00:00:00Z',
          updatedAt: '2026-10-01T00:00:00Z',
        }) as PatientModuleEnrollment,
      put: (...args: unknown[]) => enrollmentPutMock(...args),
    },
  },
  patientService: { update: vi.fn() },
  consultationNoteService: {
    getOrCreateActiveEnrollment: async () => {
      getOrCreateEnrollmentMock();
      return { id: 'enr-1' };
    },
    listByPatient: async () => mockNotes,
    saveSessionNote: (...args: unknown[]) => saveSessionNoteMock(...args),
  },
}));

import { SessionNoteEditorPage } from './SessionNoteEditorPage';
import { SessionNoteEditorBody } from './SessionNoteEditorBody';

beforeEach(() => {
  mockCareSetting = 'clinic';
  mockVisits = undefined;
  mockTreatmentIds = [];
  const assessPayload = emptyPayloadV14();
  assessPayload.chiefComplaint.anatomicalRegion = 'Knee';
  assessPayload.impression = { ...assessPayload.impression, workingDiagnosis: 'Post-TKR stiffness' };
  assessPayload.objective = { rom: [{ movement: 'Knee flexion', side: 'R', active: 100, unit: 'deg' }] };
  assessPayload.pinnedFindingIds = [makePinId('rom', 'Knee', 'Knee flexion')];
  assessPayload.plan.goals = [
    { description: 'Walk 1 km', targetDate: '2026-12-15', term: 'Short-term', status: 'Active' },
  ];

  mockNotes = [
    {
      id: 'a1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: assessPayload as unknown as Record<string, unknown>,
      noteMode: 'initial',
      nrsScore: 6,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      updatedAt: '2026-11-01T09:00:00Z',
    },
    {
      id: 's1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 4, oneLiner: '' },
        intervention: { treatments: ['ROM'] },
        nextVisitMemo: 'Re-check flexion',
      },
      noteMode: 'session',
      nrsScore: 4,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      updatedAt: '2026-11-28T09:00:00Z',
    },
  ];
  saveSessionNoteMock.mockReset().mockResolvedValue({ id: 'note-new' });
  enrollmentPutMock.mockReset();
  navigateMock.mockReset();
  getOrCreateEnrollmentMock.mockReset();
  mockSearch = { visitId: 'v1' };
  mockOpenDraft = undefined;
});

afterEach(cleanup);

describe('SessionNoteEditor (Step 2)', () => {
  it('renders sticky header, planned focus, S·O·I·P cards, soft checklist, and completed banner', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();
    expect(screen.getByTestId('planned-focus-banner')).toHaveTextContent('Re-check flexion');
    // Closed by default below the desktop breakpoint (jsdom has none), opened with the Context button (A11).
    expect(screen.queryByTestId('session-context-card')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Context' }));
    expect(screen.getAllByTestId('session-context-card')[0]).toHaveTextContent('Post-TKR stiffness');

    // Clicking Complete before filling Intervention/Safety shows non-blocking checklist
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(screen.getByText(/Not answered yet: Intervention · Safety screen/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(await screen.findByTestId('session-completed-banner')).toHaveTextContent('Session note completed');
  });

  it('toggles Progress review without losing entered measures and shows evidence table', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();

    // Expand Objective & step Knee flexion (+5° from 100° -> 105°)
    fireEvent.click(screen.getByRole('button', { name: /\+ Measure key signs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Knee flexion' }));
    expect(screen.getByLabelText('Knee flexion')).toHaveValue('105°');

    // Add Progress review via ⋯ menu -> Objective value stays 105° and A card appears
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add progress review' }));
    expect(screen.getByLabelText('Knee flexion')).toHaveValue('105°');
    const reviewCard = screen.getByTestId('progress-review-card');
    expect(within(reviewCard).getByText('Walk 1 km')).toBeInTheDocument();
    expect(within(reviewCard).getByText('105°')).toBeInTheDocument();
  });

  it('shows Home visit blocks when episode careSetting is home', async () => {
    mockCareSetting = 'home';
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Home')).toBeInTheDocument();
    expect(screen.getByText('Present at visit')).toBeInTheDocument();
    expect(screen.getByText('Mobility aid')).toBeInTheDocument();
    expect(screen.getByText('Stair negotiation')).toBeInTheDocument();
  });

  it('hides Context card and Planned focus in batchMode', async () => {
    render(<SessionNoteEditorBody patientId="p1" visitId="v1" batchMode={true} onSaved={vi.fn()} />);
    expect(await screen.findByLabelText('S — Subjective')).toBeInTheDocument();
    expect(screen.queryByTestId('session-context-card')).toBeNull();
    expect(screen.queryByTestId('planned-focus-banner')).toBeNull();
  });

  it('mounts exactly one editor on the page: the episode is looked up once, not once per instance', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();
    await screen.findByLabelText('S — Subjective');
    expect(getOrCreateEnrollmentMock).toHaveBeenCalledTimes(1);
  });

  it('saves the appointment the note was started from, so completing the visit later links it', async () => {
    mockSearch = { visitId: 'v1', appointmentId: 'a1' };
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(saveSessionNoteMock.mock.calls[0][0]).toMatchObject({ appointmentId: 'a1' });
  });

  it('shows a saved patient report on reopen instead of hiding it behind the + Patient report chip', async () => {
    mockOpenDraft = {
      id: 'd1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: 'v1',
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: 'Less stiff',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        enrollmentId: 'enr-1',
        noteDepth: 'visit',
        subjective: { painNrs: 3, oneLiner: 'Less stiff' },
        objective: '',
        intervention: { treatments: [] },
        assessment: '',
        plan: '',
      },
      noteMode: 'session',
      nrsScore: 3,
      psfsMean: null,
      redFlagCount: 0,
      status: 'draft',
      updatedAt: '2026-11-30T09:00:00Z',
    } as ConsultationNote;
    render(<SessionNoteEditorPage />);
    expect(await screen.findByDisplayValue('Less stiff')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Patient report' })).toBeNull();
  });

  it('starts with Pain collapsed, Subjective note open, and allows note-only Intervention + custom tags', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');

    // Pain starts collapsed; Subjective note is immediately visible
    expect(screen.getByRole('button', { name: '+ Pain (0–10)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Subjective note')).toBeInTheDocument();

    // Expanding Pain shows the 0–10 scale
    fireEvent.click(screen.getByRole('button', { name: '+ Pain (0–10)' }));
    expect(screen.getByText('Pain (NRS 0–10)')).toBeInTheDocument();

    // Add a custom technique via + Other
    fireEvent.click(screen.getByRole('button', { name: '+ Other' }));
    fireEvent.change(screen.getByLabelText('Custom technique'), { target: { value: 'Mulligan MWM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Mulligan MWM' })).toBeInTheDocument();

    // Mark safety clear and complete with intervention note
    fireEvent.change(screen.getByLabelText('Intervention note'), { target: { value: '3x10 step-downs' } });
    fireEvent.click(screen.getByRole('button', { name: '✓ No concerns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(saveSessionNoteMock.mock.calls[0][1].intervention).toMatchObject({
      treatments: ['Mulligan MWM'],
      note: '3x10 step-downs',
    });
  });

  it('clears carried markers on measures synchronously before persisting completed note', async () => {
    mockOpenDraft = {
      id: 'd-carried',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: 'v1',
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: '',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        enrollmentId: 'enr-1',
        noteDepth: 'visit',
        subjective: { painNrs: null, oneLiner: '' },
        safety: { ok: true, flags: [] },
        objective: '',
        measures: [{ findingId: 'f1', name: 'Knee flexion', value: '112°', carried: true, measuredOn: '2026-11-12' }],
        intervention: { treatments: [], note: 'Exercise only' },
        assessment: '',
        plan: '',
      },
      noteMode: 'session',
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      status: 'draft',
      updatedAt: '2026-11-30T09:00:00Z',
    } as ConsultationNote;

    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');

    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const savedPayload = saveSessionNoteMock.mock.calls[0][1];
    expect(savedPayload.measures?.[0]).toMatchObject({ carried: false, measuredOn: '2026-11-12' });
  });

  it('renders A — Progress review directly below O — Objective and before I — Intervention', async () => {
    mockOpenDraft = {
      id: 'd-rev',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: 'v1',
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: '',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        enrollmentId: 'enr-1',
        noteDepth: 'progress',
        subjective: { painNrs: null, oneLiner: '' },
        objective: '',
        intervention: { treatments: [] },
        assessment: '',
        plan: '',
      },
      noteMode: 'session',
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      status: 'draft',
      updatedAt: '2026-11-30T09:00:00Z',
    } as ConsultationNote;

    render(<SessionNoteEditorPage />);
    const secO = await screen.findByLabelText('O — Objective');
    const secA = screen.getByLabelText('A — Progress review');
    const secI = screen.getByLabelText('I — Intervention');
    expect(secO.compareDocumentPosition(secA) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(secA.compareDocumentPosition(secI) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers quick-measure pills and custom measures in Objective even with no pinned measures', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('O — Objective');

    fireEvent.click(screen.getByRole('button', { name: '+ Add measure' }));
    expect(screen.getByRole('button', { name: '+ ROM' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Functional test' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Custom measure' }));
    fireEvent.change(screen.getByLabelText('Custom measure name'), { target: { value: '10MWT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('10MWT'), { target: { value: '16.5 s' } });

    fireEvent.click(screen.getByRole('button', { name: '✓ No concerns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(saveSessionNoteMock.mock.calls[0][1].measures).toEqual([
      { carried: false, name: '10MWT', value: '16.5 s' },
    ]);
  });
});

describe('SessionNoteEditor review fixes', () => {
  it('Context card is open by default on a desktop-width screen (A11)', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('62.5rem'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      render(<SessionNoteEditorPage />);
      await screen.findByLabelText('S — Subjective');
      expect(screen.getAllByTestId('session-context-card').length).toBeGreaterThan(0);
    } finally {
      window.matchMedia = original;
    }
  });

  it('progress review labels the ASSESSMENT value as Baseline, not the last session\'s value, and lists every active goal (A2, A7)', async () => {
    const assess = mockNotes[0].assessmentPayload as unknown as { plan: { goals: unknown[] } };
    assess.plan.goals.push(
      { description: 'Climb 12 stairs', term: 'Short-term', status: 'Progressing' },
      { description: 'Squat to 90', term: 'Long-term', status: 'Active' },
      { description: 'Return to run', term: 'Long-term', status: 'Active' }
    );
    mockNotes.push({
      ...mockNotes[1],
      id: 's2',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 3, oneLiner: '' },
        intervention: { treatments: ['ROM'] },
        measures: [{ findingId: makePinId('rom', 'Knee', 'Knee flexion'), name: 'Knee flexion', value: '120°' }],
      },
      updatedAt: '2026-11-29T09:00:00Z',
    });
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add progress review' }));
    const card = screen.getByTestId('progress-review-card');
    const row = within(card).getByText('Knee flexion').closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent('R 100°'); // baseline: the assessment's own value
    expect(cells[1]).not.toHaveTextContent('120');
    for (const g of ['Walk 1 km', 'Climb 12 stairs', 'Squat to 90', 'Return to run']) {
      expect(within(card).getByText(g)).toBeInTheDocument();
    }
    // two goals check in independently and are stored with a stable id plus the wording
    fireEvent.click(within(card).getAllByRole('button', { name: 'Behind' })[3]);
    fireEvent.click(within(card).getAllByRole('button', { name: 'Achieved' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const saved = saveSessionNoteMock.mock.calls[0][1] as { goalCheckins: { goalId: string; description: string; status: string }[]; version: string };
    expect(saved.version).toBe('1.1');
    expect(saved.goalCheckins).toHaveLength(2);
    expect(saved.goalCheckins.map((c) => c.description).sort()).toEqual(['Return to run', 'Walk 1 km']);
    expect(saved.goalCheckins.every((c) => /^goal-\d+-/.test(c.goalId))).toBe(true);
  });

  it("shows the visit's treatments under From this visit; tapping one off keeps the pill so it can be put back", async () => {
    mockTreatmentIds = ['t1', 't2'];
    render(<SessionNoteEditorPage />);
    const group = (await screen.findByText('From this visit')).parentElement!;
    const pill = within(group).getByRole('button', { name: 'Exercise Therapy' });
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    // "Taping" is a standard option: its own pill lights up, and it is not listed twice.
    expect(within(group).queryByRole('button', { name: 'Taping' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Taping' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Other techniques')).toBeNull();
    fireEvent.click(pill);
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(pill);
    expect(pill).toHaveAttribute('aria-pressed', 'true');
  });

  it('folds the treatment lists behind + Add treatment when the visit brought its own', async () => {
    mockTreatmentIds = ['t1'];
    render(<SessionNoteEditorPage />);
    await screen.findByText('From this visit');
    expect(screen.queryByText('Manual therapy')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Add treatment' }));
    expect(screen.getByText('Manual therapy')).toBeInTheDocument();
  });

  it('with nothing ticked the lists are open, and the first pick keeps them open', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByText('Manual therapy');
    fireEvent.click(screen.getByRole('button', { name: 'Taping' }));
    expect(screen.getByText('Manual therapy')).toBeInTheDocument();
  });

  it('a corrected Flare-up takes its safety flag back, but not once an action is recorded', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    const since = within(screen.getByRole('group', { name: 'Change since last session' }));
    const flagged = () => screen.getByRole('button', { name: /Flag a concern/ }).getAttribute('aria-pressed');
    fireEvent.click(since.getByRole('button', { name: 'Flare-up' }));
    expect(flagged()).toBe('true');
    fireEvent.click(since.getByRole('button', { name: 'Improved' }));
    expect(flagged()).toBe('false');
    expect(screen.getByRole('button', { name: /No concerns/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(since.getByRole('button', { name: 'Flare-up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Advised' }));
    fireEvent.click(since.getByRole('button', { name: 'Improved' }));
    expect(flagged()).toBe('true');
  });

  it('a focus chip toggles instead of repeating, and leaves typed text alone', async () => {
    render(<SessionNoteEditorPage />);
    const memo = await screen.findByPlaceholderText(/Handover note/);
    fireEvent.change(memo, { target: { value: 'Try step-downs' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Progress load' }));
    expect(memo).toHaveValue('Try step-downs; Progress load');
    fireEvent.click(screen.getByRole('button', { name: '✓ Progress load' }));
    expect(memo).toHaveValue('Try step-downs');
  });

  it('completing brings the confirmation at the top into view', async () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await screen.findByTestId('session-completed-banner');
    expect(scroll).toHaveBeenCalledWith(0, 0);
    scroll.mockRestore();
  });

  it('a progress review shows the pain history of a patient with no assessment', async () => {
    mockNotes = mockNotes.filter((n) => n.noteMode === 'session');
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add progress review' }));
    const row = within(screen.getByTestId('progress-review-card')).getByText('Pain (NRS)').closest('tr')!;
    expect(within(row).getAllByRole('cell')[2]).toHaveTextContent('4/10');
  });

  it('with nothing to compare, a due review becomes a suggestion to assess', async () => {
    mockNotes = [];
    mockVisits = ['12', '14', '17', '19', '21', '24', '26'].map((day) => ({
      id: `old-${day}`, clinicId: 'c1', patientId: 'p1', visitDate: `2026-11-${day}`, condition: 'Shoulder Pain', treatmentIds: [], deleted: false,
    }));
    render(<SessionNoteEditorPage />);
    expect(await screen.findByTestId('assessment-suggested-bar')).toHaveTextContent('No initial assessment yet.');
    expect(screen.getByTestId('condition-on-file')).toHaveTextContent('Shoulder Pain');
    expect(screen.queryByTestId('progress-review-due-bar')).toBeNull();
  });

  it('Repeat last session adds to today\'s treatments instead of replacing them (A3)', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: '+ Other' }));
    fireEvent.change(screen.getByLabelText('Custom technique'), { target: { value: 'Cupping' } });
    fireEvent.keyDown(screen.getByLabelText('Custom technique'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Repeat last session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const saved = saveSessionNoteMock.mock.calls[0][1] as { intervention: { treatments: string[] } };
    expect(saved.intervention.treatments).toEqual(expect.arrayContaining(['Cupping', 'ROM']));
  });

  it('removing the progress review stores no review fields (A12)', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add progress review' }));
    const card = screen.getByTestId('progress-review-card');
    fireEvent.click(within(card).getByRole('button', { name: 'Plateaued' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Remove from this session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const saved = saveSessionNoteMock.mock.calls[0][1] as { assessment: string; plan: string; noteDepth: string };
    expect(saved.noteDepth).toBe('visit');
    expect(saved.assessment).toBe('');
    expect(saved.plan).toBe('');
  });
});


describe('SessionNoteEditor — Fascial Manipulation block', () => {
  function withFmPlan() {
    const a = mockNotes[0].assessmentPayload as unknown as { modules?: Record<string, unknown>; chiefComplaint: Record<string, unknown> };
    a.chiefComplaint = { ...a.chiefComplaint, complaintAreas: ['knee'], side: 'Right' };
    a.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '2' },
          { segment: 'TA', side: 'Right', plane: 'La', grade: '2' },
        ],
        sequence: [
          { segment: 'GE', side: 'Right', plane: 'La' },
          { segment: 'TA', side: 'Right', plane: 'La' },
        ],
        segments: [{ segment: 'GE', side: 'Right', painful: ['Squat'] }],
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Squat', pre: 6, post: 4 }],
      },
    };
  }

  it('offers + FM when the episode has no FM yet', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    expect(screen.getByRole('button', { name: '+ FM' })).toBeTruthy();
    expect(screen.queryByTestId('fm-log-row')).toBeNull();
  });

  it('with an FM assessment: Continue FM, and a log of the segments treated that visit (no grades)', async () => {
    withFmPlan();
    render(<SessionNoteEditorPage />);
    const panel = await screen.findByTestId('session-fm-panel');
    expect(within(panel).getByRole('button', { name: 'Continue FM' })).toBeTruthy();
    const rows = within(panel).getAllByTestId('fm-log-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('GE R');
    expect(rows[0].textContent).not.toMatch(/[0-9]\+?\s*$/);
  });

  it('grading and treating a point in the pop-up is saved on the note as `fm`; Mo/Ve too', async () => {
    withFmPlan();
    render(<SessionNoteEditorPage />);
    const panel = await screen.findByTestId('session-fm-panel');
    fireEvent.click(within(panel).getByRole('button', { name: 'Continue FM' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button', { name: /GE right La, not graded/ })[0]);
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: '2+' }));
    fireEvent.click(within(dialog).getAllByRole('button', { name: /GE right La, grade 2\+/ })[0]);
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: 'Treated today' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(within(await screen.findByTestId('session-fm-panel')).getAllByTestId('fm-log-row')[0].textContent).toContain('GE R');
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const saved = saveSessionNoteMock.mock.calls[0][1] as { fm?: { cells?: unknown[] } };
    expect(saved.fm?.cells).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '2+', treated: true }]);
  });

  it('the pop-up shows the PV grid with the assessment as an earlier visit', async () => {
    withFmPlan();
    render(<SessionNoteEditorPage />);
    const panel = await screen.findByTestId('session-fm-panel');
    fireEvent.click(within(panel).getByRole('button', { name: 'Continue FM' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('fm-card-grid')).toBeTruthy();
    expect(within(dialog).getAllByTestId('pv-prior-row').length).toBeGreaterThan(0);
  });

  it('shows tracked symptoms under Subjective with last value, date and trend (C10)', async () => {
    const a = mockNotes[0].assessmentPayload as Record<string, unknown>;
    a.chiefComplaint = {
      ...(a.chiefComplaint as Record<string, unknown>),
      trackedSymptoms: [
        { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 7 },
      ],
    };
    render(<SessionNoteEditorPage />);
    const box = await screen.findByTestId('session-tracked-symptoms');
    expect(within(box).getByText('Bloating after meals')).toBeTruthy();
    expect(within(box).getByTestId('session-tracked-last').textContent).toContain('Last: 7 (0–10)');
    fireEvent.change(within(box).getByLabelText('Bloating after meals today'), {
      target: { value: '4' },
    });
    expect(within(box).getByTestId('session-tracked-trend').textContent).toBe('7 → 4');
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    const saved = saveSessionNoteMock.mock.calls[0][1] as { trackedSymptoms?: unknown[] };
    expect(saved.trackedSymptoms).toEqual([
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 4, previousValue: 7 },
    ]);
  });

  it("a reopened draft keeps its own previous → value trend even when later sessions recorded another value (C10 fix)", async () => {
    const a = mockNotes[0].assessmentPayload as Record<string, unknown>;
    a.chiefComplaint = {
      ...(a.chiefComplaint as Record<string, unknown>),
      trackedSymptoms: [{ id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 7 }],
    };
    // A completed session recorded 2 after this visit's snapshot was taken: the episode-latest value is 2.
    (mockNotes[1].assessmentPayload as Record<string, unknown>).trackedSymptoms = [
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 2 },
    ];
    mockOpenDraft = {
      ...mockNotes[1],
      id: 'd-ts',
      visitId: 'v1',
      status: 'draft',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        enrollmentId: 'enr-1',
        noteDepth: 'visit',
        subjective: { painNrs: null, oneLiner: '' },
        intervention: { treatments: [] },
        trackedSymptoms: [
          { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 4, previousValue: 7 },
        ],
      },
    } as ConsultationNote;
    render(<SessionNoteEditorPage />);
    const box = await screen.findByTestId('session-tracked-symptoms');
    expect(within(box).getByTestId('session-tracked-trend').textContent).toBe('7 → 4');
  });
});

it('a patient without a pathway sees no exercise list', async () => {
  render(<SessionNoteEditorPage />);
  await screen.findByRole('heading', { name: 'Intervention' });
  expect(screen.queryByTestId('session-exercises')).toBeNull();
  expect(screen.queryByText('Other treatment')).toBeNull();
});

describe('ACL pathway in a session note', () => {
  beforeEach(() => {
    const a = mockNotes[0]!.assessmentPayload as unknown as { pathway: unknown };
    a.pathway = {
      kind: 'aclr', status: 'active', side: 'R', surgeryDate: '2026-10-10', graft: 'hamstring', procedures: [], phase: 1,
      templateVersion: 'aclTemplate@1', attachedAt: '2026-10-12', events: [], confirmations: [],
    };
  });
  const payloadOf = () => saveSessionNoteMock.mock.calls.at(-1)![1] as Record<string, unknown>;

  it('shows the goals, saves a typed result as a test, and holds no pathway copy for an ordinary visit', async () => {
    render(<SessionNoteEditorPage />);
    const card = await screen.findByTestId('condition-card');
    expect(within(card).getByText(/of \d goals met/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: /trace/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(payloadOf().tests).toEqual([expect.objectContaining({ measureId: 'knee.effusion', grade: 'Trace' })]);
    expect(payloadOf()).not.toHaveProperty('pathway');
  });

  it('repeats the last session with its exercises, counts them as the intervention, and saves them', async () => {
    (mockNotes[1]!.assessmentPayload as { intervention: Record<string, unknown> }).intervention.exercises = [
      { name: 'Quad sets', sets: 3, reps: 10, hold: 5, effort: 4 },
    ];
    render(<SessionNoteEditorPage />);
    const list = await screen.findByTestId('session-exercises');
    expect(within(list).getByTestId('exercises-last')).toHaveTextContent('Quad sets 3 × 10, 5 s hold');
    expect(screen.getByText('Other treatment')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat last session' }));
    expect(within(list).getAllByTestId('session-exercise')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect((payloadOf().intervention as Record<string, unknown>).exercises).toEqual([{ name: 'Quad sets', sets: 3, reps: 10, hold: 5, phase: 1 }]);
  });

  it('a goal opens its exercises, and what is picked joins the list with its dose', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByTestId('condition-card');
    fireEvent.click(screen.getByRole('button', { name: 'Exercises: Quad lag' }));
    const picker = await screen.findByTestId('exercise-picker');
    const goal = within(picker).getByRole('region', { name: 'Quad lag' });
    fireEvent.click(within(goal).getByRole('checkbox', { name: 'Quad sets' }));
    fireEvent.click(within(picker).getByRole('button', { name: 'Add 1 exercise' }));
    expect(screen.queryByTestId('exercise-picker')).toBeNull();
    expect(screen.getAllByTestId('session-exercise')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect((payloadOf().intervention as Record<string, unknown>).exercises).toEqual([{ name: 'Quad sets', sets: 3, reps: 10, hold: 5, side: 'R', phase: 1 }]);
  });

  it('moves on from an ordinary visit with one reason, and Undo takes it back', async () => {
    render(<SessionNoteEditorPage />);
    const card = await screen.findByTestId('condition-card');
    fireEvent.click(within(card).getByRole('button', { name: /move on anyway/i }));
    fireEvent.click(within(card).getByRole('button', { name: 'Surgeon agreed' }));
    expect(await within(card).findByText(/^Moved on to/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(card).queryByText(/^Moved on to/)).toBeNull());
    fireEvent.click(within(card).getByRole('button', { name: /move on anyway/i }));
    fireEvent.click(within(card).getByRole('button', { name: 'Surgeon agreed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(payloadOf().pathway).toMatchObject({ phase: 2, attachedAt: '2026-10-12' });
  });

  it('asks the post-op signs and the morning after; a sore knee flags itself, and correcting it clears the flag', async () => {
    render(<SessionNoteEditorPage />);
    await screen.findByTestId('condition-card');
    expect(screen.getByText('Safety and post-op check')).toBeInTheDocument();
    const morning = screen.getByTestId('morning-after');
    fireEvent.click(within(morning).getByRole('button', { name: 'Still sore or swollen' }));
    expect(morning).toHaveTextContent('Keep today’s load the same or lower');
    expect(screen.getByRole('button', { name: 'Post-session soreness / flare' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(morning).getByRole('button', { name: 'Knee was fine' }));
    expect(screen.queryByRole('button', { name: 'Post-session soreness / flare' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /flag a concern/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Calf pain / swelling (DVT)' }));
    expect(screen.getByTestId('safety-advice')).toHaveTextContent('Possible clot. Arrange a medical review today.');
    fireEvent.click(screen.getByRole('button', { name: 'Fever or unwell' }));
    expect(screen.getByText('Contact the surgical team today.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fever or unwell' }));
    expect(screen.queryByText('Contact the surgical team today.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Contacted the surgeon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(payloadOf()).toMatchObject({ morningAfter: 'fine', safety: { ok: false, flags: ['Calf pain / swelling (DVT)'], action: 'Contacted surgeon' } });
  });
});
