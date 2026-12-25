import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../catalogs';
import { intakeSignals } from '../hints';
import { isPostureObservation, wastingOutsideComplaint } from '../objectiveFindings';
import type { AssessmentPayloadV14, ObjectiveV14, PostureV14 } from '../payload';
import {
  impressionObservedLine,
  locatedObservationFold,
  locatedObservationPrint,
  locatedPalpationFold,
  locatedPalpationPrint,
  posturePrintSentences,
} from './located';
import { findingsSummary, objectiveSentence } from './objective';

const mk = (objective: ObjectiveV14, region: AssessmentPayloadV14['chiefComplaint']['anatomicalRegion'] = 'Knee') => {
  const p = emptyPayloadV14('enr-1');
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: region };
  p.objective = objective;
  return p;
};
const bulk = (site: string, side: 'R' | 'L' | 'Both', grade: string, region: 'Wrist / Hand' | 'Shoulder' = 'Shoulder') => ({
  finding: 'Muscle bulk',
  grade,
  where: { region, side, site },
});

describe('old notes (no where) print as before', () => {
  it('legacy entries go through the old words', () => {
    const obj: ObjectiveV14 = {
      observation: [
        { finding: 'Joint effusion', grade: 'Moderate' },
        { finding: 'Muscle bulk', grade: 'Mild atrophy' },
      ],
      palpation: [{ finding: 'Tenderness', grade: 'Localised', site: ['Joint line'] }],
    };
    expect(findingsSummary(obj)).toEqual([
      'moderate effusion',
      'mild atrophy',
      'localised tenderness — joint line',
    ]);
    expect(locatedObservationPrint(obj)).toEqual([]);
    expect(objectiveSentence(mk(obj), 'fold')).toBe(
      'Observed: moderate effusion, mild atrophy and localised tenderness — joint line.'
    );
  });

  it('diffuse tenderness without a place prints "Diffuse tenderness"', () => {
    const obj: ObjectiveV14 = { palpation: [{ finding: 'Tenderness', grade: 'Diffuse' }] };
    expect(findingsSummary(obj)).toEqual(['diffuse tenderness']);
  });

  it('diffuse tenderness at a place', () => {
    const obj: ObjectiveV14 = {
      palpation: [{ finding: 'Tenderness', grade: 'Diffuse', where: { region: 'Knee', side: 'R' } }],
    };
    expect(locatedPalpationPrint(obj)).toEqual(['Diffuse tenderness R knee']);
    expect(locatedPalpationFold(obj)).toEqual(['R knee diffuse tenderness']);
  });
});

describe('located entries', () => {
  it('orders worst grade first, then side, then catalog order', () => {
    const obj: ObjectiveV14 = {
      observation: [
        bulk('triceps', 'R', 'Mild atrophy'),
        bulk('deltoid', 'L', 'Mild atrophy'),
        bulk('deltoid', 'R', 'Mild atrophy'),
        bulk('biceps', 'R', 'Marked atrophy'),
      ],
    };
    expect(locatedObservationPrint(obj)).toEqual([
      'Atrophy: R biceps (marked); R deltoid, R triceps, L deltoid (mild)',
    ]);
  });

  it('orders tenderness grade IV before I', () => {
    const obj: ObjectiveV14 = {
      palpation: [
        { finding: 'Tenderness', severity: 'I', where: { region: 'Knee', side: 'R', site: 'Pes anserine' } },
        { finding: 'Tenderness', severity: 'IV', where: { region: 'Knee', side: 'R', site: 'Joint line' } },
      ],
    };
    expect(locatedPalpationPrint(obj)).toEqual([
      'Tenderness: R Joint line (grade IV), R Pes anserine (grade I)',
    ]);
  });

  it('fold: no grades, mixed sides spelled out', () => {
    const obj: ObjectiveV14 = {
      observation: [bulk('thenar eminence', 'R', 'Marked atrophy', 'Wrist / Hand'), bulk('deltoid', 'L', 'Mild atrophy')],
    };
    expect(locatedObservationFold(obj)).toEqual(['atrophy R thenar, L deltoid']);
  });

  it('fold: a shared side is said once and a finding is capped at 3 places', () => {
    const obj: ObjectiveV14 = {
      observation: ['deltoid', 'biceps', 'triceps', 'supraspinatus', 'infraspinatus'].map((m) =>
        bulk(m, 'R', 'Mild atrophy')
      ),
    };
    expect(locatedObservationFold(obj)).toEqual(['atrophy R deltoid, supraspinatus, infraspinatus, +2 more']);
  });

  it('the same muscle with and without a side is said once; another grade or site is kept', () => {
    const noSide = (site: string, grade: string) => ({ finding: 'Muscle bulk', grade, where: { region: 'Shoulder' as const, site } });
    const obj: ObjectiveV14 = { observation: [bulk('upper trapezius', 'R', 'Mild atrophy'), noSide('upper trapezius', 'Mild atrophy'), noSide('deltoid', 'Mild atrophy')] };
    expect(locatedObservationPrint(obj)).toEqual(['Atrophy: R upper trapezius, deltoid (mild)']);
    expect(locatedObservationPrint({ observation: [bulk('upper trapezius', 'R', 'Mild atrophy'), noSide('upper trapezius', 'Marked atrophy')] })).toEqual([
      'Atrophy: upper trapezius (marked); R upper trapezius (mild)',
    ]);
  });

  it('print: both sides say "bilateral"', () => {
    const obj: ObjectiveV14 = { observation: [bulk('deltoid', 'Both', 'Mild atrophy')] };
    expect(locatedObservationPrint(obj)).toEqual(['Atrophy: bilateral deltoid (mild)']);
  });

  it('an "Other…" entry prints as typed, last in its row, with the side', () => {
    const obj: ObjectiveV14 = {
      observation: [
        { finding: 'Skin tight', other: true, where: { side: 'L' } },
        { finding: 'Joint effusion', grade: 'Mild', where: { region: 'Knee', side: 'R' } },
      ],
    };
    expect(locatedObservationPrint(obj)).toEqual(['Effusion R knee (mild)', 'L Skin tight']);
  });

  it('several entries of one finding at different places print under one heading', () => {
    const obj: ObjectiveV14 = {
      palpation: [
        { finding: 'Trigger points', where: { region: 'Shoulder', side: 'R' , site: 'infraspinatus' } },
        { finding: 'Trigger points', where: { region: 'Shoulder', side: 'R', site: 'deltoid' } },
      ],
    };
    expect(locatedPalpationPrint(obj)).toEqual(['Trigger points: R deltoid, R infraspinatus']);
  });
});

describe('"Other…" is not posture', () => {
  it('a typed or located observation is never read as posture', () => {
    expect(isPostureObservation({ finding: 'Something typed', other: true })).toBe(false);
    expect(isPostureObservation({ finding: 'Deformity', where: { site: 'Dinner fork' } })).toBe(false);
    expect(isPostureObservation({ finding: 'Something typed' })).toBe(true);
    expect(isPostureObservation({ finding: 'Torticollis' })).toBe(true);
    expect(isPostureObservation({ finding: 'Dinner fork (Colles)', grade: 'x' })).toBe(true);
  });
});

describe('posture sentences', () => {
  const sentences = (p: PostureV14) => posturePrintSentences(p).join('. ');
  it('normal alone', () => {
    expect(sentences({ normal: true })).toBe('Within normal limits');
    expect(sentences({ normal: true, seen: 'Sitting' })).toBe('Sitting: within normal limits');
  });
  it('normal with findings says "except"', () => {
    expect(sentences({ normal: true, findings: [{ item: 'Forward head' }] })).toBe(
      'Within normal limits except forward head'
    );
  });
  it('findings with side and sub-choice', () => {
    expect(
      sentences({
        findings: [
          { item: 'Pelvic obliquity', sub: 'R high' },
          { item: 'Shoulder elevated', side: 'L' },
        ],
      })
    ).toBe('Pelvic obliquity (R high), L shoulder elevated');
  });
  it('leg length difference to one decimal, or the short side alone', () => {
    expect(sentences({ measures: { legTrue: { R: 82.1, L: 83.3 } } })).toBe('Leg length: R shorter by 1.2 cm');
    expect(sentences({ measures: { legTrue: { R: 84, L: 83.5 } } })).toBe('Leg length: L shorter by 0.5 cm');
    expect(sentences({ measures: { legShortSide: 'R' } })).toBe('Leg length: R leg shorter');
  });
  it('empty posture says nothing', () => {
    expect(posturePrintSentences({ seen: 'Standing' })).toEqual([]);
    expect(posturePrintSentences(undefined)).toEqual([]);
  });
});

describe('impression observed line and neuro helper', () => {
  const withWasting = (): AssessmentPayloadV14 =>
    mk(
      {
        observation: [
          bulk('deltoid', 'R', 'Mild atrophy'),
          bulk('upper trapezius', 'R', 'Mild atrophy'),
          bulk('thenar eminence', 'R', 'Mild atrophy', 'Wrist / Hand'),
          { finding: 'Torticollis' },
        ],
        posture: { findings: [{ item: 'Forward head' }] },
      },
      'Wrist / Hand'
    );
  it('lists wasting outside the complaint region and old posture, but posture only when relevant', () => {
    const p = withWasting();
    expect(wastingOutsideComplaint(p)).toEqual([
      { region: 'Shoulder', site: 'deltoid', side: 'R' },
      { region: 'Shoulder', site: 'upper trapezius', side: 'R' },
    ]);
    expect(impressionObservedLine(p, '')).toBe(
      'Torticollis · wasting outside complaint region (R deltoid, upper trapezius)'
    );
    p.objective.posture = { ...p.objective.posture, relevant: true };
    expect(impressionObservedLine(p, 'gait: antalgic')).toBe(
      'Torticollis, forward head · wasting outside complaint region (R deltoid, upper trapezius) · gait: antalgic'
    );
  });
  it('a secondary complaint region is not outside', () => {
    const p = withWasting();
    p.chiefComplaint.secondaryComplaints = [{ id: 's', region: 'Shoulder' }];
    expect(wastingOutsideComplaint(p)).toEqual([]);
  });
  it('hypertrophy and unlocated bulk are not neuro hints', () => {
    const p = mk({
      observation: [bulk('deltoid', 'R', 'Hypertrophy'), { finding: 'Muscle bulk', grade: 'Mild atrophy' }],
    });
    expect(wastingOutsideComplaint(p)).toEqual([]);
  });
});

describe('hints.ts adherentScar with several entries', () => {
  it('still finds an adherent scar among located entries', () => {
    const p = mk({
      observation: [
        { finding: 'Scarring', grade: 'Mobile', where: { region: 'Knee', side: 'R', site: 'medial' } },
        { finding: 'Scarring', grade: 'Adherent / Tethered', where: { region: 'Knee', side: 'R', site: 'lateral' } },
      ],
    });
    p.chiefComplaint.onset = 'Post-Surgical';
    expect(intakeSignals(p).adherentScar).toBe(true);
  });
});

describe('deformity with a digit, degrees and type', () => {
  it('prints the finger, the degrees and fixed or correctable', () => {
    const p = mk(
      {
        observation: [
          { finding: 'Deformity', grade: 'Fixed', where: { region: 'Wrist / Hand', side: 'R', site: 'Swan neck', digit: 'Index finger' } },
          { finding: 'Deformity', where: { region: 'Knee', side: 'L', site: 'Fixed flexion deformity', degrees: 12 } },
        ],
      },
      'Wrist / Hand'
    );
    const text = locatedObservationPrint(p.objective).join(' ');
    expect(text).toContain('Swan-neck deformity R index finger (fixed)');
    expect(text).toContain('Fixed flexion deformity L knee 12°');
  });
});
