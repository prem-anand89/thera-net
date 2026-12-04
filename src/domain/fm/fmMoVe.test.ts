import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { addMoVe, addMoVes, moVeChange, moVeRows, moVeSuggestions, removeMoVe, setMoVe, setPostVrs, setSinceLast } from './fmMoVe';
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
      { name: 'McMurray', region: 'Knee', side: 'R', result: 'Positive' },
      { name: 'Lachman', region: 'Knee', side: 'R', result: 'Negative' },
    ];
    p.objective.neurodynamics = [{ name: 'SLR', region: 'Lumbar Spine', side: 'R', value: 'Positive at 45°' }];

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
      { segment: 'LU', side: 'Right', movement: 'SLR', source: 'objective' },
      { segment: 'GE', side: 'Right', movement: 'Squat', source: 'lastVisit' },
    ]);

    // Adding Knee flexion removes it from suggestions
    p = withFm(p, addMoVe(readFm(p), { segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re' }));
    expect(moVeSuggestions(p, earlier).some((s) => s.movement === 'Knee flexion')).toBe(false);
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
    expect(suggestPlane('LU', 'Rotation (R)')).toBeUndefined();
    expect(suggestPlane('PE', 'Flexion')).toBeUndefined();
  });
});
