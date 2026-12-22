import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import type { AssessmentPayloadV14, InterventionDoseV14 } from './payload';
import {
  MODALITY_SETTINGS,
  asksContraindicationCheck,
  categoryResponse,
  exerciseDoseText,
  exerciseLines,
  mainTreatmentPlace,
  placeText,
  settingSelected,
  startsOnGeneral,
  toggleSetting,
  treatmentRegionOptions,
  treatmentRegionsDiffer,
} from './treatmentDose';

function knee(): AssessmentPayloadV14 {
  const p = emptyPayloadV14('enr-1');
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.chiefComplaint.side = 'Right';
  return p;
}
const dose = (d: Partial<InterventionDoseV14>) =>
  ({
    category: 'Therapeutic exercise',
    type: 'Strengthening (general)',
    ...d,
  }) as InterventionDoseV14;

describe('exercise lines', () => {
  it('reads new lines and turns an older single exercise into one line', () => {
    expect(
      exerciseLines(dose({ exercises: [{ name: 'Squats', sets: 3 }, { name: ' ' }] }))
    ).toEqual([{ name: 'Squats', sets: 3 }]);
    expect(exerciseLines(dose({ exercise: 'Quad sets', sets: 3, reps: 12, load: 'band' }))).toEqual(
      [{ name: 'Quad sets', sets: 3, reps: 12, load: 'band' }]
    );
    expect(exerciseLines(dose({}))).toEqual([]);
  });

  it('dose text with hold', () => {
    expect(exerciseDoseText({ name: 'x', sets: 3, reps: 10, hold: 5, load: '2 kg' })).toBe(
      '3 × 10, hold 5 s, 2 kg'
    );
    expect(exerciseDoseText({ name: 'x', reps: 10 })).toBe('10 reps');
  });
});

describe('categoryResponse', () => {
  it('prefers the category response, else agreeing older per-treatment answers', () => {
    expect(categoryResponse({ categoryResponse: { Modality: 'Same' } }, 'Modality')).toBe('Same');
    const older = {
      interventionDosage: [
        dose({ category: 'Manual therapy', type: 'MFR', response: 'Better' }),
        dose({ category: 'Manual therapy', type: 'Joint mobilisation', response: 'Better' }),
        dose({ response: 'Better' }),
        dose({ type: 'Stretching', response: 'Worse' }),
      ],
    };
    expect(categoryResponse(older, 'Manual therapy')).toBe('Better');
    expect(categoryResponse(older, 'Therapeutic exercise')).toBeUndefined();
    expect(categoryResponse(older, 'Modality')).toBeUndefined();
  });
});

describe('regions', () => {
  it('main place from the complaint; side only for limbs', () => {
    expect(mainTreatmentPlace(knee())).toEqual({ region: 'Knee', side: 'R' });
    const p = knee();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    expect(mainTreatmentPlace(p)).toEqual({ region: 'Lumbar Spine' });
  });

  it('options list the note regions first, then the rest, then General', () => {
    const p = knee();
    p.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Lumbar Spine' }];
    p.objective.rom = [{ movement: 'Flexion', region: 'Hip' } as never];
    const { options, inNote } = treatmentRegionOptions(p);
    expect(options.slice(0, 3)).toEqual(['Knee', 'Lumbar Spine', 'Hip']);
    expect(inNote).toBe(3);
    expect(options.at(-1)).toBe('General');
    expect(new Set(options).size).toBe(options.length);
  });

  it('text', () => {
    expect(placeText({ region: 'Knee', side: 'R' })).toBe('R knee');
    expect(placeText({ region: 'Hip', side: 'Both' })).toBe('bilateral hip');
    expect(placeText({ region: 'Lumbar Spine', side: 'R' })).toBe('lumbar spine');
    expect(placeText({ region: 'right lateral elbow' })).toBe('right lateral elbow');
  });

  it('regions differ only when a picked region is away from the main one', () => {
    const p = knee();
    p.treatment.interventionDosage = [
      dose({ region: 'Knee', side: 'R' }),
      dose({ type: 'MFR', region: 'right knee' }),
    ];
    expect(treatmentRegionsDiffer(p)).toBe(false);
    p.treatment.interventionDosage.push(
      dose({ type: 'Stretching', exercises: [{ name: 'Hip flexor', region: 'Hip', side: 'R' }] })
    );
    expect(treatmentRegionsDiffer(p)).toBe(true);
  });

  it('cardio and gait start on General', () => {
    expect(startsOnGeneral('Aerobic conditioning')).toBe(true);
    expect(startsOnGeneral('Gait training')).toBe(true);
    expect(startsOnGeneral('Strengthening (general)')).toBe(false);
  });
});

describe('modality settings', () => {
  const beat = MODALITY_SETTINGS['IFC']!.groups[0]!;

  it('a tap adds, swaps within its group, removes on a second tap and keeps typed text', () => {
    let s = toggleSetting('', beat, '80–150 Hz');
    expect(s).toBe('80–150 Hz');
    s = toggleSetting(`${s}, 20 mA`, beat, '1–10 Hz');
    expect(s).toBe('20 mA, 1–10 Hz');
    expect(settingSelected(s, '1–10 Hz')).toBe(true);
    expect(toggleSetting(s, beat, '1–10 Hz')).toBe('20 mA');
  });

  it('has the approved modalities and simplified group ordering', () => {
    expect(Object.keys(MODALITY_SETTINGS).sort()).toEqual(
      [
        'Heat/ice',
        'IFC',
        'Laser',
        'Matrix Rhythm Therapy (MRT)',
        'PEMF (pulsed electromagnetic field)',
        'SWD (shortwave diathermy)',
        'Shockwave',
        'TECAR (diathermy)',
        'TENS',
        'Traction / spinal decompression',
        'Ultrasound',
      ].sort()
    );
    expect(MODALITY_SETTINGS['IFC']!.groups.map((g) => g.label)).toEqual(['Beat']);
    expect(MODALITY_SETTINGS['Ultrasound']!.groups.map((g) => g.label)).toEqual([
      'Mode',
      'Frequency',
    ]);
    expect(MODALITY_SETTINGS['Laser']!.groups[0]?.options).toEqual([
      'Low-level',
      'High-intensity (HILT)',
    ]);
    expect(MODALITY_SETTINGS['TECAR (diathermy)']!.groups[0]?.options).toEqual([
      'Capacitive',
      'Resistive',
    ]);
  });
});

describe('contraindication check', () => {
  it('modalities, manipulation and dry needling', () => {
    expect(asksContraindicationCheck({ category: 'Modality', type: 'IFC' })).toBe(true);
    expect(asksContraindicationCheck({ category: 'Manual therapy', type: 'Manipulation' })).toBe(
      true
    );
    expect(asksContraindicationCheck({ category: 'Manual therapy', type: 'Dry needling' })).toBe(
      true
    );
    expect(asksContraindicationCheck({ category: 'Manual therapy', type: 'MFR' })).toBe(false);
  });
});
