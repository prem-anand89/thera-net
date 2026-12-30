// @vitest-environment jsdom
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { keyFindings } from '@/domain/assessment/keyFindings';
import type { AssessmentPayloadV14, RegionKey } from '@/domain/assessment/payload';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { ObjectiveSection } from './ObjectiveSection';
import { AssessmentUndoProvider } from './AssessmentRefinements';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <button
        type="button"
        data-testid="switch-to-shoulder"
        onClick={() =>
          setPayload((prev) => ({
            ...prev,
            chiefComplaint: { ...prev.chiefComplaint, anatomicalRegion: 'Shoulder' as RegionKey },
          }))
        }
      >
        Switch to Shoulder
      </button>
      <ObjectiveSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
      />
      <output data-testid="obj-fold">{objectiveSentence(payload, 'fold')}</output>
      <output data-testid="obj-print">{objectiveSentence(payload, 'print')}</output>
      <pre data-testid="kf-json">{JSON.stringify(keyFindings(payload))}</pre>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

/** Fast button click helpers (avoids full-tree ARIA role traversal over large jsdom trees). */
function clickTextBtn(container: HTMLElement, text: string, index = 0) {
  const matches = Array.from(container.querySelectorAll('button')).filter(
    (b) => b.textContent?.trim() === text
  );
  const btn = index < 0 ? matches[matches.length + index] : matches[index];
  if (!btn) throw new Error(`Button with text "${text}" not found`);
  fireEvent.click(btn);
}

function clickAriaBtn(container: HTMLElement, ariaLabel: string) {
  const btn = container.querySelector(`button[aria-label="${CSS.escape(ariaLabel)}"]`);
  if (!btn) throw new Error(`Button with aria-label "${ariaLabel}" not found`);
  fireEvent.click(btn);
}

function clickGroupBtn(container: HTMLElement, groupLabel: string, btnText: string) {
  const group = container.querySelector(`[role="group"][aria-label="${CSS.escape(groupLabel)}"]`);
  if (!group) throw new Error(`Group "${groupLabel}" not found`);
  const btn = Array.from(group.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === btnText
  );
  if (!btn) throw new Error(`Button "${btnText}" not found in group "${groupLabel}"`);
  fireEvent.click(btn);
}

// These tests drive the whole section through a golden case: slow by design, so a longer limit than the default 15 s.
describe('ObjectiveSection (P3 slice 3 part 3)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case N through the UI and matches sec-objective fold, print, keyFindings, and hint', () => {
    const expectedN = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/N-objective-wide.json'),
        'utf8'
      )
    ) as {
      export: {
        sections: { 'sec-objective': { fold: string; print: string } };
        keyFindings: { kind: string; text: string }[];
        hints: string;
      };
    };

    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    initial.chiefComplaint.primaryComplaint = ['Numbness/tingling'];
    initial.chiefComplaint.onset = 'Insidious';
    initial.objective.observation = [
      { finding: 'Joint effusion', grade: 'Moderate' },
      { finding: 'Muscle bulk', grade: 'Mild atrophy' },
      { finding: 'Bruising' },
    ];
    initial.objective.palpation = [
      { finding: 'Tenderness', grade: 'Localised', site: ['Joint line'] },
      { finding: 'Warmth' },
      { finding: 'Trigger points' },
    ];

    const { container } = render(<Harness initial={initial} />);

    // Observation and Palpation: entries without a location (older notes) keep this golden wording, so they are
    // seeded in the stored shape the old chips wrote. Located entries have their own golden case (located.golden).
    // ROM: Flexion R 110° active, 120° passive, Capsular end-feel, Pain; L Full; pinned
    clickTextBtn(container, '+ Flexion');
    fireEvent.change(screen.getByLabelText('Flexion R active degrees'), {
      target: { value: '110' },
    });
    clickAriaBtn(container, 'Flexion R Passive');
    fireEvent.change(screen.getByLabelText('Flexion R passive degrees'), {
      target: { value: '120' },
    });
    fireEvent.change(screen.getByLabelText('Flexion R end-feel'), {
      target: { value: 'Capsular' },
    });
    clickAriaBtn(container, 'Flexion R Pain');
    clickAriaBtn(container, 'Flexion L Full');
    clickAriaBtn(container, 'Pin Flexion for follow-up');

    // ROM difference text for one side Full -> "R limited" / "L full"
    expect(screen.getByTestId('rom-diff-Flexion').textContent).toContain('R limited');
    expect(screen.getByTestId('rom-diff-Flexion').textContent).toContain('L full');

    // ROM: Extension R -15°, L 0°
    clickTextBtn(container, '+ Extension');
    fireEvent.change(screen.getByLabelText('Extension R active degrees'), {
      target: { value: '-15' },
    });
    fireEvent.change(screen.getByLabelText('Extension L active degrees'), {
      target: { value: '0' },
    });

    // Strength 1: Quadriceps (MMT only) R 4-, L 5
    clickTextBtn(container, '+ Quadriceps');
    clickGroupBtn(container, 'Quadriceps R manual grade', '4');
    clickAriaBtn(container, 'Quadriceps R grade modifier -');
    clickGroupBtn(container, 'Quadriceps L manual grade', '5');

    // Strength 2: Hamstrings (Dynamometer only in kg, trials R [18, 20, 19], L [26, 25, 27])
    clickTextBtn(container, '+ Hamstrings');
    clickAriaBtn(container, 'More options for Hamstrings');
    clickGroupBtn(container, 'Measures for Hamstrings', 'Dynamometer');
    clickGroupBtn(container, 'Measures for Hamstrings', 'MMT');
    fireEvent.change(screen.getByLabelText('Hamstrings unit'), { target: { value: 'kg' } });
    fireEvent.change(screen.getByLabelText('Hamstrings R trial 1'), { target: { value: '18' } });
    fireEvent.change(screen.getByLabelText('Hamstrings R trial 2'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Hamstrings R trial 3'), { target: { value: '19' } });
    fireEvent.change(screen.getByLabelText('Hamstrings L trial 1'), { target: { value: '26' } });
    fireEvent.change(screen.getByLabelText('Hamstrings L trial 2'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Hamstrings L trial 3'), { target: { value: '27' } });

    // Strength 3: Hip abductors (both MMT + Dynamometer in N: R 4 / 140, L 5 / 180)
    clickTextBtn(container, '+ Hip abductors');
    clickAriaBtn(container, 'More options for Hip abductors');
    clickGroupBtn(container, 'Measures for Hip abductors', 'Dynamometer');
    clickGroupBtn(container, 'Hip abductors R manual grade', '4');
    clickGroupBtn(container, 'Hip abductors L manual grade', '5');
    fireEvent.change(screen.getByLabelText('Hip abductors R peak force'), {
      target: { value: '140' },
    });
    fireEvent.change(screen.getByLabelText('Hip abductors L peak force'), {
      target: { value: '180' },
    });

    // Special tests: McMurray's R Positive, Lachman's R Equivocal (C2 independent R/L strips on Knee)
    clickTextBtn(container, "+ McMurray's");
    clickGroupBtn(container, "McMurray's R result", 'Positive');
    clickTextBtn(container, "+ Lachman's");
    clickGroupBtn(container, "Lachman's R result", 'Equivocal');

    // + Joint mobility: Tibiofemoral R 2, L 3 (Kaltenborn 0–6)
    clickTextBtn(container, '+ Joint mobility');
    clickTextBtn(container, '+ Tibiofemoral');
    clickGroupBtn(container, 'Joint mobility Tibiofemoral R', '2');
    clickGroupBtn(container, 'Joint mobility Tibiofemoral L', '3');

    // + Muscle length: Hamstrings R Very tight, L WNL
    clickTextBtn(container, '+ Muscle length');
    clickTextBtn(container, '+ Hamstrings', -1);
    clickGroupBtn(container, 'Muscle length Hamstrings R', 'Very tight');
    clickGroupBtn(container, 'Muscle length Hamstrings L', 'WNL');

    // + Functional screening: Single-leg squat quality Poor
    clickTextBtn(container, '+ Functional screening');
    clickTextBtn(container, '+ Single-leg squat quality');
    clickGroupBtn(container, 'Single-leg squat quality quality', 'Poor');

    // + Neuro screen: L4 dermatome R Reduced / L Normal, L4 myotome R 4 / L 5, Patellar reflex R 1+ / L 2+
    clickTextBtn(container, '+ Neuro screen');
    clickGroupBtn(container, 'Dermatomes L4 R', 'Reduced');
    clickGroupBtn(container, 'Dermatomes L4 L', 'Normal');
    clickGroupBtn(container, 'Myotomes L4 — Ankle dorsiflexors R', '4');
    clickGroupBtn(container, 'Myotomes L4 — Ankle dorsiflexors L', '5');
    clickGroupBtn(container, 'Reflexes Patellar (L3–4) R', '1+');
    clickGroupBtn(container, 'Reflexes Patellar (L3–4) L', '2+');

    // Screened — no other deficits + Examination notes
    clickTextBtn(container, 'Screened — no other deficits');
    fireEvent.change(screen.getByLabelText(/Examination notes/), {
      target: { value: 'Patient guarded on right knee flexion.' },
    });

    // Assertions against golden Case N
    expect(screen.getByTestId('obj-fold').textContent).toBe(
      expectedN.export.sections['sec-objective'].fold
    );
    expect(screen.getByTestId('obj-print').textContent).toBe(
      PORT_DEVIATIONS['N|sec-objective|print'] ?? expectedN.export.sections['sec-objective'].print
    );
    const expectedKf = expectedN.export.keyFindings.map((item: { kind: string; text: string }) =>
      item.kind === 'test' && item.text === "McMurray's positive"
        ? { ...item, text: "McMurray's R positive" }
        : item
    );
    expect(JSON.parse(screen.getByTestId('kf-json').textContent!)).toEqual(expectedKf);
    const hintBox = screen.getByTestId('objective-hint-line');
    expect(hintBox.textContent).toContain('Neurological screen');
    expect(hintBox.textContent).toContain('myotomes/dermatomes/reflexes · in Objective');

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.pinnedFindingIds).toEqual(['rom:knee:flexion']);
  });

  it('renders readable clinical hint rows, hides unbuilt P4 hints, opens neuro screen on tap, and dismisses in view state only', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    initial.chiefComplaint.primaryComplaint = ['Numbness/tingling'];
    // Unbuilt P4 hint ("sports-profile") must stay hidden
    initial.chiefComplaint.activity = 'Running';

    render(<Harness initial={initial} />);

    const hintBox = screen.getByTestId('objective-hint-line');
    expect(hintBox.textContent).toContain('Neurological screen');
    expect(hintBox.textContent).toContain('myotomes/dermatomes/reflexes · in Objective');
    expect(hintBox.textContent).not.toContain('Sports Profile');
    expect(screen.queryByTestId('objective-block-neuro-screen')).toBeNull();

    // Tapping the Neurological screen hint opens the Neuro screen block
    fireEvent.click(within(hintBox).getByRole('button', { name: 'Neurological screen' }));
    expect(screen.getByTestId('objective-block-neuro-screen')).toBeTruthy();

    // Dismissing hides the hint without mutating the payload
    const beforeDismiss = screen.getByTestId('payload-json').textContent;
    fireEvent.click(within(hintBox).getByRole('button', { name: 'Dismiss Neurological screen' }));
    expect(screen.queryByTestId('objective-hint-line')).toBeNull();
    expect(screen.getByTestId('payload-json').textContent).toBe(beforeDismiss);
  });

  it('rebuilds golden Case J (dynamometer + MMT with trials, make test, position, pain) and matches fold, print, and keyFindings', () => {
    const expectedJ = JSON.parse(
      fs.readFileSync(
        path.resolve(
          __dirname,
          '../../../domain/assessment/golden/expected/J-strength-dynamometer.json'
        ),
        'utf8'
      )
    ) as {
      export: {
        sections: { 'sec-objective': { fold: string; print: string } };
        keyFindings: { kind: string; text: string }[];
      };
    };

    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';

    const { container } = render(<Harness initial={initial} />);

    // Turn on Dynamometer alongside Manual grade via Measure strip + select Make
    clickGroupBtn(container, 'Strength measure strip', 'Dynamometer');
    clickGroupBtn(container, 'Dynamometer test method', 'Make');

    // Add Quadriceps
    clickTextBtn(container, '+ Quadriceps');

    // Grades: R 4 + Pain, L 5
    clickGroupBtn(container, 'Quadriceps R manual grade', '4');
    clickAriaBtn(container, 'Quadriceps R Pain');
    clickGroupBtn(container, 'Quadriceps L manual grade', '5');

    // Open More (⋯): enter 3 trials on R [180, 182, 178], 2 trials on L [240, 241], position "seated, knee 90°"
    clickAriaBtn(container, 'More options for Quadriceps');
    fireEvent.change(screen.getByLabelText('Quadriceps R trial 1'), { target: { value: '180' } });
    fireEvent.change(screen.getByLabelText('Quadriceps R trial 2'), { target: { value: '182' } });
    fireEvent.change(screen.getByLabelText('Quadriceps R trial 3'), { target: { value: '178' } });
    fireEvent.change(screen.getByLabelText('Quadriceps L trial 1'), { target: { value: '240' } });
    fireEvent.change(screen.getByLabelText('Quadriceps L trial 2'), { target: { value: '241' } });
    fireEvent.change(screen.getByLabelText('Quadriceps test position'), {
      target: { value: 'seated, knee 90°' },
    });

    // Boxed mean readouts appear on the row
    expect(screen.getByLabelText('Quadriceps R mean force').textContent).toBe('180 N');
    expect(screen.getByLabelText('Quadriceps L mean force').textContent).toBe('240.5 N');

    // Matches golden Case J
    expect(screen.getByTestId('obj-fold').textContent).toBe(
      expectedJ.export.sections['sec-objective'].fold
    );
    expect(screen.getByTestId('obj-print').textContent).toBe(
      expectedJ.export.sections['sec-objective'].print
    );
    expect(JSON.parse(screen.getByTestId('kf-json').textContent!)).toEqual(
      expectedJ.export.keyFindings
    );

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.strength?.[0]).toMatchObject({
      muscle: 'Quadriceps',
      side: 'R',
      grade: '4',
      painful: true,
      peak: 182,
      trials: [180, 182, 178],
      unit: 'N',
      method: 'make',
      position: 'seated, knee 90°',
    });
  });

  it('keeps entered rows when region changes, enforces pin cap of 6, and prints empty string when untouched', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';

    const { container } = render(<Harness initial={initial} />);

    // Untouched Objective prints ''
    expect(screen.getByTestId('obj-fold').textContent).toBe('');
    expect(screen.getByTestId('obj-print').textContent).toBe('');

    // Opening optional panels without entering values still keeps print ''
    clickTextBtn(container, '+ Neuro screen');
    // The Questionnaire placeholder is hidden until the module exists (owner, 2026-11-25)
    expect(screen.queryByText('+ Questionnaire')).toBeNull();
    expect(screen.getByTestId('obj-print').textContent).toBe('');

    // Enter 3 Knee ROM rows + 4 Knee Strength rows = 7 pinnable rows
    clickTextBtn(container, '+ Flexion');
    fireEvent.change(screen.getByLabelText('Flexion R active degrees'), {
      target: { value: '100' },
    });
    // Knee extension is typed as plain degrees short of straight, and stored as the angle (-1)
    clickTextBtn(container, '+ Extension');
    clickAriaBtn(container, 'Extension R active degrees up one degree');
    expect((screen.getByLabelText('Extension R active degrees') as HTMLInputElement).value).toBe('1');
    clickTextBtn(container, '+ Extensor lag');

    clickTextBtn(container, '+ Quadriceps');
    clickTextBtn(container, '+ Hamstrings');
    clickTextBtn(container, '+ Hip abductors');
    clickTextBtn(container, '+ Calves');

    // Pin 6 items
    clickAriaBtn(container, 'Pin Flexion for follow-up');
    clickAriaBtn(container, 'Pin Extension for follow-up');
    clickAriaBtn(container, 'Pin Extensor lag for follow-up');
    clickAriaBtn(container, 'Pin Quadriceps for follow-up');
    clickAriaBtn(container, 'Pin Hamstrings for follow-up');
    clickAriaBtn(container, 'Pin Hip abductors for follow-up');

    // Attempting 7th pin hits cap of 6
    clickAriaBtn(container, 'Pin Calves for follow-up');
    expect(screen.getByTestId('pin-summary').textContent).toContain('Max 6 pins');
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.pinnedFindingIds).toHaveLength(6);

    // Changing region to Shoulder keeps all entered Knee rows intact
    fireEvent.click(screen.getByTestId('switch-to-shoulder'));
    expect(screen.getByTestId('rom-row-Flexion')).toBeTruthy();
    expect(screen.getByTestId('rom-row-Extension')).toBeTruthy();
    expect(screen.getByTestId('strength-row-Quadriceps')).toBeTruthy();
    // New Shoulder suggestions appear
    expect(
      Array.from(container.querySelectorAll('button')).some(
        (b) => b.textContent?.trim() === '+ Abduction'
      )
    ).toBe(true);

    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.rom?.some((r) => r.movement === 'Flexion' && r.active === 100)).toBe(true);
    expect(p.objective.rom?.some((r) => r.movement === 'Extension' && r.active === -1)).toBe(true);
  });

  it('handles Grip strength (dynamometer-only in kg), implausible value outline, and Neurodynamics', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Wrist / Hand';
    initial.chiefComplaint.side = 'Right';

    const { container } = render(<Harness initial={initial} />);

    // Grip strength opens dynamometer-only in kg (no manual grade group)
    clickTextBtn(container, '+ Grip strength');
    expect(
      container.querySelector('[role="group"][aria-label="Grip strength R manual grade"]')
    ).toBeNull();
    const peakInput = screen.getByLabelText('Grip strength R peak force') as HTMLInputElement;
    fireEvent.change(peakInput, { target: { value: '250' } }); // > 200 kg -> implausible outline
    expect(peakInput.getAttribute('data-implausible')).toBe('true');

    // Neurodynamics writes objective.neurodynamics and surfaces Positive in keyFindings
    clickTextBtn(container, '+ Neurodynamics');
    clickTextBtn(container, '+ Add neurodynamic test');
    clickGroupBtn(container, 'Neurodynamic test 1 result', 'Positive');

    const kf = JSON.parse(screen.getByTestId('kf-json').textContent!) as {
      kind: string;
      text: string;
    }[];
    expect(kf.some((k) => k.kind === 'test' && /M-NDT.*positive/i.test(k.text))).toBe(true);
  });

  it('adds located Observation findings through one picker (no Recorded line), reserves fixed widths without spinners, and keeps trials under each side with capped Position', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';

    const { container } = render(<Harness initial={initial} />);

    // The old "Recorded:" line is gone: the grouped tokens say the same thing
    expect(screen.queryByTestId('obs-palp-summary')).toBeNull();

    // A chip opens one picker; the region and side start from the complaint (R knee), and a place adds an entry
    clickTextBtn(container, 'Effusion');
    expect(screen.getByTestId('located-picker-observation')).toBeTruthy();
    clickGroupBtn(container, 'Effusion grade', 'Moderate');
    clickTextBtn(container, 'Add without a site');
    const effusionPill = container.querySelector('button[aria-label="Joint effusion"]')!;
    expect(effusionPill.textContent).toContain('✓');
    expect(screen.getByTestId('located-group-effusion').textContent).toContain('R knee');
    expect(screen.getByTestId('located-group-effusion').textContent).toContain('moderate');

    // ROM row: no native spinners, fixed-width diff column always rendered, L block does not jump when typing R degree + toggling Pain
    clickTextBtn(container, '+ Flexion');
    const diffCol = screen.getByTestId('rom-diff-Flexion');
    expect(diffCol.className).toContain('w-[88px]');

    const rInput = screen.getByLabelText('Flexion R active degrees') as HTMLInputElement;
    const lInput = screen.getByLabelText('Flexion L active degrees') as HTMLInputElement;
    expect(rInput.className).toContain('[appearance:textfield]');
    const lBlockBefore = lInput.closest('[data-side="L"]')!;
    const lRectBefore = lBlockBefore.getBoundingClientRect();

    fireEvent.change(rInput, { target: { value: '110' } });
    clickAriaBtn(container, 'Flexion R Pain');
    const lRectAfter = lInput.closest('[data-side="L"]')!.getBoundingClientRect();
    expect(lRectAfter.left).toBe(lRectBefore.left);
    expect(lRectAfter.width).toBe(lRectBefore.width);
    expect(screen.getByTestId('rom-diff-Flexion').className).toContain('w-[88px]');

    // Strength row: fixed-width diff column, trials sit directly under their own R/L side, Position capped at max-w-64
    clickTextBtn(container, '+ Quadriceps');
    expect(screen.getByTestId('strength-diff-Quadriceps').className).toContain('w-[88px]');
    // Detail options stay closed until ⋯ is tapped
    expect(screen.queryByTestId('strength-trials-Quadriceps-R')).toBeNull();

    clickAriaBtn(container, 'More options for Quadriceps');
    clickGroupBtn(container, 'Measures for Quadriceps', 'Dynamometer');

    const rTrials = screen.getByTestId('strength-trials-Quadriceps-R');
    const lTrials = screen.getByTestId('strength-trials-Quadriceps-L');
    // R and L trial blocks sit in separate side containers (not shared across the row)
    expect(rTrials.parentElement).not.toBe(lTrials.parentElement);
    expect((screen.getByLabelText('Quadriceps R trial 1') as HTMLInputElement).className).toContain(
      '[appearance:textfield]'
    );

    const posInput = screen.getByLabelText('Quadriceps test position');
    expect(posInput.parentElement?.className).toContain('max-w-64');
  });

  it('auto-detects and allows overriding region on custom + Other rows so cross-region findings stay anchored', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Shoulder';
    initial.chiefComplaint.side = 'Right';

    const { container } = render(<Harness initial={initial} />);

    // Add custom Strength row (+ Other) under Shoulder and type "Glute med" -> auto-detects Hip
    clickTextBtn(container, '+ Other', 1);
    fireEvent.change(screen.getByLabelText('Custom muscle group name'), {
      target: { value: 'Glute med' },
    });
    const muscleRegion = screen.getByLabelText('Custom muscle region') as HTMLSelectElement;
    // The select now lists individual areas; the detected exam region shows until an area is picked.
    expect(muscleRegion.selectedOptions[0].textContent).toContain('Hip / Pelvis');
    clickGroupBtn(container, 'Glute med L manual grade', '3');

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.strength).toEqual([
      { muscle: 'Glute med', side: 'L', grade: '3', region: 'Hip' },
    ]);

    // Manual override updates the saved row region immediately
    fireEvent.change(muscleRegion, { target: { value: 'upperBack' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.strength?.[0]?.region).toBe('Thoracic Spine');

    // Add custom Special test (+ Other) -> "Talar tilt" auto-detects Ankle / Foot
    clickTextBtn(container, '+ Other', 2);
    fireEvent.change(screen.getByLabelText('Custom special test name'), {
      target: { value: 'Talar tilt' },
    });
    const stRegion = screen.getByLabelText('Custom special test region') as HTMLSelectElement;
    expect(stRegion.selectedOptions[0].textContent).toContain('Ankle / Foot');
    clickGroupBtn(container, 'Talar tilt R result', 'Positive');

    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.specialTests).toEqual([
      { test: 'Talar tilt', side: 'R', result: 'Positive', region: 'Ankle / Foot' },
    ]);
  });

  it('supports Posture / alignment with custom typed entry, Functional screening movement faults with sides, Gait row, and Undo on fault removal (P3 slice 7)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    // Non-posture graded observation items must not count as Posture / alignment
    initial.objective.observation = [{ finding: 'Scar mobility', grade: 'Mobile' }];

    const { container } = render(
      <AssessmentUndoProvider>
        <Harness initial={initial} />
      </AssessmentUndoProvider>
    );

    // Posture is its own row; "Scar mobility" is not a posture finding
    expect(container.querySelector('button[aria-label="Posture / alignment"]')).toBeNull();
    clickTextBtn(container, '+ Other…', -1);
    const postureInput = screen.getByLabelText('Other posture finding text');
    fireEvent.change(postureInput, { target: { value: 'Left rib flare' } });
    fireEvent.keyDown(postureInput, { key: 'Enter' });

    expect(screen.getByTestId('posture-row').textContent).toContain('Left rib flare');
    expect(screen.getByTestId('obj-print').textContent).toContain('scar mobile');

    // Open Functional screening: add custom "Single-leg squat" row + "+ Gait" row
    clickTextBtn(container, '+ Functional screening');
    clickTextBtn(container, '+ Other', -1);
    fireEvent.change(screen.getByLabelText('Custom functional screen name'), {
      target: { value: 'Single-leg squat' },
    });

    // Record R Dynamic knee valgus and unsided Trunk lean under Single-leg squat
    clickTextBtn(container, '+ Dynamic knee valgus');
    clickGroupBtn(container, 'Single-leg squat Dynamic knee valgus side', 'R');
    clickTextBtn(container, '+ Trunk lean');

    // Record Antalgic under Gait
    clickTextBtn(container, '+ Gait');
    clickTextBtn(container, '+ Antalgic');

    expect(screen.getByTestId('obj-print').textContent).toContain(
      'Movement faults — single-leg squat: R dynamic knee valgus, trunk lean; gait: antalgic.'
    );

    // Removing the last fault on Gait removes `faults` (and the empty row), and Undo restores it
    clickAriaBtn(container, 'Remove Antalgic fault');
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.functionalScreen?.find((r) => r.name === 'Gait')).toBeUndefined();

    // Click Undo in the toast to restore the removed fault
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.functionalScreen?.find((r) => r.name === 'Gait')?.faults).toEqual([
      { fault: 'Antalgic' },
    ]);

    // If a row keeps a quality grade, removing its last fault deletes `faults` but keeps the grade
    clickGroupBtn(container, 'Gait quality', 'Poor');
    clickAriaBtn(container, 'Remove Antalgic fault');
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    const gaitRow = p.objective.functionalScreen?.find((r) => r.name === 'Gait');
    expect(gaitRow).toEqual({ name: 'Gait', value: 'Poor' });
    expect('faults' in (gaitRow ?? {})).toBe(false);
  });

  it('renders Objective Blocks in order with populated optional cards before More, no inner cards or paper panels, and R/L ROM columns with diff and pin/remove buttons (P3 slice 14)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    initial.objective.rom = [
      { movement: 'Flexion', side: 'R', active: 90, unit: 'deg' },
      { movement: 'Flexion', side: 'L', active: 130, unit: 'deg' },
    ];
    initial.objective.jointMobility = [{ name: 'Tibiofemoral', side: 'R', value: 'II' }];
    initial.objective.functionalScreen = [{ name: 'Gait', value: 'Fair' }];

    const { container } = render(<Harness initial={initial} />);

    const blockTitles = Array.from(container.querySelectorAll('h3')).map((h) =>
      h.textContent?.trim()
    );
    expect(blockTitles).toEqual([
      'Observation & palpation',
      'Range of motion',
      'Strength / MMT',
      'Special tests',
      'Joint mobility',
      'Functional screening',
      'More',
    ]);

    // Open remaining optional blocks to verify none introduce inner cards or paper panels
    clickTextBtn(container, '+ Muscle length');
    clickTextBtn(container, '+ Neurodynamics');
    clickTextBtn(container, '+ Neuro screen');
    expect(container.querySelectorAll('[class*="rounded-xl border"]').length).toBe(0);
    const hasPaperPanel = Array.from(
      container.querySelectorAll('[class*="bg-[var(--paper)]"]')
    ).some(
      (el) =>
        el.tagName !== 'BUTTON' &&
        el.className.split(/\s+/).some((cls) => cls.startsWith('bg-[var(--paper)]'))
    );
    expect(hasPaperPanel).toBe(false);

    // ROM row renders R and L columns, difference text, and pin (☆/★) + remove (✕) buttons
    const romRow = screen.getByTestId('rom-row-Flexion');
    expect(romRow.querySelector('[data-side="R"]')).toBeTruthy();
    expect(romRow.querySelector('[data-side="L"]')).toBeTruthy();
    expect(screen.getByTestId('rom-diff-Flexion').textContent).toContain('R 40° less');
    expect(screen.getByTestId('rom-diff-phone-Flexion').textContent).toContain('R 40° less');
    expect(romRow.querySelector('button[aria-label="Pin Flexion for follow-up"]')).toBeTruthy();
    expect(romRow.querySelector('button[aria-label="Remove Flexion"]')).toBeTruthy();

    // Pin toggles ☆ -> ★
    clickAriaBtn(romRow, 'Pin Flexion for follow-up');
    expect(
      romRow.querySelector('button[aria-label="Pin Flexion for follow-up"]')?.textContent
    ).toContain('★');
  });

  it('places aux-card row actions in FieldRow trailing slot (R3), enlarges phone MRC & neuro targets (R4), and uses responsive grid for neuro level rows (R5)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    initial.chiefComplaint.side = 'Right';
    initial.objective.strength = [{ muscle: 'Quadriceps', side: 'R', grade: '4' }];
    initial.objective.specialTests = [{ test: 'Lachman', side: 'R', result: 'Positive' }];
    initial.objective.muscleLength = [{ name: 'Hamstrings', side: 'R', value: 'Mildly tight' }];
    initial.objective.functionalScreen = [{ name: 'Gait', value: 'Fair' }];
    initial.objective.neurodynamics = [{ name: 'SLR', side: 'R', value: 'Positive' }];
    initial.objective.neuroScreen = { dermatomes: { L4: { R: 'Normal' } } };

    render(<Harness initial={initial} />);

    // R3: Single Remove / Pin DOM nodes inside FieldRow trailing slot (col-start-2 row-start-1)
    for (const label of [
      'Remove Lachman',
      'Remove Hamstrings',
      'Remove Gait',
      'Remove neurodynamic test 1',
    ]) {
      const matches = screen.getAllByRole('button', { name: label });
      expect(matches).toHaveLength(1);
      const trailingSlot = matches[0].closest('[class*="col-start-2"]');
      expect(trailingSlot).toBeTruthy();
      expect(trailingSlot?.parentElement?.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    }

    // R4: Strength MRC 0-5 and −/+ phone touch targets (h-8 w-7, reverting to tab:h-6)
    const mrcGroup = screen.getByRole('group', { name: 'Quadriceps R manual grade' });
    const mrc4 = within(mrcGroup).getByRole('button', { name: '4' });
    expect(mrc4.className).toContain('h-8 w-7');
    expect(mrc4.className).toContain('tab:h-6');
    const plusBtn = within(mrcGroup).getByRole('button', { name: 'Quadriceps R grade modifier +' });
    expect(plusBtn.className).toContain('h-8 w-7');
    expect(plusBtn.className).toContain('tab:h-6');

    // R4 + R5: Neuro screen grade buttons enlarged on phone and level row uses responsive 2-col -> 3-col grid
    const dermGroup = screen.getByRole('group', { name: 'Dermatomes L4 R' });
    const normalBtn = within(dermGroup).getByRole('button', { name: 'Normal' });
    expect(normalBtn.className).toContain('min-h-8');
    expect(normalBtn.className).toContain('tab:min-h-0');

    const removeL4 = screen.getByRole('button', { name: 'Remove L4' });
    expect(removeL4.className).toContain('col-start-2');
    expect(removeL4.className).toContain('tab:col-start-3');
    const levelRow = removeL4.parentElement!;
    expect(levelRow.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    expect(levelRow.className).toContain('tab:grid-cols-[116px_minmax(0,1fr)_auto]');
  });

  it('supports independent R and L special test results on limb regions and one strip on spine (C2), compact NDT labels (C3), and reveal scroll + counts (C4)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    try {
      const elbow = emptyPayloadV14();
      elbow.chiefComplaint.anatomicalRegion = 'Elbow';
      elbow.chiefComplaint.side = 'Right';

      const { container, unmount } = render(<Harness initial={elbow} />);

      // C2: Limb region gets independent R and L result strips (no "Both" button)
      clickTextBtn(container, "+ Cozen's");
      expect(screen.queryByRole('button', { name: 'Both' })).toBeNull();
      clickGroupBtn(container, "Cozen's R result", 'Positive');
      clickGroupBtn(container, "Cozen's L result", 'Negative');

      let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
      expect(p.objective.specialTests).toEqual([
        { test: "Cozen's", side: 'R', result: 'Positive', region: 'Elbow' },
        { test: "Cozen's", side: 'L', result: 'Negative', region: 'Elbow' },
      ]);

      // Tapping the same L result again clears only L, leaving R intact
      clickGroupBtn(container, "Cozen's L result", 'Negative');
      p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
      expect(p.objective.specialTests).toEqual([
        { test: "Cozen's", side: 'R', result: 'Positive', region: 'Elbow' },
      ]);

      // C4: Tapping "+ Joint mobility" scrolls the newly opened block into view, highlights it, and shows item count
      scrollSpy.mockClear();
      clickTextBtn(container, '+ Joint mobility');
      const jmBlock = screen.getByTestId('objective-block-joint-mobility');
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(jmBlock.getAttribute('data-highlighted')).toBe('true');
      clickTextBtn(container, '+ Radiohumeral');
      clickGroupBtn(container, 'Joint mobility Radiohumeral R', '2');
      expect(screen.getByRole('button', { name: /− Joint mobility · 1/ })).toBeTruthy();

      // C3: Neurodynamics symptom reproduction options have compact self-explanatory labels with unchanged stored values
      clickTextBtn(container, '+ Neurodynamics');
      clickTextBtn(container, '+ Add neurodynamic test');
      const reproSelect = screen.getByLabelText('Neurodynamic test 1 symptom reproduction') as HTMLSelectElement;
      const optMap = Object.fromEntries(Array.from(reproSelect.options).map((o) => [o.value, o.textContent]));
      expect(optMap.Concordant).toBe("Concordant (patient's pain)");
      expect(optMap.Discordant).toBe('Discordant (other stretch)');
      expect(optMap.None).toBe('None');
      unmount();

      // C2: a spine test that has a side opens with right and left (fix 7); the switch gives one unsided strip
      const lumbar = emptyPayloadV14();
      lumbar.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
      const { container: lumbarContainer } = render(<Harness initial={lumbar} />);
      clickTextBtn(lumbarContainer, '+ SLR');
      expect(lumbarContainer.querySelector('[aria-label="SLR R result"]')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'SLR: one result' }));
      expect(lumbarContainer.querySelector('[aria-label="SLR R result"]')).toBeNull();
      clickGroupBtn(lumbarContainer, 'SLR result', 'Positive');
      const pLumbar = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
      expect(pLumbar.objective.specialTests).toEqual([
        { test: 'SLR', result: 'Positive', region: 'Lumbar Spine' },
      ]);
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('shows Kaltenborn 0–6 with ScaleKeyButton, preserves legacy I–IV grades behind Change without rewriting (C5), and renders ordered Also-assess chips hidden when empty (C6)', () => {
    // 1. Legacy Joint mobility grade + ScaleKey open/close
    const legacy = emptyPayloadV14();
    legacy.chiefComplaint.anatomicalRegion = 'Knee';
    legacy.chiefComplaint.side = 'Right';
    legacy.objective.jointMobility = [{ name: 'Tibiofemoral', side: 'R', value: 'III' }];

    const { container, unmount } = render(<Harness initial={legacy} />);
    const jmBlock = screen.getByTestId('objective-block-joint-mobility');

    // ScaleKeyButton opens on tap, closes on Escape, and closes on outside tap
    const keyBtn = within(jmBlock).getByRole('button', { name: 'Scale key' });
    expect(keyBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(keyBtn);
    expect(keyBtn.getAttribute('aria-expanded')).toBe('true');
    const pop = within(jmBlock).getByTestId('scale-key-popover');
    expect(pop.textContent).toContain('Ankylosed');
    expect(pop.textContent).toContain('slight hypomobility');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(within(jmBlock).queryByTestId('scale-key-popover')).toBeNull();

    fireEvent.click(keyBtn);
    expect(within(jmBlock).getByTestId('scale-key-popover')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(within(jmBlock).queryByTestId('scale-key-popover')).toBeNull();

    // Legacy grade shows read-only chip and does not rewrite payload until therapist picks a number
    expect(screen.getByTestId('legacy-grade-Tibiofemoral-R').textContent).toBe('Grade III (old scale)');
    fireEvent.click(screen.getByRole('button', { name: 'Change Tibiofemoral R grade' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.jointMobility?.[0]?.value).toBe('III');
    clickGroupBtn(container, 'Joint mobility Tibiofemoral R', '2');
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.jointMobility?.[0]?.value).toBe('2');
    unmount();

    // 2. Also-assess chips order: secondary -> past injury -> neighbour (max 3), and hidden when empty
    const multi = emptyPayloadV14();
    multi.chiefComplaint.anatomicalRegion = 'Elbow';
    multi.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Hip' }];
    multi.history.traumas = [{ region: 'Knee' }];
    const { unmount: unmountMulti } = render(<Harness initial={multi} />);
    const strip = screen.getByTestId('objective-also-assess');
    const chipLabels = within(strip)
      .getAllByRole('button')
      .map((b) => b.textContent?.trim());
    expect(chipLabels).toEqual([
      '+ Hip / Pelvis · secondary',
      '+ Knee · past injury',
      '+ Shoulder / Scapula · neighbour',
    ]);
    fireEvent.click(within(strip).getByRole('button', { name: '+ Hip / Pelvis · secondary' }));
    expect(screen.getByTestId('objective-block-another-region')).toBeTruthy();
    expect(within(strip).queryByRole('button', { name: '+ Hip / Pelvis · secondary' })).toBeNull();
    unmountMulti();

    // Empty when no primary/secondary/past regions exist
    render(<Harness initial={emptyPayloadV14()} />);
    expect(screen.queryByTestId('objective-also-assess')).toBeNull();
  });

  it('renders responsive ScaleKeyButton popover with right-edge flip, inline Reflexes ?, and toned Kaltenborn 0–6 selection (Slice 5a H3–H4)', () => {
    const init = emptyPayloadV14();
    init.chiefComplaint.anatomicalRegion = 'Knee';
    init.chiefComplaint.side = 'Right';
    init.objective.jointMobility = [{ name: 'Tibiofemoral', side: 'R', value: '3' }];
    init.objective.neuroScreen = { reflexes: [{ level: 'Patellar (L4)', r: '2+' }] };

    const { container } = render(<Harness initial={init} />);

    // H4: Only the selected Kaltenborn 0–6 button carries data-tone per mobilityTone
    const jmGroup = () => container.querySelector('[aria-label="Joint mobility Tibiofemoral R"]')!;
    const gradeBtn = (label: string) =>
      within(jmGroup() as HTMLElement).getByRole('button', { name: label });

    expect(gradeBtn('3').getAttribute('data-tone')).toBe('clear');
    expect(gradeBtn('0').getAttribute('data-tone')).toBeNull();

    const expectedTones: Array<[string, string]> = [
      ['2', 'neutral'],
      ['4', 'neutral'],
      ['1', 'caution'],
      ['5', 'caution'],
      ['0', 'concern'],
      ['6', 'concern'],
    ];
    for (const [grade, tone] of expectedTones) {
      fireEvent.click(gradeBtn(grade));
      expect(gradeBtn(grade).getAttribute('data-tone')).toBe(tone);
      expect(gradeBtn('3').getAttribute('data-tone')).toBeNull();
    }

    // H3: Responsive ScaleKeyButton popover classes + right-edge alignment flip
    const jmBlock = screen.getByTestId('objective-block-joint-mobility');
    const jmKeyBtn = within(jmBlock).getByRole('button', { name: 'Scale key' });
    fireEvent.click(jmKeyBtn);
    const popLeft = within(jmBlock).getByTestId('scale-key-popover');
    expect(popLeft.className).toContain('fixed');
    expect(popLeft.className).toContain('inset-x-4');
    expect(popLeft.className).toContain('bottom-20');
    expect(popLeft.className).toContain('tab:w-80');
    expect(popLeft.getAttribute('data-align')).toBe('left');
    expect(popLeft.className).toContain('tab:left-0');
    fireEvent.click(jmKeyBtn);

    const origW = window.innerWidth;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 820,
      y: 120,
      width: 24,
      height: 24,
      top: 120,
      left: 820,
      right: 844,
      bottom: 144,
      toJSON: () => ({}),
    });
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
      fireEvent.click(jmKeyBtn);
      const popRight = within(jmBlock).getByTestId('scale-key-popover');
      expect(popRight.getAttribute('data-align')).toBe('right');
      expect(popRight.className).toContain('tab:right-0');
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
    }

    // H3: Reflexes ? button sits inline beside "Reflexes" in the FieldRow label
    const neuroBlock = screen.getByTestId('objective-block-neuro-screen');
    const neuroKeyBtns = within(neuroBlock).getAllByRole('button', { name: 'Scale key' });
    const reflexKeyBtn = neuroKeyBtns.find((btn) =>
      btn.parentElement?.parentElement?.textContent?.includes('Reflexes'),
    );
    expect(reflexKeyBtn).toBeTruthy();
    expect(reflexKeyBtn?.parentElement?.parentElement?.className).toContain('inline-flex');
  });

  it('adds opt-in Beighton 0–9 block in More (H5), inline Myotomes ? key (H6.1), neuroTone colours (H6.3), and spine-gated UMN signs (H6.4) (Slice 5b)', () => {
    // 1. Non-spine region (Elbow): Beighton starts hidden; Neuro screen hides + UMN signs when no UMN data exists
    const elbow = emptyPayloadV14();
    elbow.chiefComplaint.anatomicalRegion = 'Elbow';
    elbow.chiefComplaint.side = 'Right';

    const { container, unmount } = render(<Harness initial={elbow} />);
    expect(screen.queryByTestId('objective-block-beighton')).toBeNull();

    // H5: Open Beighton from More, inspect key, select 6, tap 6 again to clear
    clickTextBtn(container, '+ Hypermobility (Beighton)');
    const beightonBlock = screen.getByTestId('objective-block-beighton');
    const beightonKeyBtn = within(beightonBlock).getByRole('button', { name: 'Scale key' });
    fireEvent.click(beightonKeyBtn);
    expect(within(beightonBlock).getByTestId('scale-key-popover').textContent).toContain('Palms flat on the floor');
    fireEvent.click(beightonKeyBtn);

    clickGroupBtn(container, 'Beighton score 0–9', '6');
    expect(screen.getByTestId('beighton-score-readout').textContent).toBe('6/9');
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.beighton).toBe(6);

    clickGroupBtn(container, 'Beighton score 0–9', '6');
    expect(screen.queryByTestId('beighton-score-readout')).toBeNull();
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.beighton).toBeUndefined();

    // H6.4: Non-spine Neuro screen does not offer + UMN signs when no UMN data exists
    clickTextBtn(container, '+ Neuro screen');
    const elbowNeuro = screen.getByTestId('objective-block-neuro-screen');
    expect(within(elbowNeuro).queryByRole('button', { name: '+ UMN signs' })).toBeNull();
    unmount();

    // 2. Spine region (Cervical Spine) + pre-existing Beighton score auto-opens Beighton
    const cervical = emptyPayloadV14();
    cervical.chiefComplaint.anatomicalRegion = 'Cervical Spine';
    cervical.objective.beighton = 5;
    cervical.objective.neuroScreen = {
      dermatomes: { C5: { R: 'Normal' } },
      myotomes: { 'C5 — Deltoid': { R: '5' } },
      reflexes: { 'Biceps (C5)': { R: '2+' } },
    };

    const { container: cContainer, unmount: unmountCervical } = render(<Harness initial={cervical} />);
    expect(screen.getByTestId('objective-block-beighton')).toBeTruthy();
    expect(screen.getByTestId('beighton-score-readout').textContent).toBe('5/9');

    const neuroBlock = screen.getByTestId('objective-block-neuro-screen');

    // H6.1: Inline Myotomes ? key opens MMT_SCALE_KEY
    const myoKeyBtn = within(neuroBlock)
      .getAllByRole('button', { name: 'Scale key' })
      .find((btn) => btn.parentElement?.parentElement?.textContent?.includes('Myotomes'));
    expect(myoKeyBtn).toBeTruthy();
    fireEvent.click(myoKeyBtn!);
    expect(within(neuroBlock).getByTestId('scale-key-popover').textContent).toContain('movement without gravity');
    fireEvent.click(myoKeyBtn!);

    // H6.3: neuroTone colours on Dermatomes, Myotomes, Reflexes
    const btnIn = (aria: string, label: string) =>
      within(cContainer.querySelector(`[aria-label="${aria}"]`) as HTMLElement).getByRole('button', { name: label });

    expect(btnIn('Dermatomes C5 R', 'Normal').getAttribute('data-tone')).toBe('neutral');
    fireEvent.click(btnIn('Dermatomes C5 R', 'Reduced'));
    expect(btnIn('Dermatomes C5 R', 'Reduced').getAttribute('data-tone')).toBe('caution');
    fireEvent.click(btnIn('Dermatomes C5 R', 'Absent'));
    expect(btnIn('Dermatomes C5 R', 'Absent').getAttribute('data-tone')).toBe('concern');

    expect(btnIn('Myotomes C5 — Deltoid R', '5').getAttribute('data-tone')).toBe('neutral');
    fireEvent.click(btnIn('Myotomes C5 — Deltoid R', '4'));
    expect(btnIn('Myotomes C5 — Deltoid R', '4').getAttribute('data-tone')).toBe('caution');
    fireEvent.click(btnIn('Myotomes C5 — Deltoid R', '3'));
    expect(btnIn('Myotomes C5 — Deltoid R', '3').getAttribute('data-tone')).toBe('concern');

    expect(btnIn('Reflexes Biceps (C5) R', '2+').getAttribute('data-tone')).toBe('neutral');
    fireEvent.click(btnIn('Reflexes Biceps (C5) R', '3+'));
    expect(btnIn('Reflexes Biceps (C5) R', '3+').getAttribute('data-tone')).toBe('caution');
    fireEvent.click(btnIn('Reflexes Biceps (C5) R', '4+'));
    expect(btnIn('Reflexes Biceps (C5) R', '4+').getAttribute('data-tone')).toBe('concern');

    // H6.4: + UMN signs offered for spine; untouched rows stay absent; Positive = concern, Negative = neutral
    fireEvent.click(within(neuroBlock).getByRole('button', { name: '+ UMN signs' }));
    expect(screen.getByTestId('neuro-umn-group')).toBeTruthy();
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.neuroScreen?.umn).toBeUndefined();

    fireEvent.click(btnIn('UMN signs Babinski R', 'Positive'));
    fireEvent.click(btnIn('UMN signs Babinski L', 'Negative'));
    expect(btnIn('UMN signs Babinski R', 'Positive').getAttribute('data-tone')).toBe('concern');
    expect(btnIn('UMN signs Babinski L', 'Negative').getAttribute('data-tone')).toBe('neutral');
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.neuroScreen?.umn).toEqual({ Babinski: { R: 'Positive', L: 'Negative' } });
    unmountCervical();

    // H6.4: Non-spine region still shows UMN signs when UMN data already exists, and preserves UMN-only neuroScreen
    const umnOnly = emptyPayloadV14();
    umnOnly.chiefComplaint.anatomicalRegion = 'Knee';
    umnOnly.objective.neuroScreen = { umn: { "Hoffmann's": { R: 'Positive' } } };
    render(<Harness initial={umnOnly} />);
    const kneeNeuro = screen.getByTestId('objective-block-neuro-screen');
    expect(within(kneeNeuro).getByRole('button', { name: '+ UMN signs' })).toBeTruthy();
    expect(screen.getByTestId('neuro-umn-group').textContent).toContain("Hoffmann's");
  });

  it('infers bilateral region when adding Hawkins-Kennedy under Head / Face and migrates legacy unsided rows via an undoable Unassigned chip (P1.1)', () => {
    // (a) Primary region Head / Face (midline): adding Hawkins-Kennedy via + Other gives R and L controls only and stores region: Shoulder
    const headInitial = emptyPayloadV14();
    headInitial.chiefComplaint.anatomicalRegion = 'Head / Face';
    const { container: c1, unmount: unmount1 } = render(
      <AssessmentUndoProvider>
        <Harness initial={headInitial} />
      </AssessmentUndoProvider>,
    );
    const stBlock1 = screen.getByTestId('objective-block-special-tests');
    fireEvent.click(within(stBlock1).getByRole('button', { name: '+ Other' }));
    const customInput = within(stBlock1).getByLabelText('Custom special test name');
    fireEvent.change(customInput, { target: { value: 'Hawkins-Kennedy' } });

    expect(c1.querySelector('[role="group"][aria-label="Hawkins-Kennedy R result"]')).toBeTruthy();
    expect(c1.querySelector('[role="group"][aria-label="Hawkins-Kennedy L result"]')).toBeTruthy();
    expect(c1.querySelector('[role="group"][aria-label="Hawkins-Kennedy result"]')).toBeNull();

    clickGroupBtn(c1, 'Hawkins-Kennedy R result', 'Positive');
    const p1 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p1.objective.specialTests).toEqual([
      { test: 'Hawkins-Kennedy', side: 'R', result: 'Positive', region: 'Shoulder' },
    ]);
    unmount1();

    // (b) Loaded note with a legacy unsided Hawkins-Kennedy row shows the Unassigned chip and no third segmented control
    const legacy = emptyPayloadV14();
    legacy.chiefComplaint.anatomicalRegion = 'Head / Face';
    legacy.objective.specialTests = [{ test: 'Hawkins-Kennedy', result: 'Positive' }];
    const { container: c2 } = render(
      <AssessmentUndoProvider>
        <Harness initial={legacy} />
      </AssessmentUndoProvider>,
    );
    expect(c2.querySelector('[role="group"][aria-label="Hawkins-Kennedy R result"]')).toBeTruthy();
    expect(c2.querySelector('[role="group"][aria-label="Hawkins-Kennedy L result"]')).toBeTruthy();
    expect(c2.querySelector('[role="group"][aria-label="Hawkins-Kennedy result"]')).toBeNull();

    const chip = screen.getByTestId('unassigned-special-test-Hawkins-Kennedy');
    expect(chip.textContent).toContain('Unassigned: Positive');

    // (c) Tapping R moves the result to R and removes the unsided row
    fireEvent.click(within(chip).getByRole('button', { name: 'Move Hawkins-Kennedy to R' }));
    expect(screen.queryByTestId('unassigned-special-test-Hawkins-Kennedy')).toBeNull();
    let p2 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p2.objective.specialTests).toEqual([
      { test: 'Hawkins-Kennedy', side: 'R', result: 'Positive', region: 'Shoulder' },
    ]);

    // (d) Undo restores the legacy unsided row
    const toast = screen.getByTestId('undo-toast');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId('unassigned-special-test-Hawkins-Kennedy')).toBeTruthy();
    p2 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p2.objective.specialTests).toEqual([{ test: 'Hawkins-Kennedy', result: 'Positive' }]);
  });

  it('moving a legacy unsided graded Lachman result to a side keeps its grade', () => {
    const legacy = emptyPayloadV14();
    legacy.chiefComplaint.anatomicalRegion = 'Knee';
    legacy.objective.specialTests = [{ test: "Lachman's", result: 'Positive', grade: '2+', region: 'Knee' }];
    render(
      <AssessmentUndoProvider>
        <Harness initial={legacy} />
      </AssessmentUndoProvider>,
    );
    const chip = screen.getByTestId(/^unassigned-special-test-/);
    fireEvent.click(within(chip).getByRole('button', { name: /^Move .* to R$/ }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.specialTests).toEqual([expect.objectContaining({ side: 'R', result: 'Positive', grade: '2+' })]);
  });

  it('scrolls Objective + Other finding rows and + UMN signs into view with center alignment and focuses custom inputs (P1.4)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    try {
      const cervical = emptyPayloadV14();
      cervical.chiefComplaint.anatomicalRegion = 'Cervical Spine';
      render(<Harness initial={cervical} />);

      // + Other special test row scrolls and focuses the custom test name input
      const stBlock = screen.getByTestId('objective-block-special-tests');
      fireEvent.click(within(stBlock).getByRole('button', { name: '+ Other' }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(document.activeElement).toBe(within(stBlock).getByLabelText('Custom special test name'));

      // + Neuro screen -> + UMN signs scrolls the UMN group into view
      scrollSpy.mockClear();
      fireEvent.click(screen.getByRole('button', { name: '+ Neuro screen' }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      scrollSpy.mockClear();
      const neuroBlock = screen.getByTestId('objective-block-neuro-screen');
      fireEvent.click(within(neuroBlock).getByRole('button', { name: '+ UMN signs' }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(screen.getByTestId('neuro-umn-group').getAttribute('data-highlighted')).toBe('true');
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('filters Head / Face special tests by headFaceProblems and keeps a recorded test visible after its problem is un-picked (C2)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint = {
      ...initial.chiefComplaint,
      complaintAreas: ['head'],
      anatomicalRegion: 'Head / Face',
      headFaceProblems: ['Headache'],
    };
    render(<Harness initial={initial} />);
    const stBlock = screen.getByTestId('objective-block-special-tests');
    expect(within(stBlock).getByRole('button', { name: '+ Cervical Flexion–Rotation Test' })).toBeTruthy();
    expect(within(stBlock).getByRole('button', { name: '+ Cranial Nerves (Screen)' })).toBeTruthy();
    expect(within(stBlock).queryByRole('button', { name: '+ TMJ Click/Crepitus (Palpation)' })).toBeNull();
    expect(within(stBlock).getByRole('button', { name: /\+ More tests/ })).toBeTruthy();

    // Recorded TMJ test stays visible even when only Headache is selected
    const withRecorded = emptyPayloadV14();
    withRecorded.chiefComplaint = {
      ...withRecorded.chiefComplaint,
      complaintAreas: ['head'],
      anatomicalRegion: 'Head / Face',
      headFaceProblems: ['Headache'],
    };
    withRecorded.objective.specialTests = [
      { test: 'TMJ Click/Crepitus (Palpation)', side: 'R', result: 'Positive' },
    ];
    cleanup();
    render(<Harness initial={withRecorded} />);
    const stBlock2 = screen.getByTestId('objective-block-special-tests');
    expect(within(stBlock2).getByText('TMJ Click/Crepitus (Palpation)')).toBeTruthy();
  });

  it('reveals Swelling / girth & incision card and records girth, sweep test, and incision status (C8)', () => {
    render(<Harness />);
    expect(screen.queryByTestId('objective-block-swelling')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Swelling / girth & incision' }));
    const block = screen.getByTestId('objective-block-swelling');
    fireEvent.click(within(block).getByRole('button', { name: '+ Joint line' }));
    fireEvent.change(within(block).getByLabelText('Girth L 1'), { target: { value: '38.5' } });
    fireEvent.change(within(block).getByLabelText('Girth R 1'), { target: { value: '40' } });
    expect(block.textContent).toContain('+1.5 cm R');

    fireEvent.click(
      within(within(block).getByRole('group', { name: 'Sweep test effusion grade' })).getByRole(
        'button',
        { name: '2+' }
      )
    );
    fireEvent.click(within(block).getByRole('button', { name: 'Clean & dry' }));

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.swellingIncision).toEqual({
      girth: [{ level: 'Joint line', method: 'circumference', left: 38.5, right: 40 }],
      sweepTest: '2+',
      incisionStatus: 'Clean & dry',
    });
  });

  it('keeps a blank "+ Custom level" row and the spaces typed in the incision note (C8 fix)', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Swelling / girth & incision' }));
    const block = screen.getByTestId('objective-block-swelling');
    fireEvent.click(within(block).getByRole('button', { name: /Custom level/ }));
    expect(within(block).getByLabelText('Girth L 1')).toBeTruthy();

    const note = within(block).getByLabelText('Incision or scar note') as HTMLInputElement;
    fireEvent.change(note, { target: { value: 'staples ' } });
    expect(note.value).toBe('staples ');
    fireEvent.change(note, { target: { value: 'staples intact' } });
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.objective.swellingIncision?.incisionNote).toBe('staples intact');
    expect(p.objective.swellingIncision?.girth).toHaveLength(1);
  });
});
