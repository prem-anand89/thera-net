// Bring the patient's current home exercise program into the assessment's "Home exercises" lines.
// Pure: no reading or writing of the program itself; the program is not changed.
import type { ProgramItem } from '@/domain/hep';
import type { HepLineV14 } from './payload';
import { normalizeExerciseName } from './patientSummary';

const FREQUENCY: Partial<Record<number, NonNullable<HepLineV14['frequency']>>> = { 1: 'Daily', 2: '2x/day' };

/** One program item as an assessment line. Three sessions a day has no matching option, so frequency is left empty. */
export function hepLineFromProgramItem(item: ProgramItem): HepLineV14 {
  const line: HepLineV14 = { name: item.title.trim() };
  if (item.sourceExerciseId) line.exerciseId = item.sourceExerciseId;
  if (item.sets > 0) line.sets = item.sets;
  if (item.reps != null && item.reps > 0) line.reps = item.reps;
  const hold = item.doseType === 'timed' ? item.durationSeconds : item.holdSeconds;
  if (hold != null && hold > 0) line.hold = hold;
  const freq = FREQUENCY[item.sessionsPerDay];
  if (freq) line.frequency = freq;
  const cue = item.specialInstructions.trim();
  if (cue) line.cue = cue;
  return line;
}

export interface HepImportResult {
  lines: HepLineV14[];
  added: number;
  /** Items already in the assessment (same library exercise, or same name). */
  skipped: number;
}

/**
 * The assessment's lines with the program's current exercises added after them. Removed items are left out, and an
 * exercise already listed (same library id or the same name) is not added again; existing lines are never changed.
 * A blank placeholder line (the empty row the editor opens with) is dropped when something is added.
 */
export function importProgramItems(items: readonly ProgramItem[], existing: readonly HepLineV14[]): HepImportResult {
  const current = existing.filter((l) => l.name.trim() !== '' || l.exerciseId);
  const ids = new Set(current.map((l) => l.exerciseId).filter(Boolean) as string[]);
  const names = new Set(current.map((l) => normalizeExerciseName(l.name)));
  const added: HepLineV14[] = [];
  let skipped = 0;
  for (const it of [...items].filter((i) => i.removedOn == null).sort((a, b) => a.sortOrder - b.sortOrder)) {
    const line = hepLineFromProgramItem(it);
    if (!line.name) continue;
    const key = normalizeExerciseName(line.name);
    if ((line.exerciseId && ids.has(line.exerciseId)) || names.has(key)) {
      skipped += 1;
      continue;
    }
    if (line.exerciseId) ids.add(line.exerciseId);
    names.add(key);
    added.push(line);
  }
  return { lines: added.length > 0 ? [...current, ...added] : [...existing], added: added.length, skipped };
}
