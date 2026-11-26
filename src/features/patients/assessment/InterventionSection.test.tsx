// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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

    // Case L carries allergies, blood thinner, and implant from History & Safety
    const initial = emptyPayloadV14();
    initial.history.allergies = 'Adhesive / Tape, Penicillin';
    initial.screening.bloodThinner = { yes: true, details: 'Aspirin 75 mg' };
    initial.screening.implants = { yes: true, details: 'Dental implant' };

    render(<Harness initial={initial} />);

    // Risk line appears automatically, while untouched section still prints ''
    expect(screen.getByTestId('intervention-risk-line').textContent).toContain('Adhesive / Tape');
    expect(screen.getByTestId('tx-fold').textContent).toBe('');
    expect(screen.getByTestId('tx-print').textContent).toBe('');

    // Select Joint mobilisation (short pill "Joint mob") + open "+ dose" -> Grade III, 5 mins, Better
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
      within(screen.getByRole('group', { name: 'Joint mobilisation response' })).getByRole(
        'button',
        { name: 'Better' },
      ),
    );

    // Select Strengthening (general) (short pill "Strengthening") without dose
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));

    // Session-level response: Better
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Response to treatment' })).getByRole('button', {
        name: 'Better',
      }),
    );

    // Load management: WBAT + ROM limit 0–110° pain-free
    fireEvent.click(screen.getByRole('button', { name: '+ Load management' }));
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

    const headings = Array.from(exMore.querySelectorAll('div.text-\\[11px\\]')).map(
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
