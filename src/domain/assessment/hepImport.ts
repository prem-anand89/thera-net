// Bring the patient's current home exercise program into the assessment's "Home exercises" lines.
// Pure: no reading or writing of the program itself; the program is not changed.
import type { DoseFields, Exercise, ExercisePhase, ProgramItem } from '@/domain/hep';
import { normalizeExerciseName } from './exerciseName';
import { libraryDoseFor } from './libraryDose';
import type { ExerciseLineV14, HepLineV14 } from './payload';

/** The part of a program or template item an assessment line is made from. */
export type ProgramLineSource = DoseFields & Pick<ProgramItem, 'title' | 'sourceExerciseId'> & { specialInstructions?: string };

const FREQUENCY: Partial<Record<number, NonNullable<HepLineV14['frequency']>>> = { 1: 'Daily', 2: '2x/day' };

/** One program item as an assessment line. Three sessions a day has no matching option, so frequency is left empty. */
export function hepLineFromProgramItem(item: ProgramLineSource): HepLineV14 {
  const line: HepLineV14 = { name: item.title.trim() };
  if (item.sourceExerciseId) line.exerciseId = item.sourceExerciseId;
  if (item.sets > 0) line.sets = item.sets;
  if (item.reps != null && item.reps > 0) line.reps = item.reps;
  const hold = item.doseType === 'timed' ? item.durationSeconds : item.holdSeconds;
  if (hold != null && hold > 0) line.hold = hold;
  const freq = FREQUENCY[item.sessionsPerDay];
  if (freq) line.frequency = freq;
  const cue = (item.specialInstructions ?? '').trim();
  if (cue) line.cue = cue;
  return line;
}

/** The Intervention treatment an imported exercise is filed under, from its library phase. */
export const TREATMENT_FOR_PHASE: Readonly<Record<ExercisePhase, string>> = {
  warm_up: 'ROM exercises',
  mobility: 'ROM exercises',
  stretching: 'Stretching',
  activation: 'Motor control/stabilization',
  strengthening: 'Strengthening (general)',
  balance: 'Proprioception/balance training',
  functional: 'Strengthening (general)',
  cool_down: 'ROM exercises',
  other: 'Strengthening (general)',
};

export interface ImportedExerciseLine {
  /** Treatment the line goes under. */
  type: string;
  line: ExerciseLineV14;
}

/** A program or template item as an Intervention exercise line. Program items are already the patient's home exercises, so `marked` sets the home mark. */
export function exerciseLineFromItem(
  item: ProgramLineSource & { phase: ExercisePhase },
  marked: boolean,
): ImportedExerciseLine | null {
  const h = hepLineFromProgramItem(item);
  if (!h.name) return null;
  const line: ExerciseLineV14 = { name: h.name };
  if (h.exerciseId) line.exerciseId = h.exerciseId;
  if (h.sets !== undefined) line.sets = h.sets;
  if (h.reps !== undefined) line.reps = h.reps;
  if (h.hold !== undefined) line.hold = h.hold;
  if (marked) line.home = { ...(h.frequency ? { frequency: h.frequency } : {}), ...(h.cue ? { cue: h.cue } : {}) };
  return { type: TREATMENT_FOR_PHASE[item.phase] ?? 'Strengthening (general)', line };
}

/** A clinic library exercise as an unmarked Intervention exercise line with its saved default dose. */
export function exerciseLineFromLibrary(ex: Exercise): ImportedExerciseLine | null {
  const name = ex.title.trim();
  if (!name) return null;
  const d = libraryDoseFor(ex);
  const line: ExerciseLineV14 = {
    name,
    exerciseId: ex.id,
    ...(d.sets !== undefined ? { sets: d.sets } : {}),
    ...(d.reps !== undefined ? { reps: d.reps } : {}),
    ...(d.hold !== undefined ? { hold: d.hold } : {}),
  };
  return { type: TREATMENT_FOR_PHASE[ex.phase] ?? 'Strengthening (general)', line };
}

/** Everything in the note's exercise lines, to tell which imported exercises are already listed. */
export function listedExerciseKeys(exercises: readonly ExerciseLineV14[]): { ids: Set<string>; names: Set<string> } {
  return {
    ids: new Set(exercises.map((l) => l.exerciseId).filter(Boolean) as string[]),
    names: new Set(exercises.map((l) => normalizeExerciseName(l.name)).filter(Boolean)),
  };
}
