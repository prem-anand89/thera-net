import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import {
  addMoVe,
  addMoVes,
  addSymptomTest,
  moVeChange,
  moVeRows,
  moVeSuggestions,
  painReference,
  palpationRecheckSummary,
  removeMoVe,
  removeSymptomTest,
  RESPONSE_TO_SESSION,
  responseFromSession,
  setMoVe,
  setPostVrs,
  setSinceLast,
  setSymptomTest,
  symptomTestChange,
  symptomTestSuggestions,
} from './fmMoVe';
import { suggestPlane } from './fmMovePlanes';
import { cleanFm, readFm, withFm } from './fmPayload';
import { fmPrintBlock, moVeLine } from './fmPrint';

describe('cleanFm legacy pair conversion and new fields', () => {
  it('converts legacy pair to plane and drops pair', () => {
    const fm = cleanFm({ version: '1.0', moVe: [{ segment: 'GE', movement: 'Squat', pair: 'Re-La' }] });
    expect(fm?.moVe).toEqual([{ segment: 'GE', movement: 'Squat', plane: 'RL' }]);
  });

  it('keeps postVrs (0–10) and sinceLast', () => {
    const fm = cleanFm({ version: '1.0', postVrs: 3, sinceLast: 'Better' });
    expect(fm?.postVrs).toBe(3);
    expect(fm?.sinceLast).toBe('Better');
  });

  it('legacy read path prints diagonal chart label via readFm -> fmPrintBlock', () => {
    const block = fmPrintBlock(
      readFm({
        modules: {
          fm: {
            version: '1.0',
            moVe: [{ segment: 'GE', movement: 'Squat', pair: 'Re-La' }],
          } as unknown as { version: string },
        },
      }),
    );
    expect(block?.moVe[0]).toContain('(Re-La)');
  });
});

describe('moVeRows & moVeSuggestions', () => {
  it('moVeRows returns only stored rows, never auto-pulling Card 1 movements', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      painProfile: { nrs: { current: 6 }, aggravating: ['Stairs'], easing: [] },
    };
    expect(moVeRows(p)).toEqual([]);
  });

  it('moVeSuggestions collects Card 1, Objective (painful/limited ROM, positive special test, positive neuro), and last visit; excludes negative tests and dedupes stored rows', () => {
    let p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      painProfile: { nrs: { current: 6 }, aggravating: ['Stairs'], easing: [] },
    };
    p.objective.rom = [
      { movement: 'Knee flexion', region: 'Knee', side: 'R', painful: true, unit: 'deg' },
      { movement: 'Knee extension', region: 'Knee', side: 'R', full: true, unit: 'deg' },
    ];
    p.objective.specialTests = [
      { test: 'McMurray', region: 'Knee', side: 'R', result: 'Positive' },
      { test: 'Lachman', region: 'Knee', side: 'R', result: 'Negative' },
    ];
    p.objective.neurodynamics = [{ name: 'SLR', side: 'R', value: 'Positive at 45°' }];

    const earlier = [
      {
        date: '2026-11-20',
        kind: 'assessment' as const,
        fm: { version: '1.0' as const, moVe: [{ segment: 'GE' as const, side: 'Right' as const, movement: 'Squat' }] },
      },
    ];

    const sug = moVeSuggestions(p, earlier);
    expect(sug).toEqual([
      { segment: 'GE', side: 'Right', movement: 'Stairs', source: 'card1' },
      { segment: 'GE', side: 'Right', movement: 'Knee flexion', source: 'objective' },
      { segment: 'GE', side: 'Right', movement: 'McMurray', source: 'objective' },
      { segment: 'GE', side: 'Right', movement: 'SLR', source: 'objective' },
      { segment: 'GE', side: 'Right', movement: 'Squat', source: 'lastVisit' },
    ]);

    // Adding Knee flexion removes it from suggestions
    p = withFm(p, addMoVe(readFm(p), { segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re' }));
    expect(moVeSuggestions(p, earlier).some((s) => s.movement === 'Knee flexion')).toBe(false);
  });

  it('a row taken under another region ("Hip — Flexion") is suggested by its bare name, on that region\'s segment', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
    p.objective.rom = [
      { movement: 'Hip — Flexion', side: 'R', painful: true, unit: 'deg' },
      { movement: 'Hip — Extension', region: 'Hip', side: 'R', painful: true, unit: 'deg' },
    ];
    p.objective.specialTests = [{ test: 'Hip — FABER', side: 'R', result: 'Positive' }];
    expect(moVeSuggestions(p).map((s) => `${s.segment} ${s.movement}`)).toEqual(['CX Flexion', 'CX Extension', 'CX FABER']);
  });

  it('offers painful resisted strength tests on the muscle\'s own segment, and every functional screen task but Gait', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
    p.objective.strength = [
      { muscle: 'Hip abductors', region: 'Knee', side: 'R', grade: '4', painful: true },
      { muscle: 'Quadriceps', region: 'Knee', side: 'R', grade: '4' }, // not painful: not offered
      { muscle: 'Shoulder — External rotators (cuff)', side: 'L', painful: true },
      { muscle: 'Invertors', region: 'Ankle / Foot', side: 'R', painful: true },
      { muscle: 'Wrist extensors', region: 'Elbow', side: 'R', painful: true },
      { muscle: 'Lower trapezius', region: 'Shoulder', side: 'R', painful: true },
    ];
    p.objective.functionalScreen = [
      { name: 'Single-leg squat quality', side: 'R', value: 'Poor' },
      { name: 'Hip — Squat / sit-to-stand quality', value: 'Fair' },
      { name: 'Gait', note: 'Antalgic' },
    ];
    expect(moVeSuggestions(p).map((s) => `${s.segment} ${s.side ?? '-'} ${s.movement}`)).toEqual([
      'CX Right Resisted Hip abductors',
      'HU Left Resisted External rotators (cuff)',
      'TA Right Resisted Invertors',
      'CA Right Resisted Wrist extensors',
      'SC Right Resisted Lower trapezius',
      'GE Right Single-leg squat',
      'CX - Squat / sit-to-stand',
    ]);
  });

  it('does not offer a test that is already in the table under another segment', () => {
    let p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['shoulder'], anatomicalRegion: 'Shoulder', side: 'Right' };
    p.objective.rom = [{ movement: 'Abduction', region: 'Shoulder', side: 'R', painful: true, unit: 'deg' }];
    expect(moVeSuggestions(p).map((s) => s.movement)).toEqual(['Abduction']);
    p = withFm(p, addMoVe(readFm(p), { segment: 'SC', side: 'Right', movement: 'abduction ' }));
    expect(moVeSuggestions(p)).toEqual([]);
    // The other side is still a different test.
    p.objective.rom = [{ movement: 'Abduction', region: 'Shoulder', side: 'L', painful: true, unit: 'deg' }];
    expect(moVeSuggestions(p).map((s) => `${s.side} ${s.movement}`)).toEqual(['Left Abduction']);
  });

  it('addMoVes, setMoVe, moVeChange, removeMoVe, setPostVrs, setSinceLast work cleanly', () => {
    let fm = addMoVes(undefined, [
      { segment: 'GE', side: 'Right', movement: 'Knee flexion' },
      { segment: 'GE', side: 'Right', movement: 'Squat' },
    ]);
    fm = setMoVe(fm, { segment: 'GE', side: 'Right', movement: 'Knee flexion' }, { plane: 'Re', pre: 6, post: 2 });
    expect(fm.moVe?.[0]).toEqual({ segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re', pre: 6, post: 2 });
    expect(moVeChange(fm.moVe![0])).toBe(-4);
    expect(moVeLine(fm.moVe![0])).toBe('GE R Knee flexion (Re): 6 → 2');

    fm = setPostVrs(fm, 2);
    fm = setSinceLast(fm, 'Better');
    expect(fm.postVrs).toBe(2);
    expect(fm.sinceLast).toBe('Better');

    fm = removeMoVe(fm, 'GE|Right|squat');
    expect(fm.moVe).toHaveLength(1);
  });
});

describe('suggestPlane (owner-approved plane table 2026-12-04)', () => {
  it('maps explicit segment + movement pairs and respects specific-before-generic order', () => {
    expect(suggestPlane('GE', 'Knee flexion')).toBe('Re');
    expect(suggestPlane('GE', 'Knee extension')).toBe('An');
    expect(suggestPlane('CX', 'Hip flexion')).toBe('An');
    expect(suggestPlane('HU', 'External rotation')).toBe('Er');
    expect(suggestPlane('HU', 'Internal rotation')).toBe('Ir');
    expect(suggestPlane('CU', 'Pronation')).toBe('Ir');
    expect(suggestPlane('CU', 'Supination')).toBe('Er');
    expect(suggestPlane('CA', 'Radial deviation')).toBe('La');
    expect(suggestPlane('CA', 'Ulnar deviation')).toBe('Me');
    expect(suggestPlane('TA', 'Plantarflexion')).toBe('Re');
    expect(suggestPlane('TA', 'Dorsiflexion')).toBe('An');
    expect(suggestPlane('TA', 'Inversion')).toBe('Ir');
    expect(suggestPlane('TA', 'Eversion')).toBe('Er');
    expect(suggestPlane('CL', 'Lateral flexion (R)')).toBe('La');
  });

  it('returns undefined for functional tests, spine rotation, and unlisted segments', () => {
    expect(suggestPlane('GE', 'Squat')).toBeUndefined();
    expect(suggestPlane('HU', 'Resisted Serratus anterior')).toBeUndefined();
    expect(suggestPlane('LU', 'Rotation (R)')).toBeUndefined();
    expect(suggestPlane('PE', 'Flexion')).toBeUndefined();
  });
});

describe('suggestPlane — shoulder functional tests and resisted strength (owner, 2026-12-04)', () => {
  it('maps horizontal adduction / abduction and hand behind back', () => {
    expect(suggestPlane('HU', 'Horizontal adduction')).toBe('Me');
    expect(suggestPlane('HU', 'Horizontal abduction')).toBe('La');
    expect(suggestPlane('HU', 'Behind back')).toBe('Ir');
    expect(suggestPlane('HU', 'Hand behind back')).toBe('Ir');
    expect(suggestPlane('SC', 'HBB')).toBe('Ir');
  });

  it('reads a resisted muscle as the movement it makes, by its segment\'s rule', () => {
    expect(suggestPlane('CX', 'Resisted Hip abductors')).toBe('La');
    expect(suggestPlane('CX', 'Resisted Hip adductors')).toBe('Me');
    expect(suggestPlane('CX', 'Resisted Hip extensors (glutes)')).toBe('Re');
    expect(suggestPlane('HU', 'Resisted External rotators (cuff)')).toBe('Er');
    expect(suggestPlane('HU', 'Resisted Internal rotators')).toBe('Ir');
    expect(suggestPlane('HU', 'Resisted Abductors (deltoid)')).toBe('La');
    expect(suggestPlane('HU', 'Resisted Flexors')).toBe('An');
    expect(suggestPlane('GE', 'Resisted Quadriceps')).toBe('An');
    expect(suggestPlane('GE', 'Resisted Hamstrings')).toBe('Re');
    expect(suggestPlane('TA', 'Resisted Dorsiflexors')).toBe('An');
    expect(suggestPlane('TA', 'Resisted Plantarflexors (gastroc/soleus)')).toBe('Re');
    expect(suggestPlane('TA', 'Resisted Calves')).toBe('Re');
    expect(suggestPlane('TA', 'Resisted Invertors')).toBe('Ir');
    expect(suggestPlane('TA', 'Resisted Evertors')).toBe('Er');
    expect(suggestPlane('CA', 'Resisted Wrist flexors')).toBe('An');
    expect(suggestPlane('CL', 'Resisted Deep neck flexors')).toBe('An');
    expect(suggestPlane('LU', 'Resisted Trunk extensors')).toBe('Re');
    expect(suggestPlane('SC', 'Resisted Serratus anterior')).toBeUndefined();
    expect(suggestPlane('HU', 'Resisted Supraspinatus')).toBe('La');
    expect(suggestPlane('SC', 'Resisted Supraspinatus')).toBe('La');
  });

  it('suggests spine planes for unrefined Head (CP) rows (C9)', () => {
    expect(suggestPlane('CP', 'Flexion')).toBe('An');
    expect(suggestPlane('CP', 'Extension')).toBe('Re');
    expect(suggestPlane('CP', 'Side flexion')).toBe('La');
    expect(suggestPlane('CP', 'Rotation')).toBeUndefined();
  });
});

describe('session response and pain reference', () => {
  it('maps Re-check\'s response to the session note\'s own field and back', () => {
    expect(RESPONSE_TO_SESSION).toEqual({ Better: 'eased', Same: 'unchanged', Worse: 'aggravated' });
    expect((['eased', 'unchanged', 'aggravated', null] as const).map((r) => responseFromSession(r))).toEqual(['Better', 'Same', 'Worse', undefined]);
  });
  it('reads the after score against today\'s pain, else the last recorded one with its date', () => {
    expect(painReference(5, { value: 7, date: '2026-11-18' })).toEqual({ value: 5 });
    expect(painReference(0)).toEqual({ value: 0 });
    expect(painReference(null, { value: 7, date: '2026-11-18' })).toEqual({ value: 7, date: '2026-11-18' });
    expect(painReference(undefined)).toBeUndefined();
  });
});

describe('FM Card 6 symptom tests & palpation summary (C10)', () => {
  it('round-trips symptomTests through cleanFm and prints in fmPrintBlock', () => {
    let fm = addSymptomTest(undefined, 'Deep breathing');
    fm = setSymptomTest(fm, 'Deep breathing', { pre: 6, post: 3 });
    expect(symptomTestChange(fm.symptomTests![0])).toBe(-3);
    const cleaned = cleanFm(fm);
    expect(cleaned?.symptomTests).toEqual([{ label: 'Deep breathing', pre: 6, post: 3 }]);
    expect(fmPrintBlock(cleaned)?.symptomTests).toEqual(['Deep breathing 6 → 3']);
    fm = removeSymptomTest(fm, 'Deep breathing');
    expect(fm.symptomTests).toBeUndefined();
  });

  it('suggests only testable Core non-mechanical triggers plus quick picks', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.painProfile = {
      nrs: { current: 5 },
      aggravating: [],
      easing: [],
      aggravatingNonMechanical: ['Deep breathing', 'After meals', 'Stress'],
    };
    const sug = symptomTestSuggestions(p);
    expect(sug).toContain('Deep breathing');
    expect(sug).not.toContain('After meals');
    expect(sug).not.toContain('Stress');
    expect(sug).toContain('Abdominal pressure');
    expect(sug).toContain('Swallowing');
    expect(sug).toContain('Bending forward');
  });

  it('summarises palpation re-check counts from treated cells', () => {
    expect(
      palpationRecheckSummary([
        { segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' },
        { segment: 'GE', side: 'Right', plane: 'Me', grade: '2', treated: true, post: '2' },
        { segment: 'CX', side: 'Right', plane: 'La', grade: '2+', treated: true },
      ])
    ).toEqual({ total: 3, regraded: 2, eased: 1 });
  });
});
