/**
 * Test library (spec section 7): display information for the battery tests. Behaviour (scoring, gates, reading
 * results) lives in measures.ts / gates.ts / readMeasure.ts; this file only says how a test is shown and run.
 * The how-to text is our own wording, written short and plain.
 */
import { MEASURES, measureDef, type MeasureDef, type MeasureOwner } from './measures';

export type Equipment = 'none' | 'tape' | 'stopwatch' | 'hhd' | 'gym' | 'timing_gates';

export const EQUIPMENT_LABELS: Record<Equipment, string> = {
  none: 'No equipment',
  tape: 'Tape measure',
  stopwatch: 'Stopwatch',
  hhd: 'Hand-held dynamometer',
  gym: 'Gym',
  timing_gates: 'Timing gates',
};

/** Battery groups, in display order (spec section 4). */
export const BATTERY_GROUPS = [
  'Mobility', 'Knee exam', 'Strength', 'Power & hops', 'Balance', 'Speed & agility', 'Fitness', 'Movement quality',
] as const;
export type BatteryGroup = (typeof BATTERY_GROUPS)[number];

export interface TestLibraryEntry {
  measureId: string;
  /** Short how-to (our own words), shown behind the (i) button. */
  howTo: string;
  group: BatteryGroup;
  equipment: Equipment[];
  /** Default number of trials per leg (bilateral tests). */
  trials: number;
  unit: string;
  /** Per-leg landing quality (Good / Fair / Poor + faults) is recorded. */
  landing: boolean;
  owner: MeasureOwner;
  /** Tools the physio can tag the result with (the first is the usual one). Empty: no tool field. */
  tools: string[];
  /** Strength / knee-exam tests that already have a card: shown as a read-only linked line, never copied. */
  linkedCard?: 'Strength' | 'Range of motion' | 'Swelling' | 'Special tests';
  /** The hop-style "uninvolved leg first, practice hop" guidance. */
  hop?: boolean;
  /**
   * Typical values from the literature, shown as a quiet "Typical: ..." line with the source (never coloured, never
   * a pass / fail). Only filled where the figure has been checked.
   */
  norms?: { text: string; source: string }[];
}

type Spec = Omit<TestLibraryEntry, 'measureId' | 'unit' | 'owner'>;
const base = (s: Partial<Spec> & Pick<Spec, 'howTo' | 'group'>): Spec => ({
  equipment: ['none'], trials: 1, landing: false, tools: [], ...s,
});

const SPECS: Record<string, Spec> = {
  // Linked to the cards that already exist (read-only lines).
  'knee.ext.pronehang': base({ group: 'Mobility', howTo: 'Lie face down with the shins off the bed end; measure the heel height difference between legs.', equipment: ['tape'], linkedCard: 'Range of motion' }),
  'knee.ext.rom': base({ group: 'Mobility', howTo: 'Straighten the knee as far as it goes and read the angle.', linkedCard: 'Range of motion' }),
  'knee.flex.rom': base({ group: 'Mobility', howTo: 'Bend the knee as far as it goes and read the angle.', linkedCard: 'Range of motion' }),
  'knee.quadlag': base({ group: 'Strength', howTo: 'Lying down, lift the straight leg: note how far short of full extension the knee stays.', linkedCard: 'Range of motion' }),
  'knee.effusion': base({ group: 'Mobility', howTo: 'Stroke fluid up the inner knee, then tap the outer side and watch for a bulge.', linkedCard: 'Swelling' }),
  'knee.lachman': base({ group: 'Knee exam', howTo: 'Knee slightly bent: draw the shin forward and grade the movement and the end feel.', linkedCard: 'Special tests' }),
  'knee.pivotshift': base({ group: 'Knee exam', howTo: 'From extension, take the knee into bend with a gentle inward twist and watch for a clunk or glide.', linkedCard: 'Special tests' }),
  'knee.givingway': base({ group: 'Knee exam', howTo: 'Ask how many times the knee has given way or buckled since the last visit. Type 0 for none.' }),
  'strength.quad': base({ group: 'Strength', howTo: 'Seated, knee at 90 degrees: push against the fixed device and record the best of three.', equipment: ['hhd'], trials: 3, linkedCard: 'Strength', tools: ['hhd', '1rm', 'isokinetic'] }),
  'strength.hamstring': base({ group: 'Strength', howTo: 'Same device and position for both legs: pull the heel back against it and record the best of three.', equipment: ['hhd'], trials: 3, linkedCard: 'Strength', tools: ['hhd', '1rm', 'isokinetic'] }),

  // Strength endurance (reps to the point form breaks down, or seconds held)
  'endurance.bridge': base({ group: 'Strength', howTo: 'One foot on a bench, other leg held straight: lift the hips and count clean reps until form goes.' }),
  'endurance.calfraise': base({ group: 'Strength', howTo: 'Stand on one leg with a light fingertip on a wall; rise to full height and count clean reps.' }),
  'endurance.sidebridge': base({ group: 'Strength', howTo: 'Lie on one side on the forearm with the body straight; time the hold until the hips drop.', equipment: ['stopwatch'], tools: ['stopwatch'] }),
  'endurance.slrise': base({ group: 'Strength', howTo: 'Stand up from a bench on one leg, no hands; count clean reps.', equipment: ['gym'] }),

  // Power and hops: practice hop first, uninvolved leg first, three trials
  'acl.hop.single': base({ group: 'Power & hops', howTo: 'Hop forward as far as you can on one leg and stick the landing. Distance is heel to heel.', equipment: ['tape'], trials: 3, landing: true, hop: true, tools: ['tape'] }),
  'acl.hop.triple': base({ group: 'Power & hops', howTo: 'Three hops in a row on one leg, landing the last one cleanly. Measure the total distance.', equipment: ['tape'], trials: 3, landing: true, hop: true, tools: ['tape'] }),
  'acl.hop.crossover': base({ group: 'Power & hops', howTo: 'Three hops on one leg, crossing a line on the floor each time; measure the total distance.', equipment: ['tape'], trials: 3, landing: true, hop: true, tools: ['tape'] }),
  'acl.hop.side': base({ group: 'Power & hops', howTo: 'Hop sideways and back over two lines 40 cm apart on one leg; count the clean hops in 30 seconds.', equipment: ['tape', 'stopwatch'], trials: 1, landing: true, hop: true }),

  // Balance and movement quality
  // Owner's physio to verify these typical figures against the paper before they are relied on.
  'balance.unipedal': base({
    group: 'Balance',
    howTo: 'Stand on one leg, arms across the chest; time how long you hold before the other foot touches down. Note whether eyes were open or closed and the surface (firm or foam): only like conditions are compared.',
    equipment: ['stopwatch'], trials: 2, tools: ['stopwatch'],
    norms: [{ text: 'ages 18–39: about 43 s eyes open, about 9 s eyes closed', source: 'Springer et al. 2007, J Geriatr Phys Ther' }],
  }),
  'balance.sebt': base({
    group: 'Balance',
    howTo: 'Stand on one leg in the middle of three lines: front, back-inner and back-outer. Reach the free foot as far as possible along each line, touching down lightly without taking weight, then return. Record each reach in cm; the leg score is the sum of the three. Optionally note leg length to see the score as a percent of it.',
    equipment: ['tape'], trials: 3, tools: ['tape'],
  }),
  'balance.vestibular': base({
    group: 'Balance',
    howTo: 'Stand on one leg with the hands on the waist. Turn the head side to side for 15 seconds, keeping time with a beat of 60 per minute, turning 70 to 90 degrees each way with the eyes following the head. Rest, then nod up and down the same way. Each item passes when the stance is held and the hands stay on the waist. After Cooper & Hughes.',
    equipment: ['stopwatch'],
  }),
  'movement.slsquat': base({ group: 'Movement quality', howTo: 'Squat on one leg a few times; rate the control of the knee, trunk and pelvis for each leg.', landing: true }),

  // Speed, agility and sport fitness
  'speed.sprint20': base({ group: 'Speed & agility', howTo: 'Sprint 20 metres from a standing start; record the time.', equipment: ['timing_gates', 'stopwatch'], tools: ['timing gates', 'stopwatch'] }),
  'speed.505': base({ group: 'Speed & agility', howTo: 'Sprint to a line 15 metres away, turn on one foot and sprint back 5 metres; time the last 10 metres.', equipment: ['timing_gates', 'stopwatch'], tools: ['timing gates', 'stopwatch'] }),
  'fitness.shuttle': base({ group: 'Fitness', howTo: 'Run a set shuttle course at full effort; record the finishing time.', equipment: ['stopwatch'], tools: ['stopwatch'] }),
  'fitness.ttest': base({ group: 'Fitness', howTo: 'Run, shuffle sideways and backpedal around four cones in a T shape; record the time.', equipment: ['stopwatch'], tools: ['stopwatch'] }),
  'fitness.run': base({ group: 'Fitness', howTo: 'Run continuously at an easy pace for the planned time; record the minutes completed.', equipment: ['stopwatch'] }),
};

/** Domain label per measure, derived from the catalogue where a test has no explicit group. */
function build(): TestLibraryEntry[] {
  const out: TestLibraryEntry[] = [];
  for (const def of MEASURES) {
    const s = SPECS[def.id];
    if (!s) continue; // questionnaires and non-battery measures are not tests
    out.push({ ...s, measureId: def.id, unit: def.unit, owner: def.owner });
  }
  return out;
}

export const TEST_LIBRARY: readonly TestLibraryEntry[] = build();
const BY_ID = new Map(TEST_LIBRARY.map((t) => [t.measureId, t]));

export function libraryEntry(measureId: string): TestLibraryEntry | undefined {
  return BY_ID.get(measureId);
}

/** Library name = the measure's name. */
export function testName(measureId: string): string {
  return measureDef(measureId)?.name ?? measureId;
}

export function measureOf(measureId: string): MeasureDef | undefined {
  return measureDef(measureId);
}

/** Tests that get their own battery row (everything not linked to an existing card). */
export function isRowTest(measureId: string): boolean {
  const e = BY_ID.get(measureId);
  return !!e && !e.linkedCard;
}

/** Simple search over name, group and equipment words. Linked-card tests are included (they add a linked line). */
export function searchLibrary(query: string, opts: { onlyRows?: boolean } = {}): TestLibraryEntry[] {
  const q = query.trim().toLowerCase();
  return TEST_LIBRARY.filter((t) => {
    if (opts.onlyRows && t.linkedCard) return false;
    if (!q) return true;
    const hay = `${testName(t.measureId)} ${t.group} ${t.equipment.map((e) => EQUIPMENT_LABELS[e]).join(' ')}`.toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}
