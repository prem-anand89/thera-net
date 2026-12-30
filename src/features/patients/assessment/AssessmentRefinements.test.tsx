// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();
let mockPrevious: AssessmentPayloadV14 | null = null;
const mockSave = vi.fn();
const followUpPropsSeen: { label?: string; emptyText?: string }[] = [];

// Plan locks have their own tests; here nothing is locked.
vi.mock('@/components/PlanLock', () => ({ usePlanLock: () => null, PlanLock: () => null }));
vi.mock('@/components/PlanSheet', () => ({ PlanSheet: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode; [key: string]: unknown }) => (
    <a {...rest}>{children}</a>
  ),
  useNavigate: () => vi.fn(),
  useParams: () => ({ patientId: 'pat-1', noteId: 'note-1' }),
  useSearch: () => ({}),
}));

vi.mock('@/features/followUp/PatientFollowUpLine', () => ({
  PatientFollowUpLine: (props: { label?: string; emptyText?: string }) => {
    followUpPropsSeen.push({ label: props.label, emptyText: props.emptyText });
    return (
      <span data-testid="follow-up-line">
        {props.label ?? 'Follow-up'} {props.emptyText ?? 'none'}
      </span>
    );
  },
}));

// The import button needs a clinic provider; these tests are not about it.
vi.mock('./ImportExercisesButton', () => ({ ImportExercisesButton: () => null }));

vi.mock('./useAssessmentEditor', () => ({
  useAssessmentEditor: () => {
    const [, setTick] = useState(0);
    return {
      canViewClinicalNotes: true,
      canPrintNotes: true,
      ready: true,
      patient: { id: 'pat-1', name: 'Priya Reddy', mrno: '00214' },
      therapists: [{ id: 'th-1', name: 'Dr. Kumar' }],
      therapistId: 'th-1',
      setTherapistId: vi.fn(),
      visitDate: '2026-11-24',
      today: '2026-11-24',
      status: 'draft',
      persistedNoteId: 'note-1',
      readOnly: false,
      busy: false,
      error: '',
      saveIndicator: 'saved',
      payload: mockPayload,
      previous: mockPrevious,
      updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
        mockPayload = updater(mockPayload);
        setTick((t) => t + 1);
      },
      save: mockSave,
    };
  },
}));

import { AssessmentEditorPage } from './AssessmentEditorPage';
import { RED_FLAGS } from '@/domain/assessment/sentences/safety';
import { AssessmentUndoProvider, getCompleteReminders } from './AssessmentRefinements';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { HistorySection } from './HistorySection';
import { InterventionSection } from './InterventionSection';
import { ObjectiveSection } from './ObjectiveSection';
import { PlanSection } from './PlanSection';

function StatefulSectionHarness({
  initial,
  renderSection,
}: {
  initial: AssessmentPayloadV14;
  renderSection: (
    payload: AssessmentPayloadV14,
    onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void,
  ) => React.ReactNode;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(initial);
  return (
    <AssessmentUndoProvider>
      {renderSection(payload, (updater) => setPayload((prev) => updater(prev)))}
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mockPayload = emptyPayloadV14();
  mockPrevious = null;
  mockSave.mockReset();
  followUpPropsSeen.length = 0;
  delete document.documentElement.dataset.editorFocus;
});

/* -------------------------------------------------------------------------- */
/* Part 1: Undo after ✕ across every section                                  */
/* -------------------------------------------------------------------------- */

// Heavy full-editor renders: they pass in ~6 s alone but can exceed 15 s when the whole suite runs in parallel.
describe('P3 slice 6 part 1 — Undo after ✕', { timeout: 60_000 }, () => {
  it('restores a removed Chief complaint limited activity and secondary complaint at the exact index', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.limitedActivities = ['Walking', 'Stairs', 'Running'];
    initial.chiefComplaint.secondaryComplaints = [
      { id: 'sec-1', region: 'Hip', side: 'Left', description: 'Tight hip' },
      { id: 'sec-2', region: 'Lumbar', description: 'Morning ache' },
    ];

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <ChiefComplaintSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    // Remove middle limited activity ("Stairs" at index 1)
    const removeActBtns = screen.getAllByRole('button', { name: 'Remove activity' });
    fireEvent.click(removeActBtns[0]);

    const toast = screen.getByTestId('undo-toast');
    expect(toast.getAttribute('role')).toBe('status');
    expect(toast.textContent).toContain('Removed Stairs');
    expect(JSON.parse(screen.getByTestId('payload-json').textContent!).chiefComplaint.limitedActivities).toEqual([
      'Walking',
      'Running',
    ]);

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(screen.queryByTestId('undo-toast')).toBeNull();
    expect(JSON.parse(screen.getByTestId('payload-json').textContent!).chiefComplaint.limitedActivities).toEqual([
      'Walking',
      'Stairs',
      'Running',
    ]);

    // Remove first secondary complaint ("Tight hip") and Undo restores it at index 0
    const removeSecBtns = screen.getAllByRole('button', { name: 'Remove' });
    fireEvent.click(removeSecBtns[0]);
    const secToast = screen.getByTestId('undo-toast');
    expect(secToast.textContent).toContain('Removed Tight hip');
    fireEvent.click(within(secToast).getByRole('button', { name: 'Undo' }));
    const restoredSec = JSON.parse(screen.getByTestId('payload-json').textContent!).chiefComplaint
      .secondaryComplaints;
    expect(restoredSec.map((s: { id: string }) => s.id)).toEqual(['sec-1', 'sec-2']);
    expect(restoredSec[0].description).toBe('Tight hip');
  });

  it('restores a removed History surgery row at the exact same position with all values', () => {
    const initial = emptyPayloadV14();
    initial.history.surgeries = [
      { date: '2024-03', region: 'Knee', side: 'Right', detail: 'ACL reconstruction', recovery: 'Full' },
      { date: '2021-06', region: 'Shoulder', side: 'Left', detail: 'Labral repair', recovery: 'Partial' },
    ];

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <HistorySection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    // A saved row reads as a summary line; Edit opens it (with ✕).
    fireEvent.click(screen.getByRole('button', { name: 'Edit Surgery 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove surgery 1' }));
    const toast = screen.getByTestId('undo-toast');
    expect(toast.getAttribute('role')).toBe('status');
    expect(toast.textContent).toContain('Removed ACL reconstruction');
    expect(JSON.parse(screen.getByTestId('payload-json').textContent!).history.surgeries).toHaveLength(1);

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    const surgeries = JSON.parse(screen.getByTestId('payload-json').textContent!).history.surgeries;
    expect(surgeries).toHaveLength(2);
    expect(surgeries[0]).toMatchObject({
      date: '2024-03',
      region: 'Knee',
      side: 'Right',
      detail: 'ACL reconstruction',
      recovery: 'Full',
    });
  });

  it('restores removed Objective rows (ROM, Strength, Special test) at their exact position with values', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.objective.rom = [
      { movement: 'Flexion', side: 'R', active: 100, unit: 'deg' },
      { movement: 'Extension', side: 'R', active: -5, painful: true, unit: 'deg' },
      { movement: 'Internal rotation', side: 'R', active: 20, unit: 'deg' },
    ];
    initial.objective.strength = [
      { muscle: 'Quadriceps', side: 'R', grade: '4' },
      { muscle: 'Hamstrings', side: 'R', grade: '5' },
    ];
    initial.objective.specialTests = [
      { test: 'Lachman', side: 'R', result: 'Positive' },
      { test: 'McMurray', side: 'R', result: 'Negative' },
    ];

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <ObjectiveSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    // Remove middle ROM row (Extension)
    const removeExtBtns = screen.getAllByRole('button', { name: 'Remove Extension' });
    fireEvent.click(removeExtBtns[0]);
    const romToast = screen.getByTestId('undo-toast');
    expect(romToast.textContent).toContain('Removed Extension');
    expect(
      JSON.parse(screen.getByTestId('payload-json').textContent!).objective.rom.map(
        (r: { movement: string }) => r.movement,
      ),
    ).toEqual(['Flexion', 'Internal rotation']);

    fireEvent.click(within(romToast).getByRole('button', { name: 'Undo' }));
    const restoredRom = JSON.parse(screen.getByTestId('payload-json').textContent!).objective.rom;
    expect(restoredRom.map((r: { movement: string }) => r.movement)).toEqual([
      'Flexion',
      'Extension',
      'Internal rotation',
    ]);
    expect(restoredRom[1]).toMatchObject({ movement: 'Extension', side: 'R', active: -5, painful: true });

    // Remove first Strength row (Quadriceps) and restore at index 0
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Quadriceps' })[0]);
    expect(screen.getByTestId('undo-toast').textContent).toContain('Removed Quadriceps');
    fireEvent.click(within(screen.getByTestId('undo-toast')).getByRole('button', { name: 'Undo' }));
    const restoredStr = JSON.parse(screen.getByTestId('payload-json').textContent!).objective.strength;
    expect(restoredStr.map((r: { muscle: string }) => r.muscle)).toEqual(['Quadriceps', 'Hamstrings']);
    expect(restoredStr[0].grade).toBe('4');

    // Remove first Special test (Lachman) and restore at index 0
    fireEvent.click(screen.getByRole('button', { name: 'Remove Lachman' }));
    expect(screen.getByTestId('undo-toast').textContent).toContain('Removed Lachman');
    fireEvent.click(within(screen.getByTestId('undo-toast')).getByRole('button', { name: 'Undo' }));
    const restoredSt = JSON.parse(screen.getByTestId('payload-json').textContent!).objective.specialTests;
    expect(restoredSt.map((r: { test: string }) => r.test)).toEqual(['Lachman', 'McMurray']);
    expect(restoredSt[0].result).toBe('Positive');
  });

  it('restores a removed Intervention treatment at its exact index with dose values', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      { category: 'Manual therapy', type: 'MFR', region: 'IT band', duration: '10 mins' },
      { category: 'Modality', type: 'TENS', duration: '15 mins' },
    ];

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <InterventionSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove MFR' }));
    const toast = screen.getByTestId('undo-toast');
    expect(toast.textContent).toContain('Removed MFR');
    expect(
      JSON.parse(screen.getByTestId('payload-json').textContent!).treatment.interventionDosage,
    ).toHaveLength(1);

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    const doses = JSON.parse(screen.getByTestId('payload-json').textContent!).treatment
      .interventionDosage;
    expect(doses.map((d: { type: string }) => d.type)).toEqual(['MFR', 'TENS']);
    expect(doses[0]).toMatchObject({ region: 'IT band', duration: '10 mins' });
  });

  it('restores removed Plan goals at their exact index, replaces toast on new removal, and auto-dismisses after 6 s', () => {
    vi.useFakeTimers();
    const initial = emptyPayloadV14();
    initial.plan.goals = [
      { description: 'Climb stairs', term: 'Short-term', status: 'Active', target: 'NRS 2/10' },
      { description: 'Run 5 km', term: 'Long-term', status: 'Active' },
      { description: 'Squat to parallel', term: 'Long-term', status: 'Active' },
    ];

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <PlanSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    // Remove first goal, then immediately remove the next — only one toast is shown (replaces earlier)
    fireEvent.click(screen.getByRole('button', { name: 'Remove goal 1' }));
    expect(screen.getByTestId('undo-toast').textContent).toContain('Removed Climb stairs');

    fireEvent.click(screen.getByRole('button', { name: 'Remove goal 1' }));
    const toasts = screen.getAllByTestId('undo-toast');
    expect(toasts).toHaveLength(1);
    expect(toasts[0].textContent).toContain('Removed Run 5 km');

    // Undo restores Run 5 km at index 0; the earlier removal stays removed
    fireEvent.click(within(toasts[0]).getByRole('button', { name: 'Undo' }));
    const afterUndo = JSON.parse(screen.getByTestId('payload-json').textContent!);
    expect(afterUndo.plan.goals.map((g: { description: string }) => g.description)).toEqual([
      'Run 5 km',
      'Squat to parallel',
    ]);

    // Auto-dismiss after 6 seconds
    fireEvent.click(screen.getByRole('button', { name: 'Remove goal 2' }));
    expect(screen.getByTestId('undo-toast')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.queryByTestId('undo-toast')).toBeNull();
  });

  it('restores a removed Intervention exercise line at its exact index with its dose and home mark', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercises: [
          { name: 'Quad sets', sets: 3, reps: 10, hold: 5, home: { frequency: 'Daily' } },
          { name: 'Heel slides', sets: 2, reps: 15 },
        ],
      },
    ];
    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <InterventionSection payload={p} previous={null} usual={null} onChange={onChange} readOnly={false} />
        )}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove exercise 1 from Strengthening (general)' }));
    const toast = screen.getByTestId('undo-toast');
    expect(toast.textContent).toContain('Removed Quad sets');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    const lines = JSON.parse(screen.getByTestId('payload-json').textContent!).treatment.interventionDosage[0].exercises;
    expect(lines.map((e: { name: string }) => e.name)).toEqual(['Quad sets', 'Heel slides']);
    expect(lines[0]).toMatchObject({ sets: 3, reps: 10, hold: 5, home: { frequency: 'Daily' } });
  });

  it('restores a removed body-chart mark at the exact position via Undo', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';
    mockPayload.bodyChart = {
      marks: [],
      segments: [
        { segment: 'GE|Right', symptom: 'Pain', note: 'Medial joint line' },
        { segment: 'LU|N/A', symptom: 'Stiffness' },
      ],
    };
    window.localStorage.setItem('theranet.assessment.railOpen', '1');

    render(<AssessmentEditorPage />);

    const detail = screen.getAllByTestId('body-chart-detail')[0];
    fireEvent.click(within(detail).getByRole('button', { name: 'Remove mark' }));

    const toast = screen.getByTestId('undo-toast');
    expect(toast.textContent).toContain('Removed Right Knee pain mark');
    expect(mockPayload.bodyChart?.segments).toHaveLength(1);

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(mockPayload.bodyChart?.segments).toEqual([
      { segment: 'GE|Right', symptom: 'Pain', note: 'Medial joint line' },
      { segment: 'LU|N/A', symptom: 'Stiffness' },
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* Part 2: Last visit's values on a re-assessment                             */
/* -------------------------------------------------------------------------- */

describe('P3 slice 6 part 2 — Last visit values on a re-assessment', () => {
  it('shows "last: 100°" on R knee flexion and nothing on L without changing today payload', () => {
    const previous = emptyPayloadV14();
    previous.chiefComplaint.anatomicalRegion = 'Knee';
    previous.chiefComplaint.primaryComplaint = ['Pain'];
    previous.chiefComplaint.painProfile = { nrs: { current: 7 }, aggravating: [], easing: [] };
    previous.objective.rom = [{ movement: 'Flexion', side: 'R', active: 100, unit: 'deg' }];
    previous.objective.strength = [
      { muscle: 'Quadriceps', side: 'R', grade: '4', peak: 52, unit: 'N' },
    ];

    const today = emptyPayloadV14();
    today.chiefComplaint.anatomicalRegion = 'Knee';
    today.chiefComplaint.primaryComplaint = ['Pain'];

    render(
      <StatefulSectionHarness
        initial={today}
        renderSection={(p, onChange) => (
          <>
            <ChiefComplaintSection payload={p} previous={previous} onChange={onChange} readOnly={false} />
            <ObjectiveSection payload={p} previous={previous} onChange={onChange} readOnly={false} />
          </>
        )}
      />,
    );

    // Chief complaint NRS shows "last: 7/10"
    expect(screen.getByTestId('nrs-last-current').textContent).toBe('last: 7/10');

    // Add Flexion ROM row and Quadriceps strength row on today's note (no values entered)
    fireEvent.click(screen.getByRole('button', { name: '+ Flexion' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Quadriceps' }));

    expect(screen.getByTestId('rom-last-Flexion-R').textContent).toBe('last: 100°');
    expect(screen.queryByTestId('rom-last-Flexion-L')).toBeNull();

    expect(screen.getByTestId('strength-last-Quadriceps-R').textContent).toBe('last: 4/5 · 52 N');
    expect(screen.queryByTestId('strength-last-Quadriceps-L')).toBeNull();

    // Today's payload is completely unchanged (previous values never copied into today)
    const snapshot = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(snapshot.objective.rom).toBeUndefined();
    expect(snapshot.objective.strength).toBeUndefined();
    expect(snapshot.chiefComplaint.painProfile).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/* Part 3: Soft reminder at Complete + Part 4: Clearer follow-up line         */
/* -------------------------------------------------------------------------- */

const allNo = () => Object.fromEntries(RED_FLAGS.map((f) => [f.id, 'No' as const]));

describe('P3 slice 6 parts 3 & 4 — Complete reminder sheet & follow-up line', () => {
  it('lists every missing item on a chief-complaint-only note, jumps on link click, and completes anyway', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';

    render(<AssessmentEditorPage />);

    // Part 4 + H2b: header Row 2 PatientFollowUpLine receives label="Follow-up:" emptyText="not set"
    expect(followUpPropsSeen.length).toBeGreaterThan(0);
    for (const seen of followUpPropsSeen) {
      expect(seen.label).toBe('Follow-up:');
      expect(seen.emptyText).toBe('not set');
    }

    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(mockSave).not.toHaveBeenCalled();

    const sheet = screen.getByTestId('complete-reminder-sheet');
    const items = within(sheet)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.replace('→', '').trim());
    expect(items).toEqual([
      'Safety not screened',
      'No working diagnosis',
      'No goal set',
      'No treatment recorded',
      'Objective empty',
    ]);

    // Clicking a link closes the sheet and scrolls/opens that section
    fireEvent.click(within(sheet).getByRole('button', { name: /No goal set/ }));
    expect(screen.queryByTestId('complete-reminder-sheet')).toBeNull();
    expect(scrollIntoView).toHaveBeenCalled();
    expect(
      within(document.getElementById('sec-plan')!).getByRole('button', { name: 'Collapse Plan & goals' }),
    ).toBeTruthy();

    // Re-open and click "Complete anyway"
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(within(screen.getByTestId('complete-reminder-sheet')).getByRole('button', { name: 'Complete anyway' }));
    expect(mockSave).toHaveBeenCalledWith('completed');
  });

  it('merges a positive red flag first in rust inside the same confirmation sheet', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    mockPayload.screening.redFlags = { ...allNo(), 'cauda-equina': 'Yes' };
    mockPayload.impression = { workingDiagnosis: 'Mechanical low back pain' };
    mockPayload.objective.observation = [{ finding: 'Guarding' }];
    mockPayload.treatment.interventionDosage = [{ category: 'Manual therapy', type: 'MFR' }];
    mockPayload.plan.goals = [{ description: 'Sit 30 min', term: 'Short-term', status: 'Active' }];

    render(<AssessmentEditorPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    const sheet = screen.getByTestId('complete-reminder-sheet');
    const buttons = within(sheet)
      .getAllByRole('listitem')
      .map((li) => within(li).getByRole('button'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute('data-tone')).toBe('concern');
    expect(buttons[0].textContent).toContain('1 red flag marked Yes in Safety');

    fireEvent.click(within(sheet).getByRole('button', { name: 'Complete anyway' }));
    expect(mockSave).toHaveBeenCalledWith('completed', { skipRedFlagConfirm: true });
  });

  it('completes a full note immediately without opening a reminder sheet', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.statements = { noRedFlagsReviewed: true };
    mockPayload.screening.redFlags = allNo();
    mockPayload.impression = { workingDiagnosis: 'Mechanical low back pain' };
    mockPayload.objective.rom = [{ movement: 'Flexion', side: 'R', active: 110, unit: 'deg' }];
    mockPayload.treatment.interventionDosage = [{ category: 'Manual therapy', type: 'MFR' }];
    mockPayload.plan.goals = [{ description: 'Walk 30 min', term: 'Short-term', status: 'Active' }];

    render(<AssessmentEditorPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(screen.queryByTestId('complete-reminder-sheet')).toBeNull();
    expect(mockSave).toHaveBeenCalledWith('completed');
  });
});

/* -------------------------------------------------------------------------- */
/* Part 5: Enter moves to the next number field; Shift+Enter moves back       */
/* -------------------------------------------------------------------------- */

describe('P3 slice 6 part 5 — Enter moves to the next number field', () => {
  it('moves focus R flexion → L flexion → next movement R on Enter and backwards on Shift+Enter', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';

    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <ObjectiveSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Flexion' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Extension' }));

    const flexR = screen.getByLabelText('Flexion R active degrees') as HTMLInputElement;
    const flexL = screen.getByLabelText('Flexion L active degrees') as HTMLInputElement;
    const extR = screen.getByLabelText('Extension R active degrees') as HTMLInputElement;

    flexR.focus();
    expect(document.activeElement).toBe(flexR);

    fireEvent.keyDown(flexR, { key: 'Enter' });
    expect(document.activeElement).toBe(flexL);

    fireEvent.keyDown(flexL, { key: 'Enter' });
    expect(document.activeElement).toBe(extR);

    fireEvent.keyDown(extR, { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(flexL);

    fireEvent.keyDown(flexL, { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(flexR);

    // Textareas keep Enter for a new line (not intercepted by number navigation)
    const objNotes = screen.getByLabelText(/Examination notes/i);
    objNotes.focus();
    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    objNotes.dispatchEvent(enterEvent);
    expect(enterEvent.defaultPrevented).toBe(false);
  });

  it('navigates across Plan visits/wk and duration with Enter and Shift+Enter', () => {
    render(
      <StatefulSectionHarness
        initial={emptyPayloadV14()}
        renderSection={(p, onChange) => (
          <PlanSection payload={p} onChange={onChange} readOnly={false} />
        )}
      />,
    );

    const freq = screen.getByLabelText('Visits per week') as HTMLInputElement;
    const dur = screen.getByLabelText('Duration in weeks') as HTMLInputElement;

    freq.focus();
    fireEvent.keyDown(freq, { key: 'Enter' });
    expect(document.activeElement).toBe(dur);

    fireEvent.keyDown(dur, { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(freq);
  });

  it('navigates across Intervention exercise sets, reps and hold with Enter and Shift+Enter', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      { category: 'Therapeutic exercise', type: 'Strengthening (general)', exercises: [{ name: 'Quad sets' }] },
    ];
    render(
      <StatefulSectionHarness
        initial={initial}
        renderSection={(p, onChange) => (
          <InterventionSection payload={p} previous={null} usual={null} onChange={onChange} readOnly={false} />
        )}
      />,
    );
    const sets = screen.getByLabelText('Strengthening (general) exercise 1 sets') as HTMLInputElement;
    const reps = screen.getByLabelText('Strengthening (general) exercise 1 reps') as HTMLInputElement;
    const hold = screen.getByLabelText('Strengthening (general) exercise 1 hold') as HTMLInputElement;
    sets.focus();
    fireEvent.keyDown(sets, { key: 'Enter' });
    expect(document.activeElement).toBe(reps);
    fireEvent.keyDown(reps, { key: 'Enter' });
    expect(document.activeElement).toBe(hold);
    fireEvent.keyDown(hold, { key: 'Enter', shiftKey: true });
    expect(document.activeElement).toBe(reps);
  });
});

describe('Complete reminder — FM', () => {
  it('nudges when points are graded but none marked treated; quiet otherwise', () => {
    const p = emptyPayloadV14();
    const summaries = { objective: 'x', intervention: 'x' };
    expect(getCompleteReminders(p, summaries).some((i) => i.key === 'fm-treated')).toBe(false);
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2' }] } };
    expect(getCompleteReminders(p, summaries).some((i) => i.key === 'fm-treated')).toBe(true);
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true }] } };
    expect(getCompleteReminders(p, summaries).some((i) => i.key === 'fm-treated')).toBe(false);
  });
});

describe('red flag reminder', () => {
  const reminder = (p: AssessmentPayloadV14) =>
    getCompleteReminders(p, {} as Parameters<typeof getCompleteReminders>[1]).find((i) => i.key === 'safety')?.label;
  it('one answer is not a screening', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    expect(reminder(p)).toBe('Safety not screened');
    p.screening.redFlags = { [RED_FLAGS[0].id]: 'No' };
    expect(reminder(p)).toBe('4 of 5 red flags not answered');
    p.screening.redFlags = allNo();
    expect(reminder(p)).toBeUndefined();
  });
  it('a note completed before the rule is not reminded again', () => {
    const p = emptyPayloadV14();
    p.screening = { redFlags: { [RED_FLAGS[0].id]: 'No' } };
    expect(reminder(p)).toBeUndefined();
  });
});
