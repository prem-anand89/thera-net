/**
 * "Join the pathway here" (spec 6.9): a patient arriving mid-rehab from another clinic.
 * No new payload fields. The join is a `joined` timeline event; outside results are ordinary test rows marked
 * `source: 'external'` with their own date, so gates, LSI and trends read them through `readMeasure`.
 * Pure; dates are clinic dates (YYYY-MM-DD).
 */
import { measureDef } from './measures';
import type { PathwayRecord } from './pathway';
import { parseSurgeryDate } from './time';
import type { PhaseNumber, TestRow } from './types';

/** Tests a physio can type in from an outside report: two-sided numbers the gates already read. */
export const EXTERNAL_MEASURE_IDS = [
  'strength.quad',
  'strength.hamstring',
  'acl.hop.single',
  'acl.hop.triple',
  'acl.hop.crossover',
  'acl.hop.side',
] as const;

export interface ExternalResultInput {
  measureId: string;
  /** Full clinic date, YYYY-MM-DD. */
  date: string;
  right?: number;
  left?: number;
}

export function externalMeasureName(measureId: string): string {
  return measureDef(measureId)?.name ?? measureId;
}

export function externalMeasureUnit(measureId: string): string {
  return measureDef(measureId)?.unit ?? '';
}

const FULL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One outside result as a test row. Null when the test is unknown, the date is not a full real date, the date is after
 * `today` (the newest reading wins in the gates, so a mistyped future date would hide every real test), or no side has
 * a number.
 */
export function externalRow(i: ExternalResultInput, today?: string): TestRow | null {
  const def = measureDef(i.measureId);
  if (!def || !FULL_DATE.test(i.date) || !parseSurgeryDate(i.date)) return null;
  if (today && i.date > today) return null;
  const ok = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!ok(i.right) && !ok(i.left)) return null;
  return {
    measureId: i.measureId,
    unit: def.unit,
    source: 'external',
    date: i.date,
    ...(ok(i.right) ? { right: { value: i.right } } : {}),
    ...(ok(i.left) ? { left: { value: i.left } } : {}),
  };
}

/** Marks a freshly built record as joined at its current phase (adds the `joined` timeline event once). */
export function markJoined(record: PathwayRecord, onDate: string): PathwayRecord {
  if (joinedAtPhase(record) !== undefined) return record;
  return {
    ...record,
    events: [...(record.events ?? []), { type: 'joined', date: onDate, phase: record.phase, note: 'Joined mid-rehab' }],
  };
}

/** The phase the patient joined at, or undefined when the pathway began at this clinic. */
export function joinedAtPhase(p: Pick<PathwayRecord, 'events'> | undefined): PhaseNumber | undefined {
  return p?.events?.find((e) => e.type === 'joined')?.phase;
}

export function joinedOn(p: Pick<PathwayRecord, 'events'> | undefined): string | undefined {
  return p?.events?.find((e) => e.type === 'joined')?.date;
}

/** Outside rows of a note's test list. */
export const isExternalRow = (r: Pick<TestRow, 'source'>): boolean => r.source === 'external';

/**
 * The phases this clinic has seen the athlete in: the present one, any a note or the timeline holds, and any they were
 * moved on from here. A pathway that starts at phase 2 has not seen phase 1, whether or not it was called a join.
 */
export function phasesSeen(p: Pick<PathwayRecord, 'phase' | 'events' | 'confirmations' | 'attachedAt' | 'surgeryDate'>, earlier: readonly { phase?: PhaseNumber }[] = []): Set<PhaseNumber> {
  const seen = new Set<PhaseNumber>([p.phase]);
  for (const e of earlier) if (e.phase !== undefined) seen.add(e.phase);
  for (const c of p.confirmations ?? []) { seen.add(c.phase); if (c.toPhase !== undefined) seen.add(c.toPhase); }
  for (const e of p.events ?? []) {
    if (e.phase === undefined) continue;
    seen.add(e.phase);
    // "Confirmed" is the move into a phase, made here from the one before.
    if (e.type === 'phase_confirmed' && e.phase > 0) seen.add((e.phase - 1) as PhaseNumber);
  }
  if (p.surgeryDate && p.attachedAt && p.attachedAt.slice(0, p.surgeryDate.length) < p.surgeryDate) seen.add(0);
  return seen;
}
