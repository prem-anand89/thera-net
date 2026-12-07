// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentPrintModel } from '@/domain/assessment/printModel';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import {
  usualTreatments,
  type TreatmentCategory,
} from '@/domain/assessment/treatmentCatalog';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { InterventionSection } from './InterventionSection';

afterEach(cleanup);

function Harness({
  initial,
  previous,
  usual,
  readOnly = false,
}: {
  initial?: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  usual?: Record<TreatmentCategory, string[]> | null;
  readOnly?: boolean;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <AssessmentUndoProvider>
      <div>
        <InterventionSection
          payload={payload}
          previous={previous}
          usual={usual}
          onChange={(updater) => setPayload(updater)}
          readOnly={readOnly}
        />
        <output data-testid="tx-fold">{interventionSentence(payload, 'fold')}</output>
        <output data-testid="tx-print">{interventionSentence(payload, 'print')}</output>
        <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
      </div>
    </AssessmentUndoProvider>
  );
}

describe('InterventionSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Intervention through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-intervention': { fold: string; print: string } } } };

    // Case L carries allergies, blood thinner, and implant from History & Safety (Knee primary region)
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.history.allergies = 'Adhesive / Tape, Penicillin';
    initial.screening.bloodThinner = { yes: true, details: 'Aspirin 75 mg' };
    initial.screening.implants = { yes: true, details: 'Dental implant' };

    render(<Harness initial={initial} />);

    // Risk line appears automatically, while untouched section still prints ''
    expect(screen.getByTestId('intervention-risk-line').textContent).toContain('Adhesive / Tape');
    expect(screen.getByTestId('tx-fold').textContent).toBe('');
    expect(screen.getByTestId('tx-print').textContent).toBe('');

    // Select Joint mobilisation (short pill "Joint mob") + open "+ dose" -> Grade III, 5 mins; Manual therapy response: Better
    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Joint mobilisation grade' })).getByRole('button', {
        name: 'III',
      }),
    );
    fireEvent.change(screen.getByLabelText('Joint mobilisation duration'), {
      target: { value: '5 mins' },
    });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Manual therapy response' })).getByRole('button', {
        name: 'Better',
      }),
    );

    // Select Strengthening (general) (short pill "Strengthening") and enter Quad sets
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 name'), {
      target: { value: 'Quad sets' },
    });

    // Session-level response (whole visit): Better
    fireEvent.click(
      within(
        screen.getByRole('group', { name: 'Visit response' }),
      ).getByRole('button', {
        name: 'Better',
      }),
    );

    // Limits & precautions (always visible on editable notes): WBAT + ROM limit 0–110° pain-free
    fireEvent.click(screen.getByRole('button', { name: 'WBAT' }));
    fireEvent.change(screen.getByLabelText('ROM limit'), {
      target: { value: '0–110° pain-free' },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-intervention|fold'] ??
      expectedL.export.sections['sec-intervention'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-intervention|print'] ??
      expectedL.export.sections['sec-intervention'].print;

    expect(screen.getByTestId('tx-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('tx-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Intervention through the UI and matches fold and print', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-intervention': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));

    expect(screen.getByTestId('tx-fold').textContent).toBe(
      expectedA.export.sections['sec-intervention'].fold,
    );
    expect(screen.getByTestId('tx-print').textContent).toBe(
      expectedA.export.sections['sec-intervention'].print,
    );
  });

  it('opens Load management automatically for post-op templates without auto-filling data, and prints empty when untouched', () => {
    const postOp = emptyPayloadV14();
    postOp.template = { id: 'postop-tkr', version: 'mvp-1', source: 'auto' };
    postOp.chiefComplaint.anatomicalRegion = 'Knee';

    render(<Harness initial={postOp} />);

    expect(screen.getByTestId('load-management-panel')).toBeTruthy();
    expect(screen.getByTestId('tx-fold').textContent).toBe('');
    expect(screen.getByTestId('tx-print').textContent).toBe('');

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment).toEqual({});
  });
});

describe('InterventionSection — Treatment today picker (P3 slices 10 & 11)', { timeout: 60_000 }, () => {
  it('renders default rows, swaps only Exercise for Neuro / Cardio lenses, and shows "Your usual" after 10+ therapist notes', () => {
    // 1. Default rows
    const { unmount } = render(<Harness />);
    const manualRow = screen.getByTestId('treatment-row-Manual therapy');
    const modRow = screen.getByTestId('treatment-row-Modality');
    const exRow = screen.getByTestId('treatment-row-Therapeutic exercise');
    expect(within(manualRow).getByRole('button', { name: 'Joint mob' })).toBeTruthy();
    expect(within(modRow).getByRole('button', { name: 'Heat / ice' })).toBeTruthy();
    expect(within(exRow).getByRole('button', { name: 'Strengthening' })).toBeTruthy();
    expect(screen.queryByText('Your usual')).toBeNull();
    expect(screen.queryByText('Neuro lens')).toBeNull();
    unmount();

    // 2. Neuro lens swaps only Exercise
    const neuroPayload = emptyPayloadV14();
    neuroPayload.lenses = { msk: false, neuro: true, cardio: false };
    const { unmount: unmountNeuro } = render(<Harness initial={neuroPayload} />);
    expect(
      within(screen.getByTestId('treatment-row-Manual therapy')).getByRole('button', {
        name: 'Joint mob',
      }),
    ).toBeTruthy();
    const neuroEx = screen.getByTestId('treatment-row-Therapeutic exercise');
    expect(within(neuroEx).getByText('Neuro lens')).toBeTruthy();
    expect(within(neuroEx).getByRole('button', { name: 'Gait' })).toBeTruthy();
    unmountNeuro();

    // 3. Cardio lens swaps only Exercise
    const cardioPayload = emptyPayloadV14();
    cardioPayload.lenses = { msk: false, neuro: false, cardio: true };
    const { unmount: unmountCardio } = render(<Harness initial={cardioPayload} />);
    const cardioEx = screen.getByTestId('treatment-row-Therapeutic exercise');
    expect(within(cardioEx).getByText('Cardio lens')).toBeTruthy();
    expect(within(cardioEx).getByRole('button', { name: 'Breathing' })).toBeTruthy();
    unmountCardio();

    // 4. 10+ therapist notes -> "Your usual" rows show
    const fakeNotes = Array.from({ length: 10 }, () => {
      const p = emptyPayloadV14();
      p.treatment.interventionDosage = [
        { category: 'Manual therapy', type: 'Manipulation' },
        { category: 'Manual therapy', type: 'PNF' },
        { category: 'Manual therapy', type: 'Muscle Energy Technique (METs)' },
        { category: 'Manual therapy', type: 'Neurodynamic mobilization' },
        { category: 'Modality', type: 'SWD (shortwave diathermy)' },
        { category: 'Modality', type: 'Laser' },
        { category: 'Modality', type: 'Shockwave' },
        { category: 'Modality', type: 'NMES' },
        { category: 'Modality', type: 'TECAR (diathermy)' },
        { category: 'Modality', type: 'PEMF (pulsed electromagnetic field)' },
        { category: 'Therapeutic exercise', type: 'Eccentric loading' },
        { category: 'Therapeutic exercise', type: 'Isometric loading' },
        { category: 'Therapeutic exercise', type: 'Closed-chain' },
        { category: 'Therapeutic exercise', type: 'Open-chain' },
      ];
      return p;
    });
    const usual = usualTreatments(fakeNotes);
    expect(usual).not.toBeNull();

    render(<Harness usual={usual} />);
    expect(screen.getAllByText('Your usual')).toHaveLength(3);
    expect(
      within(screen.getByTestId('treatment-row-Manual therapy')).getByRole('button', {
        name: 'METs',
      }),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('treatment-row-Modality')).getByRole('button', {
        name: 'SWD',
      }),
    ).toBeTruthy();
  });

  it('"+ more" omits pills already in its row, shows Exercise group headings with Neuro / Cardio last, and toggles independently', () => {
    render(<Harness />);

    const manualRow = screen.getByTestId('treatment-row-Manual therapy');
    fireEvent.click(within(manualRow).getByRole('button', { name: /^\+ \d+ more$/ }));
    const manualMore = screen.getByTestId('treatment-more-Manual therapy');

    // Pills already in Manual row must not appear in "+ more"
    expect(within(manualMore).queryByRole('button', { name: 'Joint mob' })).toBeNull();
    expect(within(manualMore).queryByRole('button', { name: 'MFR' })).toBeNull();
    expect(within(manualMore).getByRole('button', { name: 'METs' })).toBeTruthy();
    expect(within(manualRow).getByRole('button', { name: 'Less' })).toBeTruthy();

    // Open Exercise drawer independently (Manual stays open)
    const exRow = screen.getByTestId('treatment-row-Therapeutic exercise');
    fireEvent.click(within(exRow).getByRole('button', { name: /^\+ \d+ more$/ }));
    expect(screen.getByTestId('treatment-more-Manual therapy')).toBeTruthy();

    const exMore = screen.getByTestId('treatment-more-Therapeutic exercise');
    expect(within(exMore).queryByRole('button', { name: 'Strengthening' })).toBeNull();

    const headings = Array.from(exMore.querySelectorAll('div.text-hint')).map(
      (el) => el.textContent,
    );
    expect(headings).toEqual([
      'Strength',
      'Motor control',
      'Power / sport',
      'Neuro',
      'Cardio',
    ]);
  });

  it('searches by alias ("IFT" -> IFC), adds custom treatments ("cupping" -> Manual) with "typed" tag, and ignores duplicates', () => {
    render(<Harness />);

    const search = screen.getByLabelText('Search or add a treatment') as HTMLInputElement;

    // "IFT" -> IFC result; tap adds it and clears bar
    fireEvent.change(search, { target: { value: 'IFT' } });
    const results = screen.getByTestId('treatment-search-results');
    const ifcBtn = within(results).getByRole('button', { name: /IFC/ });
    expect(ifcBtn.textContent).toContain('Modality');
    fireEvent.click(ifcBtn);
    expect(search.value).toBe('');

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toEqual([{ category: 'Modality', type: 'IFC' }]);

    // Searching "IFT" again shows "Added" and tapping never removes it
    fireEvent.change(search, { target: { value: 'IFT' } });
    const addedBtn = within(screen.getByTestId('treatment-search-results')).getByRole('button', {
      name: /IFC/,
    });
    expect(addedBtn.textContent).toContain('Added');
    fireEvent.click(addedBtn);
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toEqual([{ category: 'Modality', type: 'IFC' }]);

    // Custom treatment: "cupping" -> Add as Manual
    fireEvent.change(search, { target: { value: 'cupping' } });
    const offer = screen.getByTestId('treatment-custom-offer');
    expect(offer.textContent).toContain('Cupping');
    fireEvent.click(within(offer).getByRole('button', { name: 'Manual' }));
    expect(search.value).toBe('');

    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toEqual([
      { category: 'Modality', type: 'IFC' },
      { category: 'Manual therapy', type: 'Cupping' },
    ]);
    // Selected list shows "typed" tag for custom treatment
    expect(within(screen.getByTestId('dose-slot-Cupping')).getByText('typed')).toBeTruthy();

    // Case-insensitive duplicate custom treatment is ignored
    fireEvent.change(search, { target: { value: 'CUPPING' } });
    fireEvent.click(
      within(screen.getByTestId('treatment-custom-offer')).getByRole('button', { name: 'Manual' }),
    );
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toHaveLength(2);

    // Escape clears search bar
    fireEvent.change(search, { target: { value: 'mob' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search.value).toBe('');
  });

  it('Same as last time appends previous doses without response, supports Undo, and hides when absent or read-only', () => {
    const prev = emptyPayloadV14();
    prev.treatment.interventionDosage = [
      {
        category: 'Manual therapy',
        type: 'Joint mobilisation',
        grade: 'III',
        duration: '5 mins',
        response: 'Better',
      },
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        sets: 3,
        reps: 10,
        response: 'Same',
      },
    ];

    const { unmount } = render(<Harness previous={prev} />);
    const bar = screen.getByTestId('same-as-last-time');
    expect(bar.textContent).toContain('Last assessment: Joint mob, Strengthening');

    fireEvent.click(within(bar).getByRole('button', { name: 'Same as last time (2)' }));

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toEqual([
      {
        category: 'Manual therapy',
        type: 'Joint mobilisation',
        grade: 'III',
        duration: '5 mins',
      },
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        sets: 3,
        reps: 10,
      },
    ]);
    expect(within(bar).getByRole('button', { name: 'All added' })).toHaveProperty('disabled', true);

    // Undo toast removes them
    const toast = screen.getByTestId('undo-toast');
    expect(toast.textContent).toContain('Added 2 from last time');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage).toBeUndefined();
    unmount();

    // Hidden with no previous treatment
    const { unmount: unmountNoPrev } = render(<Harness previous={emptyPayloadV14()} />);
    expect(screen.queryByTestId('same-as-last-time')).toBeNull();
    unmountNoPrev();

    // Hidden on read-only (along with search bar and picker rows)
    const roInitial = emptyPayloadV14();
    roInitial.treatment.interventionDosage = [
      { category: 'Therapeutic exercise', type: 'Proprioception/balance training' },
    ];
    render(<Harness initial={roInitial} previous={prev} readOnly />);
    expect(screen.queryByTestId('same-as-last-time')).toBeNull();
    expect(screen.queryByLabelText('Search or add a treatment')).toBeNull();
    expect(screen.queryByTestId('treatment-picker-rows')).toBeNull();
    expect(screen.getByTestId('dose-slot-Proprioception/balance training')).toBeTruthy();
  });

  it('shows short label on pill and full name in the selected list', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Balance / proprio' }));
    const slot = screen.getByTestId('dose-slot-Proprioception/balance training');
    expect(within(slot).getByText('Proprioception/balance training')).toBeTruthy();
  });

  it('shows "Or write today\'s treatment" open when empty, writes treatment.notes, folds behind "+ Notes" after adding a pill, prints in Treatment, and removes empty notes', () => {
    render(<Harness />);

    // Open by default under rows with nothing added
    const writeBox = screen.getByLabelText("Or write today's treatment");
    expect(writeBox.tagName).toBe('TEXTAREA');
    fireEvent.change(writeBox, {
      target: { value: 'Tolerated standing well; pain eased after taping' },
    });

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.notes).toBe('Tolerated standing well; pain eased after taping');

    // Prints in Treatment section
    const model = assessmentPrintModel(p, { noteId: 'note-1' });
    const txSec = model.sections.find((s) => s.id === 'treatment');
    expect(
      txSec?.rows.some((r) => r.label === 'Notes' && r.lines[0]?.[0]?.text === p.treatment.notes),
    ).toBe(true);

    // Adding a pill folds it behind "+ Notes · 1"
    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    expect(screen.queryByLabelText("Or write today's treatment")).toBeNull();
    expect(screen.queryByLabelText('Treatment notes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Notes · 1' }));

    const foldedNotes = screen.getByLabelText('Treatment notes') as HTMLTextAreaElement;
    expect(foldedNotes.value).toBe('Tolerated standing well; pain eased after taping');

    // Clearing removes treatment.notes completely
    fireEvent.change(foldedNotes, { target: { value: '   ' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect('notes' in p.treatment).toBe(false);
  });
});

describe('InterventionSection — Treatment dose (P3 slice 12)', { timeout: 60_000 }, () => {
  it('writes and clears categoryResponse, shows agreeing older per-treatment responses, and removes per-treatment response buttons', () => {
    const { unmount } = render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));

    // Per-treatment response control is gone
    expect(screen.queryByRole('group', { name: 'Joint mobilisation response' })).toBeNull();

    // Category response writes and tapping again clears it
    const catGroup = screen.getByRole('group', { name: 'Manual therapy response' });
    fireEvent.click(within(catGroup).getByRole('button', { name: 'Better' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.categoryResponse).toEqual({ 'Manual therapy': 'Better' });

    fireEvent.click(within(catGroup).getByRole('button', { name: 'Better' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.categoryResponse).toBeUndefined();
    unmount();

    // Older note with agreeing per-treatment responses displays that answer without deleting old dose.response
    const older = emptyPayloadV14();
    older.treatment.interventionDosage = [
      { category: 'Manual therapy', type: 'MFR', response: 'Same' },
      { category: 'Manual therapy', type: 'Joint mobilisation', response: 'Same' },
    ];
    render(<Harness initial={older} />);
    const olderGroup = screen.getByRole('group', { name: 'Manual therapy response' });
    expect(
      within(olderGroup).getByRole('button', { name: 'Same' }).getAttribute('aria-pressed'),
    ).toBe('true');

    // Changing categoryResponse leaves older dose.response untouched
    fireEvent.click(within(olderGroup).getByRole('button', { name: 'Better' }));
    const updated = JSON.parse(
      screen.getByTestId('payload-json').textContent!,
    ) as AssessmentPayloadV14;
    expect(updated.treatment.categoryResponse).toEqual({ 'Manual therapy': 'Better' });
    expect(updated.treatment.interventionDosage?.[0]?.response).toBe('Same');
    expect(updated.treatment.interventionDosage?.[1]?.response).toBe('Same');
  });

  it('shows no region chip on treatments or exercises, and keeps a stored region untouched', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    initial.treatment.interventionDosage = [
      { category: 'Manual therapy', type: 'MFR', region: 'C5–C6 facet' },
    ];

    render(<Harness initial={initial} />);
    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    expect(screen.queryByTestId('dose-region-MFR')).toBeNull();
    expect(screen.queryByTestId('dose-region-Joint mobilisation')).toBeNull();
    expect(screen.queryByText('R knee')).toBeNull();
    expect(screen.queryByText('C5–C6 facet')).toBeNull();
  });

  it('supports multiple exercise lines with Hold, converts older single exercise on first edit without duplicating, and suggests previous note HEP exercises', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercise: 'Quad sets',
        sets: 3,
        reps: 12,
        load: 'bodyweight',
      },
    ];
    const prev = emptyPayloadV14();
    prev.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'ROM exercises',
        exercises: [{ name: 'Heel slides', sets: 2, reps: 15, home: {} }],
      },
    ];

    render(<Harness initial={initial} previous={prev} />);

    // Older single exercise displays as Exercise 1 and converts in one patch on first edit
    const holdInput = screen.getByLabelText('Strengthening (general) exercise 1 hold');
    fireEvent.change(holdInput, { target: { value: '10' } });

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    let exDose = p.treatment.interventionDosage?.[0];
    expect(exDose?.exercise).toBeUndefined();
    expect(exDose?.sets).toBeUndefined();
    expect(exDose?.reps).toBeUndefined();
    expect(exDose?.load).toBeUndefined();
    expect(exDose?.exercises).toEqual([
      { name: 'Quad sets', sets: 3, reps: 12, hold: 10, load: 'bodyweight' },
    ]);

    // Add a second line via "+ Exercise" and pick a suggestion from this note's home exercises
    fireEvent.click(screen.getByRole('button', { name: '+ Exercise' }));
    const name2 = screen.getByLabelText('Strengthening (general) exercise 2 name');
    fireEvent.focus(name2);
    fireEvent.change(name2, { target: { value: 'Heel' } });
    const suggestions = screen.getByTestId('exercise-name-suggestions');
    fireEvent.click(within(suggestions).getByRole('button', { name: 'Heel slides' }));

    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    exDose = p.treatment.interventionDosage?.[0];
    expect(exDose?.exercises).toHaveLength(2);
    expect(exDose?.exercises?.[1]).toEqual({ name: 'Heel slides' });

    // Remove the first line
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove exercise 1 from Strengthening (general)' }),
    );
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0]?.exercises).toEqual([{ name: 'Heel slides' }]);
  });

  it('"Add to HEP" marks the exercise line, keeps one copy, and takes home details', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));

    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 name'), {
      target: { value: 'Clamshells' },
    });
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 sets'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 reps'), {
      target: { value: '12' },
    });

    const line = screen.getByTestId('exercise-line-Strengthening (general)-0');
    expect(screen.queryByTestId('home-advice')).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Add to HEP' }));

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0]).toEqual({ name: 'Clamshells', sets: 3, reps: 12, home: {} });
    // No second copy is written to hep.exercises; the note reads it from the marked line.
    expect(p.hep.exercises).toBeUndefined();
    expect(within(line).getByRole('button', { name: '✓ For HEP' })).toBeTruthy();

    fireEvent.click(within(line).getByRole('button', { name: 'Daily' }));
    fireEvent.change(within(line).getByLabelText('Strengthening (general) exercise 1 home cue'), { target: { value: 'slow' } });
    fireEvent.change(screen.getByLabelText('What may get in the way at home'), { target: { value: 'no time' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0].home).toEqual({ frequency: 'Daily', cue: 'slow' });
    expect(p.hep.adherenceBarrier).toBe('no time');

    // One line: a later dose edit is the dose the home program sees.
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 sets'), { target: { value: '4' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0].sets).toBe(4);

    // Unmarking removes the home details and the barrier box.
    fireEvent.click(within(line).getByRole('button', { name: '✓ For HEP' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0].home).toBeUndefined();
    expect(screen.queryByTestId('home-advice')).toBeNull();
  });

  it('duration preset fills and clears', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'MFR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for MFR' }));

    const slot = screen.getByTestId('dose-slot-MFR');
    fireEvent.click(within(slot).getByRole('button', { name: '10 min' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0]?.duration).toBe('10 min');

    // Tapping the current value clears it
    fireEvent.click(within(slot).getByRole('button', { name: '10 min' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0]?.duration).toBeUndefined();
  });

  it('IFC modality settings swap within group ("80–150 Hz" -> "1–10 Hz") and keep typed text', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'IFC' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for IFC' }));

    const slot = screen.getByTestId('dose-slot-IFC');
    const paramInput = screen.getByLabelText('IFC parameters') as HTMLInputElement;

    fireEvent.click(within(slot).getByRole('button', { name: '80–150 Hz' }));
    expect(paramInput.value).toBe('80–150 Hz');

    // Add typed text alongside the preset
    fireEvent.change(paramInput, { target: { value: '80–150 Hz, 20 mA' } });

    // Tapping another option in the same group swaps within the group and preserves typed text
    fireEvent.click(within(slot).getByRole('button', { name: '1–10 Hz' }));
    expect(paramInput.value).toBe('20 mA, 1–10 Hz');
    expect(
      within(slot).getByRole('button', { name: '1–10 Hz' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      within(slot).getByRole('button', { name: '80–150 Hz' }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('shows Contraindications checked on Dry needling with safety alerts beside it, and not on MFR', () => {
    const initial = emptyPayloadV14();
    initial.screening.bloodThinner = { yes: true };
    initial.screening.implants = { yes: true };

    render(<Harness initial={initial} />);

    // Add MFR and open dose -> no Contraindications checked
    fireEvent.click(screen.getByRole('button', { name: 'MFR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for MFR' }));
    expect(screen.queryByTestId('dose-contra-MFR')).toBeNull();

    // Add Dry needling and open dose -> Contraindications checked with patient alerts beside it
    fireEvent.click(screen.getByRole('button', { name: 'Dry needling' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Dry needling' }));
    const contra = screen.getByTestId('dose-contra-Dry needling');
    expect(within(contra).getByLabelText('Contraindications checked')).toBeTruthy();
    expect(screen.getByTestId('dose-contra-alerts-Dry needling').textContent).toBe(
      'On blood thinner · Implant',
    );
  });

  it('uses mobile-safe inline region/suggestion panels, duration min-width and span, 3-across exercise numbers, full-width RPE/Assistance, and min-h-8 touch targets', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    const prev = emptyPayloadV14();
    prev.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'ROM exercises',
        exercises: [{ name: 'Heel slides', home: {} }],
      },
    ];

    render(<Harness initial={initial} previous={prev} />);

    // Manual without Grade (MFR): Duration spans 2 columns on tab and input has min-w-[6.5rem]
    fireEvent.click(screen.getByRole('button', { name: 'MFR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for MFR' }));
    const mfrDur = screen.getByLabelText('MFR duration');
    expect(mfrDur.className).toContain('!w-28');
    expect(mfrDur.className).toContain('min-w-[6.5rem]');
    expect(mfrDur.className).not.toContain('flex-1');
    expect(mfrDur.className).not.toContain('text-xs');
    expect(mfrDur.parentElement?.parentElement?.className).toContain('tab:col-span-2');

    // Manual with Grade (Joint mob): Duration does NOT span 2 columns
    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    const jmDur = screen.getByLabelText('Joint mobilisation duration');
    expect(jmDur.parentElement?.parentElement?.className ?? '').not.toContain('tab:col-span-2');

    // Treatment action button group stays right-aligned and touch-sized
    const hideDoseBtn = screen.getByRole('button', { name: 'Hide dose for Joint mobilisation' });
    const removeDoseBtn = screen.getByRole('button', { name: 'Remove Joint mobilisation' });
    expect(hideDoseBtn.className).toContain('min-h-8');
    expect(removeDoseBtn.className).toContain('min-h-8');
    expect(hideDoseBtn.parentElement?.className).toContain('ml-auto');
    expect(hideDoseBtn.parentElement?.className).toContain('shrink-0');

    // Exercise dose: 3-across Sets/Reps/Hold on phone, centered compact number boxes, inline suggestions, full-width RPE/Assistance, min-h-8 buttons
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));

    const exName = screen.getByLabelText('Strengthening (general) exercise 1 name');
    const exSets = screen.getByLabelText('Strengthening (general) exercise 1 sets');
    const exReps = screen.getByLabelText('Strengthening (general) exercise 1 reps');
    const exHold = screen.getByLabelText('Strengthening (general) exercise 1 hold');
    const exLoad = screen.getByLabelText('Strengthening (general) exercise 1 load');

    const doseWrap = exSets.parentElement?.parentElement;
    expect(doseWrap?.className).toContain('flex-wrap');
    expect(exSets.className).toContain('!w-[4.5rem]');
    expect(exSets.className).not.toContain('w-full');
    expect(exLoad.className).toContain('tab:!w-32');

    for (const numInput of [exSets, exReps, exHold]) {
      expect(numInput.className).toContain('!px-2');
      expect(numInput.className).toContain('text-center');
    }

    // Exercise name suggestions render inline full-width (no absolute / z-20)
    fireEvent.focus(exName);
    fireEvent.change(exName, { target: { value: 'Heel' } });
    const suggestions = screen.getByTestId('exercise-name-suggestions');
    expect(suggestions.className).toContain('w-full');
    expect(suggestions.className).not.toContain('absolute');
    expect(suggestions.className).not.toContain('z-20');

    // Add to HEP and exercise remove button meet min-h-8
    const exLine = screen.getByTestId('exercise-line-Strengthening (general)-0');
    const addHomeBtn = within(exLine).getByRole('button', { name: 'Add to HEP' });
    const removeExBtn = within(exLine).getByRole('button', {
      name: 'Remove exercise 1 from Strengthening (general)',
    });
    expect(addHomeBtn.className).toContain('min-h-8');
    expect(removeExBtn.className).toContain('min-h-8');
    expect(removeExBtn.className).toContain('shrink-0');

    // RPE spans two columns; Assistance starts folded behind "+ Assistance" (Slice 4b C8) and spans two columns when opened
    const rpeGroup = screen.getByRole('group', { name: 'Strengthening (general) RPE' });
    expect(rpeGroup.parentElement?.className).toContain('tab:col-span-2');
    expect(rpeGroup.className).toContain('flex-wrap');
    expect(screen.queryByRole('group', { name: 'Strengthening (general) assistance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Assistance' }));
    const assistGroup = screen.getByRole('group', { name: 'Strengthening (general) assistance' });
    expect(assistGroup.parentElement?.className).toContain('tab:col-span-2');
    expect(assistGroup.className).toContain('flex-wrap');
    const rpe6 = within(rpeGroup).getByRole('button', { name: 'RPE 5–6 (Mod)' });
    const minAssist = within(assistGroup).getByRole('button', { name: 'Min assist' });
    expect(rpe6.className).toContain('rounded-full');
    expect(minAssist.className).toContain('rounded-full');
    fireEvent.click(rpe6);
    expect(rpe6.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(rpe6);
    expect(rpe6.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(minAssist);
    expect(minAssist.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(minAssist);
    expect(minAssist.getAttribute('aria-pressed')).toBe('false');
  });

  it('uses the Labels layout with 4 blocks in order, no inner boxes or paper panels, and no hand-made + underline buttons', () => {
    const prev = emptyPayloadV14();
    prev.treatment.interventionDosage = [{ category: 'Manual therapy', type: 'Joint mobilisation' }];
    const initial = emptyPayloadV14();
    initial.history.allergies = 'Adhesive / Tape';
    initial.screening.bloodThinner = { yes: true, details: 'Aspirin 75 mg' };

    const { container } = render(<Harness initial={initial} previous={prev} />);

    // Add treatments across categories so Added today, dose panels, exercise rows,
    // search drawer, +more drawer, load management, and notes are all mounted
    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    const manualRow = screen.getByTestId('treatment-row-Manual therapy');
    fireEvent.click(within(manualRow).getByRole('button', { name: /^\+ \d+ more$/ }));
    fireEvent.change(screen.getByLabelText('Search or add a treatment'), {
      target: { value: 'cupping' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^\+ Notes$/ }));

    const headings = Array.from(container.querySelectorAll('h3')).map((h) => h.textContent?.trim());
    expect(headings).toEqual(['Treatment today', 'Response & load', 'Notes']);

    // Only exercise cards, opened dose panels (and the dashed "+ Exercise" button) use rounded-xl border
    const nonExerciseCards = Array.from(container.querySelectorAll('[class*="rounded-xl border"]')).filter(
      (el) => {
        const tid = el.getAttribute('data-testid') ?? '';
        return (
          el.tagName !== 'BUTTON' &&
          !tid.startsWith('exercise-line-') &&
          !tid.startsWith('dose-panel-')
        );
      },
    );
    expect(nonExerciseCards).toHaveLength(0);

    // Only exercise cards and opened dose panels use a bg-[var(--paper)] panel background
    const paperPanels = Array.from(container.querySelectorAll('[class*="bg-[var(--paper)]"]')).filter(
      (el) => {
        const tid = el.getAttribute('data-testid') ?? '';
        return (
          el.tagName !== 'BUTTON' &&
          !tid.startsWith('exercise-line-') &&
          !tid.startsWith('dose-panel-') &&
          el.className.split(/\s+/).some((cls) => cls.startsWith('bg-[var(--paper)]'))
        );
      },
    );
    expect(paperPanels).toHaveLength(0);

    // No hand-made teal-text + underline buttons
    const handmadePlusBtns = Array.from(container.querySelectorAll('button')).filter(
      (btn) => btn.className.includes('hover:underline') && btn.textContent?.trim().startsWith('+'),
    );
    expect(handmadePlusBtns).toHaveLength(0);
  });

  it('folds a filled dose row to a muted one-line summary with "− dose" and reopens cleanly with "+ dose"', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Joint mobilisation grade' })).getByRole('button', {
        name: 'III',
      }),
    );
    fireEvent.change(screen.getByLabelText('Joint mobilisation duration'), {
      target: { value: '5 min' },
    });

    // Clicking "− dose" collapses even when details exist and displays a one-line summary
    fireEvent.click(screen.getByRole('button', { name: 'Hide dose for Joint mobilisation' }));
    expect(screen.queryByRole('group', { name: 'Joint mobilisation grade' })).toBeNull();
    expect(screen.getByTestId('dose-summary-Joint mobilisation').textContent).toBe(
      'Grade III · 5 min',
    );
    expect(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' })).toBeTruthy();

    // Reopening restores the dose controls with stored values intact
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    expect(screen.getByRole('group', { name: 'Joint mobilisation grade' })).toBeTruthy();
    expect(screen.queryByTestId('dose-summary-Joint mobilisation')).toBeNull();
    expect((screen.getByLabelText('Joint mobilisation duration') as HTMLInputElement).value).toBe(
      '5 min',
    );
  });

  it('visually separates Added today categories with space-y-4 and soft-teal dividers while keeping the tinted + dose reveal chip (Slice 3 D2)', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));

    const list = screen.getByTestId('selected-treatments-list');
    expect(list.className).toContain('space-y-4');

    const manualBand = screen.getByTestId('treatment-row-Manual therapy');
    const exBand = screen.getByTestId('treatment-row-Therapeutic exercise');
    expect(manualBand.className).toContain('border-t-2');
    expect(exBand.className).toContain('border-t-2');
    expect(screen.getByTestId('selected-category-Manual therapy').className).not.toContain('border-t-2');
    expect(screen.getByTestId('selected-category-Therapeutic exercise').className).not.toContain('border-t-2');

    // Tinted reveal chip remains "+ dose" (owner decision 2026-11-27)
    const addDoseBtn = screen.getByRole('button', { name: 'Add dose for Joint mobilisation' });
    expect(addDoseBtn.textContent).toBe('+ dose');
  });

  it('tailors manual therapy dose fields (preserving stored values), adds exercise presets & folded assistance (C8), and tailors load management by region (C9)', () => {
    // 1. Manipulation without duration hides Duration; Manipulation WITH stored duration still shows it
    const manip = emptyPayloadV14();
    manip.treatment.interventionDosage = [
      { category: 'Manual therapy', type: 'Manipulation' },
      { category: 'Manual therapy', type: 'Taping/KT' },
      { category: 'Manual therapy', type: 'Dry needling' },
    ];
    const { unmount } = render(<Harness initial={manip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Manipulation' }));
    expect(screen.queryByLabelText('Manipulation duration')).toBeNull();
    expect(screen.getByLabelText('Manipulation location')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Taping/KT' }));
    expect(screen.queryByLabelText('Taping/KT duration')).toBeNull();
    expect(screen.getByLabelText('Taping/KT parameters').getAttribute('placeholder')).toBe(
      'Technique e.g. KT, rigid, unloading',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Dry needling' }));
    expect(screen.queryByLabelText('Dry needling duration')).toBeNull();
    expect(screen.getByLabelText('Dry needling parameters').getAttribute('placeholder')).toBe(
      'Retention e.g. brief / 5 min / 10 min',
    );
    unmount();

    const manipWithDur = emptyPayloadV14();
    manipWithDur.treatment.interventionDosage = [
      { category: 'Manual therapy', type: 'Manipulation', duration: '5 min' },
    ];
    const { unmount: unmountDur } = render(<Harness initial={manipWithDur} />);
    expect((screen.getByLabelText('Manipulation duration') as HTMLInputElement).value).toBe('5 min');
    unmountDur();

    // 2. Exercise presets fill sets/reps/hold on first line; Assistance auto-opens when already set
    const ex = emptyPayloadV14();
    ex.treatment.interventionDosage = [
      { category: 'Therapeutic exercise', type: 'Strengthening (general)' },
    ];
    const { unmount: unmountEx } = render(<Harness initial={ex} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    fireEvent.click(screen.getByRole('button', { name: '3×12' }));
    expect((screen.getByLabelText('Strengthening (general) exercise 1 sets') as HTMLInputElement).value).toBe('3');
    expect((screen.getByLabelText('Strengthening (general) exercise 1 reps') as HTMLInputElement).value).toBe('12');
    fireEvent.click(screen.getByRole('button', { name: '3×30s hold' }));
    expect((screen.getByLabelText('Strengthening (general) exercise 1 hold') as HTMLInputElement).value).toBe('30');
    expect((screen.getByLabelText('Strengthening (general) exercise 1 reps') as HTMLInputElement).value).toBe('');
    unmountEx();

    // 3. C9: Elbow hides Weight-bearing by default, shows Restrictions & precautions, drops Lifting / weight cap for new notes
    const elbow = emptyPayloadV14();
    elbow.chiefComplaint.anatomicalRegion = 'Elbow';
    const { unmount: unmountElbow } = render(<Harness initial={elbow} />);
    expect(screen.queryByRole('group', { name: 'Weight-bearing status' })).toBeNull();
    expect(screen.queryByLabelText('Lifting / weight cap')).toBeNull();
    expect(screen.getByLabelText('Restrictions & precautions')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Sling or immobilizer' })).toBeTruthy();
    unmountElbow();

    // Existing notes with liftCap keep it readable
    const legacyLift = emptyPayloadV14();
    legacyLift.chiefComplaint.anatomicalRegion = 'Elbow';
    legacyLift.treatment.loadManagement = { liftCap: '2 kg' };
    const { unmount: unmountLegacyLift } = render(<Harness initial={legacyLift} />);
    expect((screen.getByLabelText('Lifting / weight cap') as HTMLInputElement).value).toBe('2 kg');
    unmountLegacyLift();

    const elbowWithWb = emptyPayloadV14();
    elbowWithWb.chiefComplaint.anatomicalRegion = 'Elbow';
    elbowWithWb.treatment.loadManagement = { weightBearing: 'WBAT' };
    render(<Harness initial={elbowWithWb} />);
    expect(screen.getByRole('group', { name: 'Weight-bearing status' })).toBeTruthy();
  });

  it('scrolls and focuses the Treatment notes box when revealed via + Notes (P1.4)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    try {
      const initial = emptyPayloadV14();
      initial.treatment.interventionDosage = [
        { category: 'Manual therapy', type: 'Joint mobilization' },
      ];
      render(<Harness initial={initial} />);

      fireEvent.click(screen.getByRole('button', { name: /^\+ Notes$/ }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(screen.getByTestId('tx-notes-panel').getAttribute('data-highlighted')).toBe('true');
      expect(document.activeElement).toBe(screen.getByLabelText('Treatment notes'));
    } finally {
      rafSpy.mockRestore();
    }
  });
});

describe('InterventionSection — Fascial Manipulation (derived)', () => {
  it('shows the treated FM points from the FM tab; nothing is written into the treatment list', () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByTestId('tx-fm-derived')).toBeNull();
    unmount();
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'GE', side: 'Right', plane: 'La', grade: '2+', treated: true },
          { segment: 'TA', side: 'Right', plane: 'La', grade: '3', treated: true },
          { segment: 'CX', side: 'Right', plane: 'La', grade: '2' },
        ],
      },
    };
    render(<Harness initial={p} />);
    expect(screen.getByTestId('tx-fm-derived').textContent).toContain('2 points treated today (from the FM tab)');
    expect(JSON.parse(screen.getByTestId('payload-json').textContent!).treatment.interventionDosage ?? []).toEqual([]);
  });

  it('shows last load management rules with Keep on post-op re-assessment (C8)', () => {
    const prev = emptyPayloadV14();
    prev.chiefComplaint.onset = 'Post-Surgical';
    prev.chiefComplaint.anatomicalRegion = 'Knee';
    prev.treatment.loadManagement = {
      weightBearing: 'PWB',
      brace: 'hinged brace',
      romLimit: '0–90°',
    };

    const current = emptyPayloadV14();
    current.chiefComplaint.onset = 'Post-Surgical';
    current.chiefComplaint.anatomicalRegion = 'Knee';

    render(<Harness initial={current} previous={prev} />);
    const lastBar = screen.getByTestId('load-management-last');
    expect(lastBar.textContent).toContain('last: PWB · hinged brace · 0–90°');

    fireEvent.click(within(lastBar).getByRole('button', { name: 'Keep' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.loadManagement).toEqual({
      weightBearing: 'PWB',
      brace: 'hinged brace',
      romLimit: '0–90°',
    });
    expect(screen.queryByTestId('load-management-last')).toBeNull();
  });

  it('renders three exercises as separate cards with badges 1 to 3, marks only the HEP card, shows a static pill when read-only, and keeps every field visible at 390px', () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
    try {
      const initial = emptyPayloadV14();
      initial.treatment.interventionDosage = [
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          exercises: [
            { name: 'Quad sets', sets: 3, reps: 10 },
            { name: 'Glute bridge', sets: 3, reps: 12, hold: 5, load: 'Band', home: { frequency: 'Daily', cue: 'Squeeze' } },
            { name: 'Clamshells', sets: 2, reps: 15 },
          ],
        },
      ];

      const { rerender } = render(<Harness initial={initial} />);

      const c0 = screen.getByTestId('exercise-line-Strengthening (general)-0');
      const c1 = screen.getByTestId('exercise-line-Strengthening (general)-1');
      const c2 = screen.getByTestId('exercise-line-Strengthening (general)-2');

      // Three separate cards with badges 1, 2, 3
      expect(within(c0).getByTestId('exercise-badge-Strengthening (general)-0').textContent).toBe('1');
      expect(within(c1).getByTestId('exercise-badge-Strengthening (general)-1').textContent).toBe('2');
      expect(within(c2).getByTestId('exercise-badge-Strengthening (general)-2').textContent).toBe('3');
      for (const card of [c0, c1, c2]) {
        expect(card.className).toContain('rounded-xl');
        expect(card.className).toContain('bg-[var(--paper)]');
      }

      // Only the marked card gets "✓ For HEP" and the teal left edge
      expect(within(c0).getByRole('button', { name: 'Add to HEP' })).toBeTruthy();
      expect(within(c0).queryByRole('button', { name: '✓ For HEP' })).toBeNull();
      expect(c0.className).not.toContain('border-l-[var(--teal)]');

      expect(within(c1).getByRole('button', { name: '✓ For HEP' })).toBeTruthy();
      expect(c1.className).toContain('border-l-[var(--teal)]');

      expect(within(c2).getByRole('button', { name: 'Add to HEP' })).toBeTruthy();
      expect(c2.className).not.toContain('border-l-[var(--teal)]');

      // Every field is present on the marked card at phone width (390px)
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 name')).toBeTruthy();
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 sets')).toBeTruthy();
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 reps')).toBeTruthy();
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 hold')).toBeTruthy();
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 load')).toBeTruthy();
      expect(within(c1).getByText('Quick fill')).toBeTruthy();
      expect(within(c1).getByText('At home')).toBeTruthy();
      expect(within(c1).getByLabelText('Strengthening (general) exercise 2 home cue')).toBeTruthy();

      // Read-only (locked completed note): static non-clickable pill on marked card, no Add to HEP button
      rerender(<Harness initial={initial} readOnly />);
      const roC1 = screen.getByTestId('exercise-line-Strengthening (general)-1');
      const staticPill = within(roC1).getByTestId('hep-status-pill-Strengthening (general)-1');
      expect(staticPill.tagName).toBe('SPAN');
      expect(staticPill.textContent).toBe('✓ For HEP');
      expect(within(roC1).queryByRole('button', { name: '✓ For HEP' })).toBeNull();
      expect(roC1.className).toContain('border-l-[var(--teal)]');
      expect(
        within(screen.getByTestId('exercise-line-Strengthening (general)-0')).queryByTestId(
          'hep-status-pill-Strengthening (general)-0',
        ),
      ).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: originalWidth });
    }
  });

  it('removes Teach-back, opens Progression via "+ Progression", and gives EOD/PRN full hover titles and selected helper text', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercises: [{ name: 'Glute bridge', sets: 3, reps: 12, home: {} }],
      },
    ];
    render(<Harness initial={initial} />);

    const card = screen.getByTestId('exercise-line-Strengthening (general)-0');
    expect(within(card).queryByText(/Teach-back/i)).toBeNull();
    expect(within(card).queryByRole('button', { name: /\+ Teach-back/i })).toBeNull();

    // "+ Progression" opens only the progression field
    fireEvent.click(within(card).getByRole('button', { name: '+ Progression' }));
    expect(within(card).getByLabelText('Strengthening (general) exercise 1 home progression')).toBeTruthy();
    expect(within(card).queryByText(/Teach-back/i)).toBeNull();

    // EOD and PRN chips carry full names in title and aria-label
    const eodBtn = within(card).getByRole('button', { name: 'Every other day' });
    const prnBtn = within(card).getByRole('button', { name: 'As needed' });
    expect(eodBtn.textContent).toBe('EOD');
    expect(eodBtn.getAttribute('title')).toBe('Every other day');
    expect(prnBtn.textContent).toBe('PRN');
    expect(prnBtn.getAttribute('title')).toBe('As needed');

    // Selecting EOD shows helper text beside the chips
    expect(within(card).queryByTestId('home-frequency-label-Strengthening (general)-0')).toBeNull();
    fireEvent.click(eodBtn);
    expect(within(card).getByTestId('home-frequency-label-Strengthening (general)-0').textContent).toBe(
      'EOD: every other day',
    );
  });

  it('uses legible 14px inputs, non-italic placeholders, and compact fixed-width Sets/Reps/Hold/Load across 390/800/1000px', () => {
    const originalWidth = window.innerWidth;
    try {
      const initial = emptyPayloadV14();
      initial.treatment.interventionDosage = [
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          exercises: [
            {
              name: 'Bulgarian split squats',
              sets: 12,
              reps: 150,
              hold: 120,
              load: '10 kg',
              home: { frequency: 'Daily', cue: 'Knee over toes' },
            },
          ],
        },
      ];

      for (const width of [390, 800, 1280]) {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
        const { unmount } = render(<Harness initial={initial} />);
        const card = screen.getByTestId('exercise-line-Strengthening (general)-0');
        const nameInput = within(card).getByLabelText('Strengthening (general) exercise 1 name') as HTMLInputElement;
        const setsInput = within(card).getByLabelText('Strengthening (general) exercise 1 sets') as HTMLInputElement;
        const repsInput = within(card).getByLabelText('Strengthening (general) exercise 1 reps') as HTMLInputElement;
        const holdInput = within(card).getByLabelText('Strengthening (general) exercise 1 hold') as HTMLInputElement;
        const loadInput = within(card).getByLabelText('Strengthening (general) exercise 1 load') as HTMLInputElement;

        // Name input is 14px (text-sm), not text-xs
        expect(nameInput.className).toContain('text-sm');
        expect(nameInput.className).not.toContain('text-xs');

        // Sets / Reps / Hold are fixed-width (no w-full or 1fr stretch), 14px, non-italic placeholder
        for (const num of [setsInput, repsInput, holdInput]) {
          expect(num.className).toContain('!w-[4.5rem]');
          expect(num.className).toContain('text-sm');
          expect(num.className).not.toContain('w-full');
          expect(num.className).not.toContain('1fr');
          expect(num.className).not.toContain('placeholder:italic');
          expect(num.className).toContain('placeholder:text-[var(--muted)]/75');
        }
        expect(loadInput.className).toContain('text-sm');
        expect(loadInput.className).toContain('tab:!w-32');
        expect(setsInput.value).toBe('12');
        expect(repsInput.value).toBe('150');
        expect(holdInput.value).toBe('120');
        expect(within(card).getByText('Quick fill')).toBeTruthy();
        expect(within(card).getByText('At home')).toBeTruthy();
        unmount();
      }
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: originalWidth });
    }
  });

  it('places each category pills and doses in one band, and offers "+ Add another type" under Exercise with independent More state', () => {
    const initial = emptyPayloadV14();
    initial.history.allergies = 'Adhesive';
    const { rerender } = render(<Harness initial={initial} />);

    const manualBand = screen.getByTestId('treatment-row-Manual therapy');
    const modBand = screen.getByTestId('treatment-row-Modality');
    const exBand = screen.getByTestId('treatment-row-Therapeutic exercise');

    // Empty state: only pills, no selected-category blocks or "+ Add another type"
    expect(within(manualBand).queryByTestId('selected-category-Manual therapy')).toBeNull();
    expect(within(exBand).queryByTestId('exercise-add-another-btn')).toBeNull();

    // Pick Taping/KT in Manual band -> dose and taping-caution render inside Manual band
    fireEvent.click(within(manualBand).getByRole('button', { name: 'Taping / KT' }));
    expect(within(manualBand).getByTestId('selected-category-Manual therapy')).toBeTruthy();
    expect(within(manualBand).getByTestId('taping-caution')).toBeTruthy();

    // Pick IFC in Modality band -> dose renders inside Modality band with "Target / area" label and 14px inputs
    fireEvent.click(within(modBand).getByRole('button', { name: 'IFC' }));
    fireEvent.click(within(modBand).getByRole('button', { name: 'Add dose for IFC' }));
    expect(within(modBand).getByText('Target / area')).toBeTruthy();
    expect(within(modBand).getByLabelText('IFC parameters').className).not.toContain('text-xs');
    expect(within(modBand).getByLabelText('IFC location').className).not.toContain('text-xs');

    // Pick Strengthening in Exercise band -> "+ Add another type" appears at bottom of Exercise band
    fireEvent.click(within(exBand).getByRole('button', { name: 'Strengthening' }));
    const addAnotherBtn = within(exBand).getByTestId('exercise-add-another-btn');
    fireEvent.click(addAnotherBtn);
    const bottomPicker = within(exBand).getByTestId('exercise-add-another-picker');
    // Already-added type shows selected
    expect(within(bottomPicker).getByRole('button', { name: 'Strengthening' }).getAttribute('aria-pressed')).toBe('true');
    // Toggling "+ N more" in bottom picker does NOT open top picker's More
    fireEvent.click(within(bottomPicker).getByRole('button', { name: /^\+ \d+ more$/ }));
    expect(within(bottomPicker).getByTestId('treatment-more-Therapeutic exercise-bottom')).toBeTruthy();
    expect(screen.queryByTestId('treatment-more-Therapeutic exercise')).toBeNull();
    // Adding Stretching creates its slot inside Exercise band and collapses the bottom picker
    fireEvent.click(within(bottomPicker).getByRole('button', { name: 'Stretching' }));
    expect(within(exBand).getByTestId('dose-slot-Stretching')).toBeTruthy();
    expect(within(exBand).queryByTestId('exercise-add-another-picker')).toBeNull();

    // Read-only hides "+ Add another type"
    rerender(<Harness initial={initial} readOnly />);
    expect(screen.queryByTestId('exercise-add-another-btn')).toBeNull();
  });

  it('Joint mobilisation offers Technique chips (including HVT), gates Grade on Maitland/empty/existing, and shows Contraindications for HVT', () => {
    render(<Harness />);
    const manualBand = screen.getByTestId('treatment-row-Manual therapy');

    // MFR does NOT show Technique chips
    fireEvent.click(within(manualBand).getByRole('button', { name: 'MFR' }));
    fireEvent.click(within(manualBand).getByRole('button', { name: 'Add dose for MFR' }));
    expect(screen.queryByRole('group', { name: 'Joint mobilisation technique' })).toBeNull();

    // Joint mobilisation shows Technique chips, Grade (when empty), and Technique / glide (14px)
    fireEvent.click(within(manualBand).getByRole('button', { name: 'Joint mob' }));
    fireEvent.click(within(manualBand).getByRole('button', { name: 'Add dose for Joint mobilisation' }));
    const techGroup = screen.getByRole('group', { name: 'Joint mobilisation technique' });
    expect(within(techGroup).getByRole('button', { name: 'Maitland' })).toBeTruthy();
    expect(within(techGroup).getByRole('button', { name: 'Mulligan (MWM)' })).toBeTruthy();
    expect(within(techGroup).getByRole('button', { name: 'HVT (thrust)' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Joint mobilisation grade' })).toBeTruthy();
    expect(screen.getByText('Technique / glide')).toBeTruthy();
    expect(screen.getByLabelText('Joint mobilisation parameters').className).not.toContain('text-xs');
    expect(screen.queryByTestId('dose-contra-Joint mobilisation')).toBeNull();

    // Choosing Mulligan (MWM) hides Grade (when no grade set) and keeps contraindications hidden
    fireEvent.click(within(techGroup).getByRole('button', { name: 'Mulligan (MWM)' }));
    expect(screen.queryByRole('group', { name: 'Joint mobilisation grade' })).toBeNull();
    expect(screen.queryByTestId('dose-contra-Joint mobilisation')).toBeNull();

    // Choosing HVT (thrust) shows Contraindications checked
    fireEvent.click(within(techGroup).getByRole('button', { name: 'HVT (thrust)' }));
    expect(screen.getByTestId('dose-contra-Joint mobilisation')).toBeTruthy();

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    const jm = p.treatment.interventionDosage?.find((d) => d.type === 'Joint mobilisation');
    expect(jm?.technique).toBe('HVT (thrust)');
  });

  it('Part 5: default Modality row has 6 pills, Laser shows Low-level / High-intensity, Ultrasound folds Frequency behind + more settings', () => {
    render(<Harness />);
    const modBand = screen.getByTestId('treatment-row-Modality');

    // Six default pills in order
    for (const label of ['Heat / ice', 'Laser', 'Shockwave', 'TENS', 'IFC', 'Ultrasound']) {
      expect(within(modBand).getByRole('button', { name: label })).toBeTruthy();
    }

    // Laser shows Low-level / High-intensity (HILT) and Settings (optional)
    fireEvent.click(within(modBand).getByRole('button', { name: 'Laser' }));
    fireEvent.click(within(modBand).getByRole('button', { name: 'Add dose for Laser' }));
    const laserSlot = within(modBand).getByTestId('dose-slot-Laser');
    expect(within(laserSlot).getByText('Settings (optional)')).toBeTruthy();
    expect(within(laserSlot).getByRole('button', { name: 'Low-level' })).toBeTruthy();
    expect(within(laserSlot).getByRole('button', { name: 'High-intensity (HILT)' })).toBeTruthy();

    // Ultrasound shows only Mode initially; Frequency appears after "+ more settings"
    fireEvent.click(within(modBand).getByRole('button', { name: 'Ultrasound' }));
    fireEvent.click(within(modBand).getByRole('button', { name: 'Add dose for Ultrasound' }));
    const usSlot = within(modBand).getByTestId('dose-slot-Ultrasound');
    expect(within(usSlot).getByRole('button', { name: 'Continuous' })).toBeTruthy();
    expect(within(usSlot).queryByRole('button', { name: '1 MHz' })).toBeNull();
    fireEvent.click(within(usSlot).getByRole('button', { name: '+ more settings' }));
    expect(within(usSlot).getByRole('button', { name: '1 MHz' })).toBeTruthy();
    expect(within(usSlot).getByRole('button', { name: '3 MHz' })).toBeTruthy();

    // New modality added via search alias ("mrt") gets Duration and Settings (optional)
    const search = screen.getByPlaceholderText(/search or add a treatment/i);
    fireEvent.change(search, { target: { value: 'mrt' } });
    fireEvent.click(screen.getByRole('button', { name: /Matrix Rhythm Therapy \(MRT\)/i }));
    fireEvent.click(
      within(modBand).getByRole('button', { name: 'Add dose for Matrix Rhythm Therapy (MRT)' })
    );
    const mrtSlot = within(modBand).getByTestId('dose-slot-Matrix Rhythm Therapy (MRT)');
    expect(within(mrtSlot).getByLabelText('Matrix Rhythm Therapy (MRT) duration')).toBeTruthy();
    expect(within(mrtSlot).getByText('Settings (optional)')).toBeTruthy();
    expect(
      within(mrtSlot).getByLabelText('Matrix Rhythm Therapy (MRT) parameters').hasAttribute(
        'required'
      )
    ).toBe(false);
  });

  it('Part 5: Ultrasound opens Frequency automatically when a folded group already has a value', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      { category: 'Modality', type: 'Ultrasound', parameters: '1 MHz' },
    ];
    render(<Harness initial={initial} />);
    const usSlot = screen.getByTestId('dose-slot-Ultrasound');
    expect(within(usSlot).getByRole('button', { name: 'Continuous' })).toBeTruthy();
    expect(within(usSlot).getByRole('button', { name: '1 MHz' })).toBeTruthy();
    expect(within(usSlot).queryByRole('button', { name: '+ more settings' })).toBeNull();
  });

  it('carries forward Restrictions & precautions from previous Load management or legacy Impression precautions', () => {
    // 1. Previous note has treatment.loadManagement.restrictions
    const prevRestr = emptyPayloadV14();
    prevRestr.chiefComplaint.anatomicalRegion = 'Knee';
    prevRestr.treatment.loadManagement = { restrictions: 'No running or jumping for 4 weeks' };
    const { unmount: u1 } = render(<Harness previous={prevRestr} />);
    const last1 = screen.getByTestId('load-management-last');
    expect(last1.textContent).toContain('last: No running or jumping for 4 weeks');
    fireEvent.click(within(last1).getByRole('button', { name: 'Keep' }));
    const p1 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p1.treatment.loadManagement).toEqual({
      restrictions: 'No running or jumping for 4 weeks',
    });
    expect(
      (screen.getByLabelText('Restrictions & precautions') as HTMLInputElement).value
    ).toBe('No running or jumping for 4 weeks');
    u1();

    // 2. Older previous note has impression.precautions and no loadManagement.restrictions
    const prevImp = emptyPayloadV14();
    prevImp.chiefComplaint.anatomicalRegion = 'Knee';
    prevImp.impression = { precautions: 'Avoid deep loaded knee flexion' };
    render(<Harness previous={prevImp} />);
    const last2 = screen.getByTestId('load-management-last');
    expect(last2.textContent).toContain('last: Avoid deep loaded knee flexion');
    fireEvent.click(within(last2).getByRole('button', { name: 'Keep' }));
    const p2 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p2.treatment.loadManagement).toEqual({
      restrictions: 'Avoid deep loaded knee flexion',
    });
  });

  it('Part 7: Limits & precautions band is always visible, tailored by region, shows only filled values when read-only, and separates HEP footer with Visit response', () => {
    // 1. Plain neck-pain note: Limits & precautions visible without any tap, showing Restrictions & precautions + Brace
    const neck = emptyPayloadV14();
    neck.chiefComplaint.anatomicalRegion = 'Cervical Spine';
    const { unmount: uNeck } = render(<Harness initial={neck} />);
    const limitsBand = screen.getByTestId('limits-band');
    expect(within(limitsBand).getByText('Limits & precautions')).toBeTruthy();
    expect(within(limitsBand).getByLabelText('Restrictions & precautions')).toBeTruthy();
    expect(within(limitsBand).getByLabelText('Brace')).toBeTruthy();
    expect(within(limitsBand).queryByRole('group', { name: 'Weight-bearing status' })).toBeNull();
    // "+ All load fields" reveals the rarer fields
    fireEvent.click(within(limitsBand).getByRole('button', { name: '+ All load fields' }));
    expect(within(limitsBand).getByRole('group', { name: 'Weight-bearing status' })).toBeTruthy();
    expect(within(limitsBand).getByLabelText('Load / volume cap')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Visit response' })).toBeTruthy();
    uNeck();

    // 2. Lower-limb note: Weight-bearing, ROM limit, Brace, and Restrictions & precautions visible; no teal rule under category pills
    const knee = emptyPayloadV14();
    knee.chiefComplaint.anatomicalRegion = 'Knee';
    knee.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercises: [{ name: 'Quad sets', sets: 3, reps: 10, home: { frequency: 'Daily' } }],
      },
    ];
    const { unmount: uKnee } = render(<Harness initial={knee} />);
    const kneeLimits = screen.getByTestId('limits-band');
    expect(within(kneeLimits).getByRole('group', { name: 'Weight-bearing status' })).toBeTruthy();
    expect(within(kneeLimits).getByLabelText('ROM limit')).toBeTruthy();
    expect(within(kneeLimits).getByLabelText('Brace')).toBeTruthy();
    expect(within(kneeLimits).getByLabelText('Restrictions & precautions')).toBeTruthy();

    const selectedEx = screen.getByTestId('selected-category-Therapeutic exercise');
    expect(selectedEx.className).not.toContain('border-t-2');
    expect(screen.getByTestId('hep-footer').className).toContain('border-t');
    uKnee();

    // 3. Read-only note shows only filled values in Limits & precautions
    const ro = emptyPayloadV14();
    ro.chiefComplaint.anatomicalRegion = 'Knee';
    ro.treatment.loadManagement = { restrictions: 'No deep squats' };
    render(<Harness initial={ro} readOnly />);
    const roLimits = screen.getByTestId('limits-band');
    expect(within(roLimits).getByLabelText('Restrictions & precautions')).toBeTruthy();
    expect(within(roLimits).queryByRole('group', { name: 'Weight-bearing status' })).toBeNull();
    expect(within(roLimits).queryByLabelText('ROM limit')).toBeNull();
    expect(within(roLimits).queryByLabelText('Brace')).toBeNull();
  });
});
