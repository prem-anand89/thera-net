// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, RegionKey } from '@/domain/assessment/payload';
import { pinnedMeasures } from '@/domain/assessment/pins';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ObjectiveSection } from './ObjectiveSection';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
      <pre data-testid="pins-json">{JSON.stringify(pinnedMeasures(payload))}</pre>
    </AssessmentUndoProvider>
  );
}

function readPayload(): AssessmentPayloadV14 {
  return JSON.parse(screen.getByTestId('payload-json').textContent || '{}') as AssessmentPayloadV14;
}

function kneePayload(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.chiefComplaint.side = 'Right';
  return p;
}

function addSecondaryRegionViaSelect(region: RegionKey) {
  const moreBlock = screen.getByTestId('objective-block-more');
  const openBtn = within(moreBlock).queryByRole('button', { name: /Another region/i });
  if (openBtn && openBtn.getAttribute('aria-pressed') !== 'true') {
    fireEvent.click(openBtn);
  }
  const regionBlock = screen.getByTestId('objective-block-another-region');
  const select = within(regionBlock).getByLabelText('Add another area');
  // The picker lists individual areas; each opens its exam region.
  const area = { Hip: 'hip', Knee: 'knee', 'Lumbar Spine': 'lowBack', 'Cervical Spine': 'neck', Shoulder: 'shoulder', Elbow: 'elbow' }[region as string] ?? 'hip';
  fireEvent.change(select, { target: { value: area } });
}

describe('ObjectiveSection — merged secondary regions (Batch 3)', () => {
  it('1. adding a secondary region keeps one ROM, one Strength, and one Special tests card with no " — " headings', () => {
    render(<Harness initial={kneePayload()} />);
    addSecondaryRegionViaSelect('Hip');

    expect(screen.getAllByTestId('objective-block-rom')).toHaveLength(1);
    expect(screen.getAllByTestId('objective-block-strength')).toHaveLength(1);
    expect(screen.getAllByTestId('objective-block-special-tests')).toHaveLength(1);

    const headings = screen.getAllByRole('heading');
    for (const h of headings) {
      expect(h.textContent).not.toContain(' — ');
    }
    expect(screen.queryByText(/secondary check/i)).toBeNull();
    expect(screen.getByTestId('objective-block-another-region').textContent).toContain(
      'Examined regions'
    );
  });

  it('2. with Hip active, adding a ROM row saves "Hip — …" with region "Hip" and shows a muted Hip pill; with primary active it saves a bare name', () => {
    render(<Harness initial={kneePayload()} />);
    addSecondaryRegionViaSelect('Hip');

    // Entering findings for: Hip is now active
    const romCard = screen.getByTestId('objective-block-rom');
    fireEvent.click(within(romCard).getByRole('button', { name: '+ Internal rotation' }));

    const hipRow = screen.getByTestId('rom-row-Hip — Internal rotation');
    expect(within(hipRow).getByText('Internal rotation')).toBeTruthy();
    expect(within(hipRow).getByTestId('row-region-pill').textContent).toBe('Hip / Pelvis');

    const hipActiveInput = within(hipRow).getByLabelText('Internal rotation R active degrees');
    fireEvent.change(hipActiveInput, { target: { value: '35' } });

    // Switch back to primary (Knee) and add Extension
    const switcher = screen.getByTestId('objective-entering-region');
    fireEvent.click(within(switcher).getByRole('button', { name: 'Knee' }));
    fireEvent.click(within(romCard).getByRole('button', { name: '+ Extension' }));

    const kneeRow = screen.getByTestId('rom-row-Extension');
    expect(within(kneeRow).queryByTestId('row-region-pill')).toBeNull();
    const kneeActiveInput = within(kneeRow).getByLabelText('Extension R active degrees');
    fireEvent.change(kneeActiveInput, { target: { value: '0' } });

    const saved = readPayload().objective.rom ?? [];
    expect(saved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          movement: 'Hip — Internal rotation',
          region: 'Hip',
          side: 'R',
          active: 35,
        }),
        expect.objectContaining({
          movement: 'Extension',
          region: 'Knee',
          side: 'R',
          active: 0,
        }),
      ])
    );
  });

  it('3. same bare name in two regions ("Flexion" under Knee and under Lumbar) stays two separate entries with separate values', () => {
    render(<Harness initial={kneePayload()} />);
    const romCard = screen.getByTestId('objective-block-rom');

    // Add Flexion under Knee (primary)
    fireEvent.click(within(romCard).getByRole('button', { name: '+ Flexion' }));
    const kneeFlexRow = screen.getByTestId('rom-row-Flexion');
    fireEvent.change(within(kneeFlexRow).getByLabelText('Flexion R active degrees'), {
      target: { value: '120' },
    });

    // Add Lumbar Spine (switches active region to Lumbar Spine) and add Flexion
    addSecondaryRegionViaSelect('Lumbar Spine');
    fireEvent.click(within(romCard).getByRole('button', { name: '+ Flexion' }));
    const lumbarFlexRow = screen.getByTestId('rom-row-Lumbar Spine — Flexion');
    expect(within(lumbarFlexRow).getByTestId('row-region-pill').textContent).toBe('Lumbar Spine');
    fireEvent.change(within(lumbarFlexRow).getByLabelText('Flexion active degrees'), {
      target: { value: '45' },
    });

    const saved = readPayload().objective.rom ?? [];
    expect(saved).toHaveLength(2);
    expect(saved.find((r) => r.movement === 'Flexion')).toMatchObject({
      region: 'Knee',
      side: 'R',
      active: 120,
    });
    expect(saved.find((r) => r.movement === 'Lumbar Spine — Flexion')).toMatchObject({
      region: 'Lumbar Spine',
      side: 'Value',
      active: 45,
    });
  });

  it('4. a note loaded with legacy rows "Lumbar Spine — Flexion" renders in the merged ROM card with plain label "Flexion" and Lumbar pill, and keeps stored name on edit', () => {
    const initial = kneePayload();
    initial.objective.rom = [
      { movement: 'Lumbar Spine — Flexion', region: 'Lumbar Spine', side: 'Value', active: 50, unit: 'deg' },
    ];
    render(<Harness initial={initial} />);

    expect(screen.getAllByTestId('objective-block-rom')).toHaveLength(1);
    const row = screen.getByTestId('rom-row-Lumbar Spine — Flexion');
    expect(within(row).getByText('Flexion')).toBeTruthy();
    expect(within(row).getByTestId('row-region-pill').textContent).toBe('Lumbar Spine');

    const input = within(row).getByLabelText('Flexion active degrees');
    fireEvent.change(input, { target: { value: '60' } });

    const saved = readPayload().objective.rom ?? [];
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      movement: 'Lumbar Spine — Flexion',
      region: 'Lumbar Spine',
      side: 'Value',
      active: 60,
    });
  });

  it('5. a secondary-region row can be pinned and appears in pinnedMeasures with its value', () => {
    const initial = kneePayload();
    initial.objective.rom = [
      { movement: 'Lumbar Spine — Flexion', region: 'Lumbar Spine', side: 'Value', active: 55, unit: 'deg' },
    ];
    render(<Harness initial={initial} />);

    const row = screen.getByTestId('rom-row-Lumbar Spine — Flexion');
    const pinButtons = within(row).getAllByRole('button', { name: 'Pin Flexion for follow-up' });
    fireEvent.click(pinButtons[0]);

    const saved = readPayload();
    expect(saved.pinnedFindingIds).toContain('rom:lumbar-spine:flexion');

    const measures = JSON.parse(screen.getByTestId('pins-json').textContent || '[]') as {
      id: string;
      label: string;
      value: string;
    }[];
    const lumbarPin = measures.find((m) => m.id === 'rom:lumbar-spine:flexion');
    expect(lumbarPin).toBeDefined();
    expect(lumbarPin?.value).toContain('55');
  });

  it('6. removing a secondary region deletes only its prefixed rows across ROM, Strength, and Special tests and resets active region to primary', () => {
    const initial = kneePayload();
    initial.objective.rom = [
      { movement: 'Flexion', region: 'Knee', side: 'R', active: 115, unit: 'deg' },
      { movement: 'Hip — Internal rotation', region: 'Hip', side: 'R', active: 30, unit: 'deg' },
    ];
    initial.objective.strength = [
      { muscle: 'Quadriceps', region: 'Knee', side: 'R', grade: '4' },
      { muscle: 'Hip — Hip abductors', region: 'Hip', side: 'R', grade: '4-' },
    ];
    initial.objective.specialTests = [
      { test: "McMurray's", region: 'Knee', side: 'R', result: 'Positive' },
      { test: 'Hip — FABER', region: 'Hip', side: 'R', result: 'Positive' },
    ];
    render(<Harness initial={initial} />);

    // Switch active region to Hip
    const switcher = screen.getByTestId('objective-entering-region');
    fireEvent.click(within(switcher).getByRole('button', { name: 'Hip / Pelvis' }));
    expect(within(switcher).getByRole('button', { name: 'Hip / Pelvis' }).getAttribute('aria-pressed')).toBe('true');

    // Remove Hip secondary region
    const regionBlock = screen.getByTestId('objective-block-another-region');
    fireEvent.click(within(regionBlock).getByRole('button', { name: 'Remove Hip / Pelvis' }));

    const saved = readPayload();
    expect(saved.objective.rom?.map((r) => r.movement)).toEqual(['Flexion']);
    expect(saved.objective.strength?.map((r) => r.muscle)).toEqual(['Quadriceps']);
    expect(saved.objective.specialTests?.map((r) => r.test)).toEqual(["McMurray's"]);

    // Switcher is hidden once no secondary regions remain, and suggestions are back to Knee
    expect(screen.queryByTestId('objective-entering-region')).toBeNull();
    const romCard = screen.getByTestId('objective-block-rom');
    expect(within(romCard).getByRole('button', { name: '+ Extensor lag' })).toBeTruthy();
  });

  it('7. switching the "Entering findings for" chip changes suggestion chips in ROM, Strength, and Special tests cards', () => {
    render(<Harness initial={kneePayload()} />);
    addSecondaryRegionViaSelect('Hip');

    const romCard = screen.getByTestId('objective-block-rom');
    const strengthCard = screen.getByTestId('objective-block-strength');
    const specialCard = screen.getByTestId('objective-block-special-tests');
    const switcher = screen.getByTestId('objective-entering-region');

    // Hip active after adding it
    expect(within(romCard).getByRole('button', { name: '+ Internal rotation' })).toBeTruthy();
    expect(within(strengthCard).getByRole('button', { name: '+ Hip flexors' })).toBeTruthy();
    expect(within(specialCard).getByRole('button', { name: '+ FABER' })).toBeTruthy();

    // Switch to Knee
    fireEvent.click(within(switcher).getByRole('button', { name: 'Knee' }));
    expect(within(romCard).getByRole('button', { name: '+ Extensor lag' })).toBeTruthy();
    expect(within(strengthCard).getByRole('button', { name: '+ Quadriceps' })).toBeTruthy();
    expect(within(specialCard).getByRole('button', { name: "+ McMurray's" })).toBeTruthy();

    // Switch back to Hip
    fireEvent.click(within(switcher).getByRole('button', { name: 'Hip / Pelvis' }));
    expect(within(romCard).getByRole('button', { name: '+ Abduction' })).toBeTruthy();
    expect(within(strengthCard).getByRole('button', { name: '+ Hip adductors' })).toBeTruthy();
    expect(within(specialCard).getByRole('button', { name: '+ Scour test' })).toBeTruthy();
  });
});

describe('ObjectiveSection — complaint areas (plan rev 2, step 4)', () => {
  it('the complaint\'s other areas open their regions; Also assess sits at the top and skips open regions', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['shoulder', 'neck'];
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    p.chiefComplaint.side = 'Right';
    render(<Harness initial={p} />);

    const entering = screen.getByTestId('objective-entering-region');
    expect(within(entering).getByRole('button', { name: 'Cervical Spine' })).toBeTruthy();

    const strip = screen.getByTestId('objective-also-assess');
    expect(strip.textContent).not.toContain('Cervical Spine');
    expect(strip.textContent).toContain('Elbow');
    // At the top: before the Observation & palpation block.
    const obs = screen.getByTestId('objective-block-observation');
    expect(strip.compareDocumentPosition(obs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('radiation destinations never open a region', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['lowBack'];
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.chiefComplaint.primaryComplaint = ['Radiating pain'];
    p.chiefComplaint.radiatesTo = ['foot'];
    render(<Harness initial={p} />);
    expect(screen.queryByTestId('objective-entering-region')).toBeNull();
  });
});

describe('ObjectiveSection — special tests by area (plan rev 2, step 4)', () => {
  it('an SIJ complaint offers the SIJ tests first; hip tests sit behind "+ More tests"', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['sij'];
    p.chiefComplaint.anatomicalRegion = 'Hip';
    render(<Harness initial={p} />);
    const block = screen.getByTestId('objective-block-special-tests');
    expect(within(block).getByRole('button', { name: "+ Gaenslen's" })).toBeTruthy();
    expect(within(block).queryByRole('button', { name: '+ FADIR' })).toBeNull();
    fireEvent.click(within(block).getByRole('button', { name: /More tests/ }));
    expect(within(block).getByRole('button', { name: '+ FADIR' })).toBeTruthy();
  });
});

describe('ObjectiveSection — area-only main (review fix)', () => {
  it('abdomen + groin: the groin opens Hip even though the main area has no exam set', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['abdomen', 'groin'];
    p.chiefComplaint.anatomicalRegion = '';
    render(<Harness initial={p} />);
    const entering = screen.getByTestId('objective-entering-region');
    expect(within(entering).getByRole('button', { name: 'Hip / Pelvis' })).toBeTruthy();
  });
});

describe('ObjectiveSection — individual-area pickers (owner, 2026-12-03)', () => {
  it('"Add an area" lists areas, not combined regions; picking Heel opens the Ankle / Foot exam with the foot items first', () => {
    render(<Harness initial={kneePayload()} />);
    const moreBlock = screen.getByTestId('objective-block-more');
    fireEvent.click(within(moreBlock).getByRole('button', { name: /Another region/i }));
    const select = within(screen.getByTestId('objective-block-another-region')).getByLabelText('Add another area') as HTMLSelectElement;
    const labels = [...select.options].map((o) => o.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Ankle', 'Foot', 'Heel', 'Scapula', 'Low back']));
    expect(labels).not.toContain('Ankle / Foot');
    expect(labels).not.toContain('Abdomen'); // no exam set
    fireEvent.change(select, { target: { value: 'heel' } });
    const entering = screen.getByTestId('objective-entering-region');
    fireEvent.click(within(entering).getByRole('button', { name: 'Ankle / Foot' }));
    const tests = screen.getByTestId('objective-block-special-tests');
    expect(within(tests).getByRole('button', { name: '+ Windlass test' })).toBeTruthy(); // foot / heel item first
    expect(within(tests).queryByRole('button', { name: '+ Talar tilt' })).toBeNull(); // ankle item behind "+ More tests"
  });
});

describe('removing an extra region (fix 6)', () => {
  function withHip(): AssessmentPayloadV14 {
    const p = kneePayload();
    p.objective.rom = [
      { movement: 'Hip — Flexion', region: 'Hip', side: 'R', active: 90, unit: 'deg' },
      { movement: 'Flexion', region: 'Knee', side: 'R', active: 120, unit: 'deg' },
      { movement: 'Hip — Abduction', region: 'Hip', side: 'R', active: 30, unit: 'deg' },
    ];
    p.objective.strength = [{ muscle: 'Hip — Hip abductors', region: 'Hip', side: 'R', grade: '4' }];
    p.objective.specialTests = [{ test: 'Hip — FABER', region: 'Hip', side: 'R', result: 'Positive' }];
    p.objective.jointMobility = [
      { name: 'Tibiofemoral', side: 'R', value: '3' },
      { name: 'Hip joint (femoroacetabular)', side: 'R', value: '2' },
    ];
    p.objective.muscleLength = [{ name: 'Piriformis (FAIR position)', side: 'R', value: 'Very tight' }];
    p.objective.observation = [
      { finding: 'Muscle bulk', grade: 'Mild atrophy', where: { region: 'Hip', side: 'R', site: 'Glute med' } },
      { finding: 'Joint effusion', grade: 'Mild', where: { region: 'Knee', side: 'R' } },
    ];
    p.pinnedFindingIds = ['rom:hip:flexion', 'rom:knee:flexion', 'mmt:hip:hip-abductors'];
    return p;
  }
  const remove = () =>
    fireEvent.click(within(screen.getByTestId('objective-block-another-region')).getByRole('button', { name: 'Remove Hip / Pelvis' }));

  it('takes its stars, mobility, muscle length and observation with it, and leaves the main region alone', () => {
    render(<Harness initial={withHip()} />);
    remove();
    const p = readPayload();
    expect(p.objective.rom?.map((r) => r.movement)).toEqual(['Flexion']);
    expect(p.objective.strength).toBeUndefined();
    expect(p.objective.specialTests).toBeUndefined();
    expect(p.objective.jointMobility?.map((r) => r.name)).toEqual(['Tibiofemoral']);
    expect(p.objective.muscleLength).toBeUndefined();
    expect(p.objective.observation?.map((r) => r.finding)).toEqual(['Joint effusion']);
    expect(p.pinnedFindingIds).toEqual(['rom:knee:flexion']);
    // No empty row stays behind on the cards either.
    expect(within(screen.getByTestId('objective-block-joint-mobility')).queryByRole('button', { name: 'Remove Hip joint (femoroacetabular)' })).toBeNull();
    expect(within(screen.getByTestId('objective-block-muscle-length')).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('Undo brings back the tab and every list as it was', () => {
    render(<Harness initial={withHip()} />);
    remove();
    expect(screen.queryByTestId('objective-entering-region')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readPayload()).toEqual(JSON.parse(JSON.stringify(withHip())));
    expect(within(screen.getByTestId('objective-entering-region')).getByRole('button', { name: 'Hip / Pelvis' })).toBeTruthy();
    expect(screen.getByTestId('rom-row-Hip — Flexion')).toBeTruthy();
    expect(within(screen.getByTestId('objective-block-joint-mobility')).getByRole('button', { name: 'Remove Hip joint (femoroacetabular)' })).toBeTruthy();
  });

  it('a main-region suggestion whose name points at the removed region stays', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.objective.rom = [{ movement: 'Hip — Flexion', region: 'Hip', side: 'R', active: 90, unit: 'deg' }];
    p.objective.muscleLength = [{ name: 'Hip flexors (Thomas test)', side: 'R', value: 'Very tight' }];
    render(<Harness initial={p} />);
    remove();
    expect(readPayload().objective.rom).toBeUndefined();
    expect(readPayload().objective.muscleLength).toHaveLength(1);
  });
});

describe('right and left in a spine region (fix 7)', () => {
  function lumbar(): AssessmentPayloadV14 {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    return p;
  }

  it('joint mobility and muscle length take a right and a left', () => {
    render(<Harness initial={lumbar()} />);
    fireEvent.click(screen.getByRole('button', { name: /Joint mobility/ }));
    const card = screen.getByTestId('objective-block-joint-mobility');
    fireEvent.click(within(card).getByRole('button', { name: '+ Sacroiliac joint' }));
    fireEvent.click(within(within(card).getByRole('group', { name: 'Joint mobility Sacroiliac joint R' })).getByRole('button', { name: '2' }));
    fireEvent.click(within(within(card).getByRole('group', { name: 'Joint mobility Sacroiliac joint L' })).getByRole('button', { name: '3' }));
    expect(readPayload().objective.jointMobility).toEqual([
      { name: 'Sacroiliac joint', side: 'R', value: '2' },
      { name: 'Sacroiliac joint', side: 'L', value: '3' },
    ]);
  });

  it('an older note with one result opens as one result, unchanged', () => {
    const p = lumbar();
    p.objective.jointMobility = [{ name: 'Lumbar facets', side: 'Value', value: '2' }];
    p.objective.specialTests = [{ test: 'SLR', result: 'Positive', region: 'Lumbar Spine' }];
    render(<Harness initial={p} />);
    expect(screen.getByRole('group', { name: 'Joint mobility Lumbar facets Value' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'SLR result' })).toBeTruthy();
    expect(screen.queryByText(/Unassigned/)).toBeNull();
    expect(readPayload().objective.specialTests).toEqual(p.objective.specialTests);
  });

  it('a midline test opens as one result and can be switched; spine range keeps one value', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Cervical Spine';
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Cervical distraction' }));
    expect(screen.getByRole('group', { name: 'Cervical distraction result' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cervical distraction: right and left' }));
    expect(screen.getByRole('group', { name: 'Cervical distraction R result' })).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('objective-block-rom')).getByRole('button', { name: '+ Flexion' }));
    expect(screen.getByLabelText('Flexion active degrees')).toBeTruthy();
  });
});
