// Assessment "Home exercises" lines -> home program items. A line becomes an item only when it is a library exercise
// (its `exerciseId`, or an exact typed name, the same rule the Visit Summary uses for pictures); the library supplies the
// instructions, pictures and phase, and the line's own dose and cue replace the library defaults. Other lines are
// returned as `unmatched` for the therapist to add to the library or leave out.
import {
  matchLibraryExercise,
  normalizeExerciseName,
} from '@/domain/assessment/patientSummary';
import type { HepLineV14 } from '@/domain/assessment/payload';
import type { Exercise, SessionsPerDay } from '@/domain/hep';
import { exerciseToItem } from '@/features/hep/hepItems';
import type { HepItemInput } from '@/services/hepService';

export interface HepLineMapping {
  items: HepItemInput[];
  /** Typed lines with no library exercise. */
  unmatched: HepLineV14[];
  /** Normalized line name -> library exercise id, for lines that matched; saved back on the line when it can be. */
  linked: Record<string, string>;
}

const FREQUENCY_SESSIONS: Partial<Record<NonNullable<HepLineV14['frequency']>, SessionsPerDay>> = { Daily: 1, '2x/day': 2 };
const FREQUENCY_NOTE: Partial<Record<NonNullable<HepLineV14['frequency']>, string>> = { EOD: 'Every other day', PRN: 'As needed' };

/** The library item with the line's dose and cue laid over it. */
export function itemFromLine(line: HepLineV14, lib: Exercise): HepItemInput {
  const item = exerciseToItem(lib);
  const hasReps = !!line.reps && line.reps > 0;
  const hasHold = !!line.hold && line.hold > 0;
  if (hasReps || hasHold || line.sets) {
    if (line.sets && line.sets > 0) item.sets = line.sets;
    if (hasReps && hasHold) {
      item.doseType = 'hold';
      item.reps = line.reps ?? null;
      item.holdSeconds = line.hold ?? null;
      item.durationSeconds = null;
    } else if (hasHold) {
      item.doseType = 'timed';
      item.reps = null;
      item.holdSeconds = null;
      item.durationSeconds = line.hold ?? null;
    } else if (hasReps) {
      item.doseType = 'reps';
      item.reps = line.reps ?? null;
      item.holdSeconds = null;
      item.durationSeconds = null;
    }
  }
  const sessions = line.frequency ? FREQUENCY_SESSIONS[line.frequency] : undefined;
  if (sessions) item.sessionsPerDay = sessions;
  const notes = [line.cue?.trim(), line.load?.trim() ? `Load: ${line.load.trim()}` : '', line.frequency ? FREQUENCY_NOTE[line.frequency] : '']
    .filter((n): n is string => !!n);
  if (notes.length > 0) item.specialInstructions = notes.join('. ');
  return item;
}

export function programItemsFromHepLines(lines: readonly HepLineV14[], library: readonly Exercise[]): HepLineMapping {
  const items: HepItemInput[] = [];
  const unmatched: HepLineV14[] = [];
  const linked: Record<string, string> = {};
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.name?.trim()) continue;
    const lib = matchLibraryExercise(line, library) as Exercise | null;
    if (!lib) {
      unmatched.push(line);
      continue;
    }
    if (seen.has(lib.id)) continue;
    seen.add(lib.id);
    items.push(itemFromLine(line, lib));
    linked[normalizeExerciseName(line.name)] = lib.id;
  }
  return { items, unmatched, linked };
}
