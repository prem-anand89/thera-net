// The dose a library exercise is saved with, as the assessment's exercise lines hold it (sets, reps, hold in seconds, and
// for Home exercises a daily / twice-a-day frequency). Used when a library exercise is picked in Intervention or Home exercises.
import type { Exercise } from '@/domain/hep';
import type { HepLineV14 } from './payload';

export interface LibraryDose {
  sets?: number;
  reps?: number;
  hold?: number;
  frequency?: NonNullable<HepLineV14['frequency']>;
}

type DoseSource = Pick<Exercise, 'doseType' | 'defaultSets' | 'defaultReps' | 'defaultHoldSeconds' | 'defaultDurationSeconds' | 'defaultSessionsPerDay'>;

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Reps exercise: sets and reps. Hold exercise: sets, reps and the hold. Timed exercise: sets and the duration as the hold. */
export function libraryDoseFor(ex: Partial<DoseSource>): LibraryDose {
  const out: LibraryDose = {};
  if (positive(ex.defaultSets)) out.sets = ex.defaultSets;
  if (ex.doseType === 'timed') {
    if (positive(ex.defaultDurationSeconds)) out.hold = ex.defaultDurationSeconds;
  } else {
    if (positive(ex.defaultReps)) out.reps = ex.defaultReps;
    if (ex.doseType === 'hold' && positive(ex.defaultHoldSeconds)) out.hold = ex.defaultHoldSeconds;
  }
  if (ex.defaultSessionsPerDay === 1) out.frequency = 'Daily';
  else if (ex.defaultSessionsPerDay === 2) out.frequency = '2x/day';
  return out;
}

/** Only the doses the line has not got yet, so a number the therapist already typed is never replaced. */
export function fillEmptyDose<T extends { sets?: number; reps?: number; hold?: number; frequency?: HepLineV14['frequency'] }>(
  line: T,
  dose: LibraryDose,
  opts: { frequency?: boolean } = {},
): Partial<T> {
  const patch: Partial<T> = {};
  if (line.sets === undefined && dose.sets !== undefined) patch.sets = dose.sets;
  if (line.reps === undefined && dose.reps !== undefined) patch.reps = dose.reps;
  if (line.hold === undefined && dose.hold !== undefined) patch.hold = dose.hold;
  if (opts.frequency && line.frequency === undefined && dose.frequency !== undefined) patch.frequency = dose.frequency;
  return patch;
}
