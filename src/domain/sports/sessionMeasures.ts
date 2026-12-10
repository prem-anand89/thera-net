/**
 * Session-note pinned measures that carry a test-library `measureId` plus right / left figures (spec: session note).
 * Thin helpers only: the reading is done by `readMeasure` (session_pin source) and the LSI by `summariseReading`,
 * so nothing here recomputes either. `value` on such an entry is the involved-side figure, so older display,
 * print and summary code keeps working.
 */
import type { SessionMeasureEntry } from '../sessionNote';
import { summariseReading } from './derive';
import { measureDef } from './measures';
import { readMeasure, type MeasureReading } from './readMeasure';
import { libraryEntry } from './testLibrary';
import type { Side } from './types';

export type LsiBand = 'red' | 'amber' | 'green';

/** Below 80 red, 80 to 89 amber, 90 and over green. */
export function lsiBand(lsi: number): LsiBand {
  return lsi < 80 ? 'red' : lsi < 90 ? 'amber' : 'green';
}

/** A library test the session card can record: numeric (not a grade or rating), per-leg or single-value. */
export function isSessionTest(measureId: string): boolean {
  const def = measureDef(measureId);
  return !!def && !!libraryEntry(measureId) && def.scoring !== 'grade';
}

/** Per-leg (right and left figures) rather than a single value. */
export function isPerLegTest(measureId: string): boolean {
  return isSessionTest(measureId) && measureDef(measureId)!.sides === 'bilateral';
}

/** The library test a pinned assessment finding stands for (knee strength measured with a device), or undefined. */
export function pinMeasureId(pin: { kind: string; name: string; region?: string; id: string }): string | undefined {
  if (pin.kind !== 'mmt') return undefined;
  if (pin.region && !/knee/i.test(pin.region) && !/^mmt:knee:/.test(pin.id)) return undefined;
  if (/^(quadriceps|knee extensors?)\b/i.test(pin.name)) return 'strength.quad';
  if (/^(hamstrings?|knee flexors?)\b/i.test(pin.name)) return 'strength.hamstring';
  return undefined;
}

/** The normalised reading of one session entry (through the shared reader), or null when it has no figure. */
export function sessionEntryReading(entry: SessionMeasureEntry, date: string): MeasureReading | null {
  if (!entry.measureId) return null;
  const note = {
    id: 'session-entry',
    assessmentPayload: { measures: [entry] } as Record<string, unknown>,
    updatedAt: `${date}T00:00:00Z`,
  };
  return readMeasure(note, entry.measureId, { date });
}

/** Which leg an entry's headline `value` belongs to (value equals the right or the left figure), or null when unclear. */
export function involvedOfEntry(entry: SessionMeasureEntry): Side | null {
  const v = entry.value?.trim();
  if (!v) return null;
  const r = entry.right?.trim();
  const l = entry.left?.trim();
  if (r !== undefined && r === v && l !== v) return 'R';
  if (l !== undefined && l === v && r !== v) return 'L';
  return null;
}

/** LSI percent for an entry (involved / uninvolved), or null when a leg is missing or unreadable. */
export function sessionEntryLsi(entry: SessionMeasureEntry, involved: Side, date = '1970-01-01'): number | null {
  const reading = sessionEntryReading(entry, date);
  return reading ? summariseReading(reading, involved, null).lsi.lsi : null;
}

export function hasSides(entry: SessionMeasureEntry): boolean {
  return !!(entry.right?.trim() || entry.left?.trim());
}

/** Plain text for print and summaries: "R 151 cm · L 168 cm · 90%". Empty string for entries without right / left. */
export function formatSessionMeasure(entry: SessionMeasureEntry, involved?: Side | null): string {
  if (!hasSides(entry)) return '';
  const unit = entry.unit?.trim() ? ` ${entry.unit.trim()}` : '';
  const parts: string[] = [];
  if (entry.right?.trim()) parts.push(`R ${entry.right.trim()}${unit}`);
  if (entry.left?.trim()) parts.push(`L ${entry.left.trim()}${unit}`);
  const inv = involved ?? involvedOfEntry(entry);
  if (inv) {
    const lsi = sessionEntryLsi(entry, inv);
    if (lsi !== null) parts.push(`${Math.round(lsi)}%`);
  }
  return parts.join(' · ');
}

/** One line for an entry anywhere measures are listed: sided entries as above, others as the old "value → after". */
export function entryText(entry: SessionMeasureEntry): string {
  const sided = formatSessionMeasure(entry);
  const main = sided || entry.value;
  return `${main}${entry.afterValue ? ` → ${entry.afterValue}` : ''}`;
}
