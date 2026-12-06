// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { chartLayers } from '@/domain/assessment/chartLayers';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import { keyFindings } from '@/domain/assessment/keyFindings';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { AssessmentRightRail } from './AssessmentRightRail';
import { RED_FLAGS } from '@/domain/assessment/sentences/safety';
import { ImpressionSection } from './ImpressionSection';

afterEach(cleanup);

function Harness({
  initial,
  previous,
  previousDate,
  readOnly = false,
  onJump,
}: {
  initial?: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  previousDate?: string | null;
  readOnly?: boolean;
  onJump?: (key: string) => void;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <AssessmentUndoProvider>
      <div>
        <ImpressionSection
          payload={payload}
          previous={previous}
          previousDate={previousDate}
          onChange={(updater) => setPayload(updater)}
          readOnly={readOnly}
          onJump={onJump}
        />
        <output data-testid="imp-fold">{impressionSentence(payload, 'fold')}</output>
        <output data-testid="imp-print">{impressionSentence(payload, 'print')}</output>
        <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
      </div>
    </AssessmentUndoProvider>
  );
}

describe('ImpressionSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Impression through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-clinical-impression': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Working diagnosis'), {
      target: { value: 'Medial compartment knee osteoarthritis' },
    });

    const irrGroup = screen.getByRole('group', { name: 'Irritability' });
    fireEvent.click(within(irrGroup).getByRole('button', { name: 'Moderate' }));

    const progGroup = screen.getByRole('group', { name: 'Prognosis' });
    fireEvent.click(within(progGroup).getByRole('button', { name: 'Favourable' }));

    fireEvent.click(screen.getByRole('button', { name: '+ Precautions' }));
    fireEvent.change(screen.getByLabelText(/Precautions \/ contraindications/), {
      target: { value: 'Avoid deep loaded flexion' },
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Reasoning & differential' }));
    fireEvent.change(screen.getByLabelText('Reasoning & differential'), {
      target: {
        value: 'Joint-line tenderness and morning stiffness favour OA; night pain warrants GP review',
      },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-clinical-impression|fold'] ??
      expectedL.export.sections['sec-clinical-impression'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-clinical-impression|print'] ??
      expectedL.export.sections['sec-clinical-impression'].print;

    expect(screen.getByTestId('imp-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('imp-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Impression through the UI and matches fold and print', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-clinical-impression': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Working diagnosis'), {
      target: { value: 'Patellofemoral pain' },
    });

    expect(screen.getByTestId('imp-fold').textContent).toBe(
      expectedA.export.sections['sec-clinical-impression'].fold,
    );
    expect(screen.getByTestId('imp-print').textContent).toBe(
      expectedA.export.sections['sec-clinical-impression'].print,
    );
  });

  it('prints empty string when untouched and displays read-only template badge when a template is set', () => {
    const { unmount } = render(<Harness />);
    expect(screen.getByTestId('imp-fold').textContent).toBe('');
    expect(screen.getByTestId('imp-print').textContent).toBe('');
    expect(screen.queryByTestId('impression-template-badge')).toBeNull();
    unmount();

    const withTpl = emptyPayloadV14();
    withTpl.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    render(<Harness initial={withTpl} />);

    expect(screen.getByTestId('impression-template-badge').textContent).toBe(
      'Post-op Total Knee Replacement (TKR)',
    );
    expect(screen.getByTestId('imp-print').textContent).toBe('');
  });

  it('shows the read-only Observed line only when posture items or movement faults exist, jumps to Objective on click, and excludes them from keyFindings and chartLayers (P3 slice 7)', () => {
    // Only non-posture observation -> Observed line stays hidden
    const onlyTissue = emptyPayloadV14();
    onlyTissue.objective.observation = [
      { finding: 'Joint effusion', grade: 'Moderate' },
      { finding: 'Bruising' },
    ];
    const { unmount } = render(<Harness initial={onlyTissue} />);
    expect(screen.queryByTestId('impression-observed')).toBeNull();
    unmount();

    // Posture + movement faults -> Observed line appears, jumps to objective, not in keyFindings or body chart
    const withObserved = emptyPayloadV14();
    withObserved.chiefComplaint.anatomicalRegion = 'Knee';
    withObserved.chiefComplaint.side = 'Right';
    withObserved.objective.observation = [{ finding: 'Left rib flare' }];
    withObserved.objective.functionalScreen = [
      {
        name: 'Single-leg squat',
        faults: [{ fault: 'Dynamic knee valgus', side: 'R' }, { fault: 'Trunk lean' }],
      },
      { name: 'Gait', faults: [{ fault: 'Antalgic' }] },
    ];
    const onJump = vi.fn();
    render(<Harness initial={withObserved} onJump={onJump} />);

    const observed = screen.getByTestId('impression-observed');
    expect(observed.textContent).toContain('Observed');
    expect(observed.textContent).toContain('Left rib flare');
    expect(observed.textContent).toContain(
      'single-leg squat: R dynamic knee valgus, trunk lean; gait: antalgic',
    );
    fireEvent.click(observed);
    expect(onJump).toHaveBeenCalledWith('objective');

    // Not added to key findings or body chart badges
    const kf = keyFindings(withObserved).filter((f) => f.kind !== 'subj');
    expect(kf).toEqual([]);
    const layers = chartLayers(withObserved, '2026-11-25');
    expect(layers.get('GE|Right')?.findings ?? []).toEqual([]);
  });
});

describe('ImpressionSection & Visit Snapshot (P3 slice 9)', { timeout: 60_000 }, () => {
  it('closes and reopens Precautions and Reasoning even when populated, keeping the count badge, and renders Precautions as a growing textarea', () => {
    const initial = emptyPayloadV14();
    initial.impression = {
      precautions: 'Avoid deep loaded flexion',
      reasoning: 'Joint-line tenderness favours OA',
    };
    render(<Harness initial={initial} />);

    // Both start open when pre-populated; Precautions is a 2-row textarea
    const precBox = screen.getByLabelText(/Precautions \/ contraindications/);
    expect(precBox.tagName).toBe('TEXTAREA');
    expect(precBox.getAttribute('rows')).toBe('2');
    expect(screen.getByLabelText('Reasoning & differential')).toBeTruthy();

    // Close Precautions -> box hides, toggle keeps "· 1"
    fireEvent.click(screen.getByRole('button', { name: '− Precautions · 1' }));
    expect(screen.queryByLabelText(/Precautions \/ contraindications/)).toBeNull();
    const closedPrecBtn = screen.getByRole('button', { name: '+ Precautions · 1' });
    expect(closedPrecBtn).toBeTruthy();

    // Reopen Precautions -> box returns with text intact
    fireEvent.click(closedPrecBtn);
    expect(
      (screen.getByLabelText(/Precautions \/ contraindications/) as HTMLTextAreaElement).value,
    ).toBe('Avoid deep loaded flexion');

    // Close & reopen Reasoning -> same behaviour
    fireEvent.click(screen.getByRole('button', { name: '− Reasoning & differential · 1' }));
    expect(screen.queryByLabelText('Reasoning & differential')).toBeNull();
    const closedReasonBtn = screen.getByRole('button', { name: '+ Reasoning & differential · 1' });
    fireEvent.click(closedReasonBtn);
    expect(
      (screen.getByLabelText('Reasoning & differential') as HTMLTextAreaElement).value,
    ).toBe('Joint-line tenderness favours OA');
  });

  it('displays "Favourable" while storing "Favorable", and applies concern tones to High irritability and Poor prognosis', () => {
    render(<Harness />);

    const progGroup = screen.getByRole('group', { name: 'Prognosis' });
    const favBtn = within(progGroup).getByRole('button', { name: 'Favourable' });
    fireEvent.click(favBtn);
    expect(favBtn.getAttribute('data-tone')).toBe('clear');

    const storedAfterFav = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;
    expect(storedAfterFav.impression?.prognosis).toBe('Favorable');

    const poorBtn = within(progGroup).getByRole('button', { name: 'Poor' });
    fireEvent.click(poorBtn);
    expect(poorBtn.getAttribute('data-tone')).toBe('concern');

    const irrGroup = screen.getByRole('group', { name: 'Irritability' });
    const highBtn = within(irrGroup).getByRole('button', { name: 'High' });
    fireEvent.click(highBtn);
    expect(highBtn.getAttribute('data-tone')).toBe('concern');
  });

  it('updates diagnosis placeholder by region and fills diagnosis from the condition template chip', () => {
    const lumbar = emptyPayloadV14();
    lumbar.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    const { unmount } = render(<Harness initial={lumbar} />);
    expect(screen.getByLabelText('Working diagnosis').getAttribute('placeholder')).toBe(
      'e.g. Non-specific low back pain',
    );
    unmount();

    const tkr = emptyPayloadV14();
    tkr.chiefComplaint.anatomicalRegion = 'Knee';
    tkr.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    render(<Harness initial={tkr} />);
    expect(screen.getByLabelText('Working diagnosis').getAttribute('placeholder')).toBe(
      'e.g. Patellofemoral pain',
    );

    const chip = screen.getByRole('button', {
      name: 'Use as working diagnosis: Post-op Total Knee Replacement (TKR)',
    });
    fireEvent.click(chip);
    expect((screen.getByLabelText('Working diagnosis') as HTMLInputElement).value).toBe(
      'Post-op Total Knee Replacement (TKR)',
    );
    // Chip hides once diagnosis is populated
    expect(
      screen.queryByRole('button', { name: /Use as working diagnosis:/ }),
    ).toBeNull();
  });

  it('shows previous impression, carries forward only empty fields, reverses via Undo toast, and hides when absent or read-only', () => {
    const prev = emptyPayloadV14();
    prev.impression = {
      workingDiagnosis: 'Right patellofemoral pain',
      irritability: 'Moderate',
      prognosis: 'Favorable',
      precautions: 'Avoid deep loaded flexion',
    };

    // Today already has irritability = Low; Carry forward must keep Low and fill only empty fields
    const today = emptyPayloadV14();
    today.impression = { irritability: 'Low' };

    const { unmount } = render(<Harness initial={today} previous={prev} />);
    const banner = screen.getByTestId('impression-previous');
    expect(banner.textContent).toContain(
      'Previous: Right patellofemoral pain · Moderate irritability · Favourable prognosis',
    );

    fireEvent.click(within(banner).getByRole('button', { name: 'Carry forward' }));
    const afterCarry = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;
    expect(afterCarry.impression).toEqual({
      workingDiagnosis: 'Right patellofemoral pain',
      irritability: 'Low', // untouched
      prognosis: 'Favorable',
      // Precautions (often time-limited) are never carried forward
    });
    expect(screen.getByTestId('undo-toast').textContent).toContain('Carried forward the previous impression');

    // Undo toast reverses only the carried fields
    const toast = screen.getByTestId('undo-toast');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    const afterUndo = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;
    expect(afterUndo.impression).toEqual({ irritability: 'Low' });
    unmount();

    // Hidden when no previous note
    const { unmount: unmountNoPrev } = render(<Harness initial={emptyPayloadV14()} previous={null} />);
    expect(screen.queryByTestId('impression-previous')).toBeNull();
    unmountNoPrev();

    // Hidden on read-only notes
    render(<Harness initial={emptyPayloadV14()} previous={prev} readOnly />);
    expect(screen.queryByTestId('impression-previous')).toBeNull();
  });

  it('shows read-only safety reminder inside Precautions when allergy/blood thinner exist and hides it when none exist', () => {
    const clean = emptyPayloadV14();
    clean.history.allergies = 'NKDA';
    const { unmount } = render(<Harness initial={clean} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Precautions' }));
    expect(screen.queryByTestId('impression-safety-reminder')).toBeNull();
    unmount();

    const withRisks = emptyPayloadV14();
    withRisks.history.allergies = 'adhesive tape';
    withRisks.screening.bloodThinner = { yes: true, details: 'Aspirin 75 mg' };
    withRisks.screening.pregnancy = 'Yes';
    render(<Harness initial={withRisks} />);

    fireEvent.click(screen.getByRole('button', { name: '+ Precautions' }));
    const reminder = screen.getByTestId('impression-safety-reminder');
    expect(reminder.textContent).toBe(
      'Already noted: Allergy — adhesive tape · Blood thinner — Aspirin 75 mg · Pregnancy — currently pregnant',
    );
    // Never copied into impression.precautions
    expect(
      (screen.getByLabelText(/Precautions \/ contraindications/) as HTMLTextAreaElement).value,
    ).toBe('');
  });

  it('merges Key findings and Observed into one summary card and tints positive test chips with concern tone', () => {
    const empty = emptyPayloadV14();
    const { unmount } = render(<Harness initial={empty} />);
    expect(screen.queryByTestId('impression-summary-card')).toBeNull();
    unmount();

    const withFindings = emptyPayloadV14();
    withFindings.chiefComplaint.anatomicalRegion = 'Knee';
    withFindings.chiefComplaint.side = 'Right';
    withFindings.objective.specialTests = [{ test: 'Lachman', side: 'R', result: 'Positive' }];
    withFindings.objective.observation = [{ finding: 'Genu valgum' }];
    render(<Harness initial={withFindings} />);

    const card = screen.getByTestId('impression-summary-card');
    expect(within(card).getByTestId('impression-key-findings')).toBeTruthy();
    expect(within(card).getByTestId('impression-observed')).toBeTruthy();

    const testChip = within(card).getByRole('button', { name: /Lachman R positive/i });
    expect(testChip.getAttribute('data-tone')).toBe('concern');

    const subjChip = within(card).getByRole('button', { name: /R Knee/i });
    expect(subjChip.getAttribute('data-tone')).toBeNull();
  });

  it('shows prognosis in Visit Snapshot (AssessmentRightRail), including when only prognosis is set', () => {
    const onlyProg = emptyPayloadV14();
    onlyProg.impression = { prognosis: 'Guarded' };

    const { rerender } = render(
      <AssessmentRightRail
        open
        onClose={vi.fn()}
        payload={onlyProg}
        onSelectRegion={vi.fn()}
        readOnly={false}
        onJump={vi.fn()}
      />,
    );

    // Click the desktop Visit Snapshot tab (rail renders desktop + mobile drawer copies)
    fireEvent.click(screen.getAllByRole('button', { name: 'Visit Snapshot' })[0]);
    expect(screen.getAllByText('Working impression').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Guarded prognosis').length).toBeGreaterThan(0);

    const fullImp = emptyPayloadV14();
    fullImp.impression = {
      workingDiagnosis: 'Patellofemoral pain',
      irritability: 'Moderate',
      prognosis: 'Favorable',
    };
    rerender(
      <AssessmentRightRail
        open
        onClose={vi.fn()}
        payload={fullImp}
        onSelectRegion={vi.fn()}
        readOnly={false}
        onJump={vi.fn()}
      />,
    );
    expect(
      screen.getAllByText('Patellofemoral pain · Moderate irritability · Favourable prognosis').length,
    ).toBeGreaterThan(0);
  });

  it('Visit Snapshot uses the shared rules: pin names, red-flag status, all alerts, dates, goals (Claude, slice 9 review)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective = {
      rom: [
        { movement: 'Knee flexion', side: 'R', active: 110, painful: true, unit: 'deg' },
        { movement: 'Knee flexion', side: 'L', active: 135, unit: 'deg' },
      ],
    };
    p.pinnedFindingIds = ['rom:knee:knee-flexion'];
    p.history = { allergies: 'Adhesive tape' };
    p.plan = { goals: [
      { description: 'Run 5 km', term: 'Short-term', status: 'Active' },
      { description: 'Stairs', term: 'Short-term', status: 'Active' },
    ], nextReview: '2026-12-09' };
    // One answer only: screening is incomplete, never "No red flags"
    p.screening = { redFlags: { [RED_FLAGS[0].id]: 'No' } };

    const view = render(
      <AssessmentRightRail open onClose={vi.fn()} payload={p} onSelectRegion={vi.fn()} readOnly={false} onJump={vi.fn()} />,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Visit Snapshot' })[0]);
    const text = document.body.textContent ?? '';
    expect(screen.getAllByTestId('snapshot-pin')[0].textContent).toBe('Knee flexion — R 110°* · L 135°');
    expect(text).not.toContain('rom:knee');
    expect(text).toContain('Allergy: Adhesive tape');
    expect(text).toContain('Next review: 9 Dec 2026');
    expect(text).toContain('+1 more goal');
    expect(screen.getAllByTestId('snapshot-red-flag-status')[0].textContent).toMatch(/Screening incomplete/);
    expect(text).not.toContain('No red flags');
    view.unmount();

    // A positive red flag is the first card, in rust
    const flag = RED_FLAGS.find((f) => !f.regions && !f.problem)!;
    p.screening = { redFlags: { [flag.id]: 'Yes' }, disposition: { action: 'Urgent referral' } };
    render(<AssessmentRightRail open onClose={vi.fn()} payload={p} onSelectRegion={vi.fn()} readOnly={false} onJump={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Visit Snapshot' })[0]);
    const first = screen.getAllByTestId('snapshot-red-flag')[0];
    expect(first.textContent).toContain(`${flag.short} — Urgent referral`);
    expect(first.parentElement?.firstElementChild).toBe(first);
  });

  it('renders Working impression, Precautions, and Reasoning Blocks in order with no inner cards or paper panels (P3 slice 14)', () => {
    const prev = emptyPayloadV14();
    prev.impression = { workingDiagnosis: 'Patellofemoral pain', irritability: 'Low' };

    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    initial.objective.specialTests = [{ test: 'Lachman', side: 'R', result: 'Positive' }];
    initial.objective.observation = [{ finding: 'Genu valgum' }];
    initial.history.allergies = 'adhesive tape';
    initial.impression = {
      precautions: 'Avoid deep loaded flexion',
      reasoning: 'Joint-line tenderness favours OA',
    };

    const { container } = render(<Harness initial={initial} previous={prev} />);

    const blockTitles = Array.from(container.querySelectorAll('h3')).map((h) =>
      h.textContent?.trim(),
    );
    expect(blockTitles).toEqual(['Working impression', 'Precautions', 'Reasoning']);
    expect(container.querySelectorAll('[class*="rounded-xl border"]').length).toBe(0);
    const hasPaperPanel = Array.from(container.querySelectorAll('[class*="bg-[var(--paper)]"]')).some(
      (el) =>
        el.tagName !== 'BUTTON' &&
        el.className.split(/\s+/).some((cls) => cls.startsWith('bg-[var(--paper)]')),
    );
    expect(hasPaperPanel).toBe(false);
  });

  it('pairs Irritability and Prognosis in a 2-column row from tablet up (Slice 3 D3)', () => {
    render(<Harness />);

    const qualRow = screen.getByTestId('impression-qualifiers-row');
    expect(qualRow.className).toContain('grid-cols-1');
    expect(qualRow.className).toContain('tab:grid-cols-2');
    expect(within(qualRow).getByRole('group', { name: 'Irritability' })).toBeTruthy();
    expect(within(qualRow).getByRole('group', { name: 'Prognosis' })).toBeTruthy();
  });

  it('shows working diagnosis chips when empty (floating positive test matches first), fills and hides on tap, and hides when a template chip is shown (Slice 4b C7)', () => {
    const elbow = emptyPayloadV14();
    elbow.chiefComplaint.anatomicalRegion = 'Elbow';
    elbow.chiefComplaint.side = 'Right';
    elbow.objective.specialTests = [{ test: "Cozen's", side: 'R', result: 'Positive', region: 'Elbow' }];

    const { unmount } = render(<Harness initial={elbow} />);
    const chipWrap = screen.getByTestId('impression-diagnosis-chips');
    const chips = within(chipWrap).getAllByRole('button').map((b) => b.textContent?.trim());
    expect(chips[0]).toBe('Lateral epicondylalgia');
    expect(chips.length).toBeLessThanOrEqual(5);

    // Tapping a chip fills the editable input (plain name, no side) and hides the chips
    fireEvent.click(within(chipWrap).getByRole('button', { name: 'Lateral epicondylalgia' }));
    const input = screen.getByLabelText('Working diagnosis') as HTMLInputElement;
    expect(input.value).toBe('Lateral epicondylalgia');
    expect(screen.queryByTestId('impression-diagnosis-chips')).toBeNull();

    // Clearing the field restores the chips
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByTestId('impression-diagnosis-chips')).toBeTruthy();
    unmount();

    // Hidden when a template diagnosis chip is shown
    const withTpl = emptyPayloadV14();
    withTpl.chiefComplaint.anatomicalRegion = 'Knee';
    withTpl.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    render(<Harness initial={withTpl} />);
    expect(screen.queryByTestId('impression-diagnosis-chips')).toBeNull();
  });
});

describe('ImpressionSection — Fascial Manipulation line', () => {
  it('shows a read-only FM summary only when the note holds graded FM points', () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByTestId('impression-fm')).toBeNull();
    unmount();
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2+', treated: true }, { segment: 'TA', side: 'Right', plane: 'La', grade: '3' }],
        sequence: [{ segment: 'TA', side: 'Right', plane: 'La' }, { segment: 'GE', side: 'Right', plane: 'La' }],
      },
    };
    render(<Harness initial={p} />);
    expect(screen.getByTestId('impression-fm').textContent).toBe('Fascial ManipulationLa sequence · R — 2 points, 1 treated');
  });
});

describe('ImpressionSection — "last:" lines (A2)', () => {
  const prev = emptyPayloadV14();
  prev.impression = { workingDiagnosis: 'Lateral elbow tendinopathy', precautions: 'No HVLA, osteoporosis' };

  it('shows last diagnosis and precautions with the date under empty fields, without copying them', () => {
    render(<Harness previous={prev} previousDate="2026-10-12" />);
    expect(screen.getByTestId('impression-last-diagnosis').textContent).toContain('Lateral elbow tendinopathy');
    expect(screen.getByTestId('impression-last-diagnosis').textContent).toContain('last (');
    expect(screen.getByTestId('impression-last-precautions').textContent).toContain('No HVLA, osteoporosis');
    const json = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;
    expect(json.impression).toBeUndefined();
  });

  it('Keep copies the text in and the line hides', () => {
    render(<Harness previous={prev} previousDate="2026-10-12" />);
    fireEvent.click(within(screen.getByTestId('impression-last-diagnosis')).getByRole('button', { name: 'Keep' }));
    fireEvent.click(within(screen.getByTestId('impression-last-precautions')).getByRole('button', { name: 'Keep' }));
    const json = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;
    expect(json.impression).toEqual({ workingDiagnosis: 'Lateral elbow tendinopathy', precautions: 'No HVLA, osteoporosis' });
    expect(screen.queryByTestId('impression-last-diagnosis')).toBeNull();
    expect(screen.queryByTestId('impression-last-precautions')).toBeNull();
  });

  it('hides when the field has text, there is no previous value, or the note is read-only', () => {
    const typed = emptyPayloadV14();
    typed.impression = { workingDiagnosis: 'Something', precautions: 'Careful' };
    const { unmount } = render(<Harness initial={typed} previous={prev} />);
    expect(screen.queryByTestId('impression-last-diagnosis')).toBeNull();
    expect(screen.queryByTestId('impression-last-precautions')).toBeNull();
    unmount();
    const { unmount: u2 } = render(<Harness previous={emptyPayloadV14()} />);
    expect(screen.queryByTestId('impression-last-diagnosis')).toBeNull();
    u2();
    render(<Harness previous={prev} readOnly />);
    expect(screen.queryByTestId('impression-last-diagnosis')).toBeNull();
  });
});
