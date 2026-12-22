/**
 * Vitals & body block helpers (pure). Reads and writes the v1.3-shaped `generalHealth` of an assessment payload:
 * weight, height and waist live on the note; resting HR, BP and SpO2 live in the dated `vitals` entry of the note's
 * own day. BMI is derived, never stored. Unknown keys are kept untouched.
 */
import type { GeneralHealthV14, VitalsEntryV14 } from '../assessment/payload';

export type BodyKey = 'weightKg' | 'heightCm' | 'waistCm';
export type VitalKey = 'heartRate' | 'bpSystolic' | 'bpDiastolic' | 'o2Saturation';
export type VitalsFieldKey = BodyKey | VitalKey;

export const VITALS_RANGES: Record<VitalsFieldKey, { min: number; max: number; label: string }> = {
  weightKg: { min: 2, max: 300, label: 'Weight' },
  heightCm: { min: 30, max: 250, label: 'Height' },
  waistCm: { min: 20, max: 250, label: 'Waist' },
  heartRate: { min: 20, max: 250, label: 'Resting HR' },
  bpSystolic: { min: 50, max: 300, label: 'BP systolic' },
  bpDiastolic: { min: 30, max: 200, label: 'BP diastolic' },
  o2Saturation: { min: 50, max: 100, label: 'SpO₂' },
};

/** Blank = not set (no value, no error); otherwise a finite number inside the plausible range, or an error. */
export function parseVital(key: VitalsFieldKey, text: string): { value?: number; error?: string } {
  const t = text.trim();
  if (!t) return {};
  const { min, max, label } = VITALS_RANGES[key];
  const n = Number(t);
  if (!Number.isFinite(n) || n < min || n > max) return { error: `${label} must be between ${min} and ${max}.` };
  return { value: n };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** BMI to one decimal from kg and cm; null when either is missing or implausible. */
export function bmiOf(weightKg: unknown, heightCm: unknown): number | null {
  if (!isNum(weightKg) || !isNum(heightCm) || weightKg <= 0 || heightCm <= 0) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

/** The vitals entry dated `date` (the note's own day), if any. */
export function vitalsEntryFor(gh: GeneralHealthV14 | undefined, date: string): VitalsEntryV14 | undefined {
  return Array.isArray(gh?.vitals) ? gh!.vitals!.find((v) => v && v.date === date) : undefined;
}

/**
 * The vitals entry to show for a note dated `date`: the entry of that day, else the latest entry (the last in the list,
 * as print uses), so readings carried on an older date are not hidden. Writing edits this same entry.
 */
export function vitalsEntryShown(gh: GeneralHealthV14 | undefined, date: string): VitalsEntryV14 | undefined {
  const list = Array.isArray(gh?.vitals) ? gh!.vitals!.filter(Boolean) : [];
  return vitalsEntryFor(gh, date) ?? list[list.length - 1];
}

/** True when the block holds anything the physio typed (or an old note's readings). */
export function hasVitalsData(gh: GeneralHealthV14 | undefined): boolean {
  if (!gh) return false;
  if (isNum(gh.weightKg) || isNum(gh.heightCm) || isNum(gh.waistCm)) return true;
  return (Array.isArray(gh.vitals) ? gh.vitals : []).some(
    (v) => v && (isNum(v.heartRate) || isNum(v.bpSystolic) || isNum(v.bpDiastolic) || isNum(v.o2Saturation)),
  );
}

const BODY_KEYS: readonly string[] = ['weightKg', 'heightCm', 'waistCm'];

/**
 * The next `generalHealth` after setting one field (undefined removes it). Body fields go on the note; vitals go
 * in the entry dated `date`, which is created on first use and removed when it empties. Returns undefined when
 * nothing is left, so an untouched block stores nothing.
 */
export function setVitalsField(
  gh: GeneralHealthV14 | undefined, key: VitalsFieldKey, value: number | undefined, date: string,
): GeneralHealthV14 | undefined {
  const next: GeneralHealthV14 = { ...(gh ?? {}) };
  if (BODY_KEYS.includes(key)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
    if (key === 'weightKg' || key === 'heightCm') {
      delete next.bmi; // derived: a stored copy would go stale
      delete next.bmiFlag;
    }
  } else {
    const list = Array.isArray(next.vitals) ? [...next.vitals] : [];
    // The entry of the note's day; else the one on show (the latest). A lone entry from another date is moved to the
    // note's date (it is this note's draft), so typing never leaves an orphaned second entry.
    let at = list.findIndex((v) => v && v.date === date);
    if (at < 0 && list.length > 0) at = list.length - 1;
    const entry: VitalsEntryV14 = at >= 0 ? { ...list[at]! } : { date };
    if (at >= 0 && list.length === 1 && entry.date !== date) entry.date = date;
    if (value === undefined) delete (entry as unknown as Record<string, unknown>)[key];
    else (entry as unknown as Record<string, unknown>)[key] = value;
    // The old combined BP flag no longer describes edited figures.
    if (key === 'bpSystolic' || key === 'bpDiastolic') delete (next as Record<string, unknown>).bpFlag;
    const { date: _d, ...readings } = entry;
    void _d;
    const empty = Object.values(readings).every((v) => v === undefined);
    if (at >= 0) {
      if (empty) list.splice(at, 1);
      else list[at] = entry;
    } else if (!empty) {
      list.push(entry);
    }
    next.vitals = list;
  }
  // Nothing typed and nothing foreign left: store nothing.
  const keys = Object.keys(next).filter((k) => k !== 'vitals' || (next.vitals?.length ?? 0) > 0);
  return keys.length === 0 ? undefined : next;
}

/** "Weight 72 kg · Height 178 cm · BMI 22.7 · Waist 80 cm · BP 120/80 · HR 64 · SpO₂ 98%"; '' when nothing is recorded. */
export function vitalsLine(gh: GeneralHealthV14 | undefined, date?: string): string {
  if (!gh) return '';
  const parts: string[] = [];
  if (isNum(gh.weightKg)) parts.push(`Weight ${gh.weightKg} kg`);
  if (isNum(gh.heightCm)) parts.push(`Height ${gh.heightCm} cm`);
  const bmi = bmiOf(gh.weightKg, gh.heightCm);
  if (bmi !== null) parts.push(`BMI ${bmi}`);
  if (isNum(gh.waistCm)) parts.push(`Waist ${gh.waistCm} cm`);
  const list = Array.isArray(gh.vitals) ? gh.vitals.filter(Boolean) : [];
  const v = (date ? vitalsEntryFor(gh, date) : undefined) ?? list[list.length - 1]; // same pick as vitalsEntryShown
  if (v) {
    if (isNum(v.bpSystolic) && isNum(v.bpDiastolic)) parts.push(`BP ${v.bpSystolic}/${v.bpDiastolic}`);
    if (isNum(v.heartRate)) parts.push(`HR ${v.heartRate}`);
    if (isNum(v.o2Saturation)) parts.push(`SpO₂ ${v.o2Saturation}%`);
  }
  return parts.join(' · ');
}
