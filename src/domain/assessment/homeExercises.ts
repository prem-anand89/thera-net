// The exercises that are for the patient's home program, read from one place. A therapist marks an Intervention exercise
// line "Add to HEP" (`line.home`); older notes, and exercises typed straight into Home exercises, are in `hep.exercises`.
// This merges both, once per exercise, so the Visit Summary, the print and the program sheet never list one twice.
import type { AssessmentPayloadV14, ExerciseLineV14, HepLineV14 } from './payload';
import { normalizeExerciseName } from './exerciseName';
import { exerciseLines } from './treatmentDose';

/** An Intervention exercise line marked for HEP, as a home program line. */
export function hepLineFromExercise(line: ExerciseLineV14): HepLineV14 {
  const home = line.home ?? {};
  const out: HepLineV14 = { name: line.name.trim() };
  if (line.exerciseId) out.exerciseId = line.exerciseId;
  if (line.sets !== undefined) out.sets = line.sets;
  if (line.reps !== undefined) out.reps = line.reps;
  if (line.hold !== undefined) out.hold = line.hold;
  if (line.load?.trim()) out.load = line.load.trim();
  if (home.frequency) out.frequency = home.frequency;
  if (home.cue?.trim()) out.cue = home.cue.trim();
  if (home.progression?.trim()) out.progression = home.progression.trim();
  if (home.teachBack) out.teachBack = home.teachBack;
  return out;
}

/** How much of the line is filled in; the fuller of two copies of one exercise wins. */
function filled(l: HepLineV14): number {
  return [l.sets, l.reps, l.hold, l.load?.trim(), l.frequency, l.cue?.trim(), l.progression?.trim(), l.teachBack].filter(
    (v) => v !== undefined && v !== '',
  ).length;
}

/** The Intervention exercise lines marked for HEP, in note order (older single-exercise notes included). */
export function markedExerciseLines(p: Pick<AssessmentPayloadV14, 'treatment'>): ExerciseLineV14[] {
  return (p.treatment?.interventionDosage ?? [])
    .filter((d) => d.category === 'Therapeutic exercise')
    .flatMap((d) => exerciseLines(d))
    .filter((l) => l.name.trim() && l.home);
}

/**
 * Every home exercise on the note: marked Intervention lines first, then lines typed into Home exercises on older
 * notes. The same exercise (same library id, or same name) is listed once; of two copies the fuller one is kept, and
 * on a tie the Intervention line.
 */
export function homeExercises(p: Pick<AssessmentPayloadV14, 'treatment' | 'hep'>): HepLineV14[] {
  const candidates: HepLineV14[] = [
    ...markedExerciseLines(p).map(hepLineFromExercise),
    ...(p.hep?.exercises ?? []).filter((l) => l.name.trim()),
  ];
  const out: HepLineV14[] = [];
  const byKey = new Map<string, number>();
  for (const line of candidates) {
    const keys = [line.exerciseId ? `id:${line.exerciseId}` : '', `name:${normalizeExerciseName(line.name)}`].filter(Boolean);
    const at = keys.map((k) => byKey.get(k)).find((i) => i !== undefined);
    if (at === undefined) {
      keys.forEach((k) => byKey.set(k, out.length));
      out.push(line);
      continue;
    }
    if (filled(line) > filled(out[at])) out[at] = { ...line, ...(out[at].exerciseId && !line.exerciseId ? { exerciseId: out[at].exerciseId } : {}) };
    else if (!out[at].exerciseId && line.exerciseId) out[at] = { ...out[at], exerciseId: line.exerciseId };
    keys.forEach((k) => byKey.set(k, at));
  }
  return out;
}
