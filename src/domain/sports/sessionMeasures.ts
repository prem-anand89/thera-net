/**
 * Session-note pinned measures that carry a test-library `measureId` plus right / left figures (spec: session note).
 * Thin helpers only: the reading is done by `readMeasure` (session_pin source) and the LSI by `summariseReading`,
 * so nothing here recomputes either. `value` on such an entry is the involved-side figure, so older display,
 * print and summary code keeps working.
 */
import { formatDateDMY } from '../fiscalYear';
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

/**
 * Tests whose structure (SEBT directions, unipedal conditions) the session card cannot record yet; they stay on the assessment battery.
 */
const SESSION_CARD_EXCLUDED: ReadonlySet<string> = new Set(['balance.sebt', 'balance.unipedal']);

/**
 * A library test the session card can record as a value: numeric (not a grade or rating), and either single-value
 * or a per-leg test scored by LSI. Per-leg range / deficit measures (prone hang, knee ROM, quad lag) are recorded
 * on the ROM and Strength cards instead; an LSI of them would be meaningless.
 */
export function isSessionTest(measureId: string): boolean {
  if (SESSION_CARD_EXCLUDED.has(measureId)) return false;
  const def = measureDef(measureId);
  if (!def || !libraryEntry(measureId) || def.scoring === 'grade') return false;
  return def.sides === 'single' || def.scoring === 'lsi';
}

/** True when LSI (involved / uninvolved) is a meaningful number for this measure. */
export function isLsiMeasure(measureId: string): boolean {
  const def = measureDef(measureId);
  return !!def && def.sides === 'bilateral' && def.scoring === 'lsi';
}

/** The dynamometer unit a typed strength figure carries ("198 N", "R 20 kg"), or undefined for an MMT grade like "4/5". */
export function dynamometerUnit(value: string | undefined): 'N' | 'kg' | 'lb' | undefined {
  const m = /\d\s*(n|kg|lbs?)\b/i.exec(value ?? '');
  if (!m) return undefined;
  const u = m[1]!.toLowerCase();
  return u === 'n' ? 'N' : u === 'kg' ? 'kg' : 'lb';
}

/** Per-leg (right and left figures) rather than a single value. */
export function isPerLegTest(measureId: string): boolean {
  return isSessionTest(measureId) && measureDef(measureId)!.sides === 'bilateral';
}

/**
 * The library test a pinned assessment finding stands for (knee strength measured with a device), or undefined.
 * Only a pin whose value carries N, kg or lb counts; an MMT grade ("4/5") stays on the grade chips.
 */
export function pinMeasureId(pin: { kind: string; name: string; region?: string; id: string; value: string }): string | undefined {
  if (pin.kind !== 'mmt') return undefined;
  if (!dynamometerUnit(pin.value)) return undefined;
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

/** Which leg an entry's headline `value` belongs to: the stored `involved`, else (older entries) the leg whose figure equals `value`, else null. */
export function involvedOfEntry(entry: SessionMeasureEntry): Side | null {
  if (entry.involved === 'R' || entry.involved === 'L') return entry.involved;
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
  const u = entry.unit?.trim() ?? '';
  // A figure typed with its unit ("151 cm") is not given the unit twice.
  const fig = (f: string) => (u && !f.toLowerCase().endsWith(u.toLowerCase()) ? `${f} ${u}` : f);
  const parts: string[] = [];
  if (entry.right?.trim()) parts.push(`R ${fig(entry.right.trim())}`);
  if (entry.left?.trim()) parts.push(`L ${fig(entry.left.trim())}`);
  const inv = involved ?? involvedOfEntry(entry);
  if (inv) {
    const lsi = sessionEntryLsi({ ...entry, carried: false, measuredOn: undefined }, inv);
    if (lsi !== null) parts.push(`${Math.round(lsi)}%`);
  }
  return parts.join(' · ');
}

/** One line for an entry anywhere measures are listed: sided entries as above, others as the old "value → after". */
export function entryText(entry: SessionMeasureEntry): string {
  const sided = formatSessionMeasure(entry);
  const main = sided || entry.value;
  const from = entry.measuredOn && main ? ` (from ${formatDateDMY(entry.measuredOn)})` : '';
  return `${main}${from}${entry.afterValue ? ` → ${entry.afterValue}` : ''}`;
}
