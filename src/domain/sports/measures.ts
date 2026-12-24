/**
 * Stable measure ids (spec section 4 and 7). Gates, trends, pins, baseline and reports all
 * refer to a measure by one of these ids, never by a display name.
 */

export type MeasureDomain =
  | 'vitals'
  | 'mobility'
  | 'strength'
  | 'endurance'
  | 'power'
  | 'balance'
  | 'speed'
  | 'fitness'
  | 'movement'
  | 'readiness'
  | 'knee_exam';

export type MeasureScoring = 'lsi' | 'absolute' | 'ratio' | 'passFail' | 'grade' | 'time' | 'score';
export type MeasureOwner = 'physio' | 'sc' | 'either';

export interface MeasureDef {
  id: string;
  name: string;
  domain: MeasureDomain;
  /** 'cm', 'deg', 'N', 'reps', 's', 'points', 'grade' ... */
  unit: string;
  scoring: MeasureScoring;
  /** 'bilateral' has R and L values; 'single' has one value. */
  sides: 'bilateral' | 'single';
  /** Bigger is better (true) or smaller is better (false); drives amber / red wording. */
  higherIsBetter: boolean;
  owner: MeasureOwner;
  /**
   * Which number of a leg's trials is compared in an LSI: the 'mean' of the trials (hops, endurance, balance) or the
   * best trial, 'peak' (strength, matching the Strength card). Single source; everything that builds an LSI reads it.
   */
  lsiBasis: 'peak' | 'mean';
}

function m(
  id: string, name: string, domain: MeasureDomain, unit: string, scoring: MeasureScoring,
  sides: 'bilateral' | 'single', higherIsBetter = true, owner: MeasureOwner = 'physio',
): MeasureDef {
  return { id, name, domain, unit, scoring, sides, higherIsBetter, owner, lsiBasis: id.startsWith('strength.') ? 'peak' : 'mean' };
}

export const MEASURES: readonly MeasureDef[] = [
  // Knee exam
  m('knee.ext.pronehang', 'Knee extension (prone hang)', 'mobility', 'cm', 'absolute', 'bilateral', false),
  m('knee.ext.rom', 'Knee extension range', 'mobility', 'deg', 'absolute', 'bilateral'),
  m('knee.flex.rom', 'Knee flexion range', 'mobility', 'deg', 'absolute', 'bilateral'),
  m('knee.effusion', 'Knee effusion (sweep test)', 'knee_exam', 'grade', 'grade', 'single', false),
  m('knee.quadlag', 'Quad lag', 'knee_exam', 'deg', 'absolute', 'bilateral', false),
  m('knee.lachman', "Lachman's", 'knee_exam', 'grade', 'grade', 'bilateral', false),
  m('knee.pivotshift', 'Pivot shift', 'knee_exam', 'grade', 'grade', 'bilateral', false),
  m('knee.pain', 'Knee pain', 'knee_exam', '/10', 'absolute', 'single', false),
  m('knee.givingway', 'Giving-way episodes', 'knee_exam', 'episodes', 'absolute', 'single', false),
  // Strength
  m('strength.quad', 'Quadriceps strength', 'strength', 'N', 'lsi', 'bilateral'),
  m('strength.hamstring', 'Hamstring strength', 'strength', 'N', 'lsi', 'bilateral'),
  // Strength endurance
  m('endurance.bridge', 'Single-leg bridge', 'endurance', 'reps', 'lsi', 'bilateral'),
  m('endurance.calfraise', 'Single-leg calf raise', 'endurance', 'reps', 'lsi', 'bilateral'),
  m('endurance.sidebridge', 'Side bridge', 'endurance', 's', 'lsi', 'bilateral'),
  m('endurance.slrise', 'Single-leg rise', 'endurance', 'reps', 'lsi', 'bilateral'),
  // Power and hops
  m('acl.hop.single', 'Single hop for distance', 'power', 'cm', 'lsi', 'bilateral'),
  m('acl.hop.triple', 'Triple hop for distance', 'power', 'cm', 'lsi', 'bilateral'),
  m('acl.hop.crossover', 'Triple crossover hop', 'power', 'cm', 'lsi', 'bilateral'),
  m('acl.hop.side', 'Side hop', 'power', 'reps', 'lsi', 'bilateral'),
  // Balance and movement quality
  m('balance.unipedal', 'Unipedal stance', 'balance', 's', 'lsi', 'bilateral'),
  m('balance.sebt', 'Star excursion balance (SEBT)', 'balance', 'cm', 'lsi', 'bilateral'),
  m('balance.vestibular', 'Single-leg stance with head turns', 'balance', 'pass/fail', 'passFail', 'bilateral'),
  m('movement.slsquat', 'Single-leg squat rating', 'movement', 'rating', 'grade', 'bilateral'),
  // Speed, fitness
  m('speed.sprint20', '20 m sprint', 'speed', 's', 'time', 'single', false, 'either'),
  m('speed.505', '5-0-5 agility', 'speed', 's', 'time', 'single', false, 'either'),
  m('fitness.shuttle', 'Shuttle run', 'fitness', 's', 'time', 'single', false, 'either'),
  m('fitness.ttest', 'T-test', 'fitness', 's', 'time', 'single', false, 'either'),
  m('fitness.run', 'Continuous run', 'fitness', 'min', 'passFail', 'single', true, 'either'),
  // Readiness questionnaires
  m('acl.rsi', 'ACL-RSI', 'readiness', 'points', 'score', 'single'),
  m('tsk11', 'TSK-11', 'readiness', 'points', 'score', 'single', false),
  m('koos', 'KOOS', 'readiness', 'points', 'score', 'single'),
  m('ikdc', 'IKDC subjective', 'readiness', 'points', 'score', 'single'),
];

const BY_ID = new Map(MEASURES.map((d) => [d.id, d]));

export function measureDef(id: string): MeasureDef | undefined {
  return BY_ID.get(id);
}

/** True when the id is a strength measure (HHD / dynamometer rows, per-kg rule applies). */
export function isStrengthMeasure(id: string): boolean {
  return id.startsWith('strength.');
}

/** The basis an LSI compares for this measure ('mean' for an unknown id). */
export function lsiBasisOf(id: string): 'peak' | 'mean' {
  return BY_ID.get(id)?.lsiBasis ?? 'mean';
}
