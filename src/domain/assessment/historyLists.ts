/**
 * Medical conditions and medications (History): one place that reads them, whether a note stores the old shape
 * (`medicalConditions: string[]`, `medications: string`) or the newer one (`conditionDetails`, `medicationList`).
 * Alerts here only HIGHLIGHT what changes today's hands-on treatment; they never block (owner, 2026-12-22).
 */
import type { ConditionDetail, ConditionStatus, HistoryV14, MedicationEntry } from './payload';

export const CANCER = 'Cancer';
const isCancer = (name: string) => /^cancer/i.test(name.trim());

/** Status choices: Cancer alone distinguishes Active from In remission. */
export function statusOptionsFor(name: string): readonly ConditionStatus[] {
  return isCancer(name) ? ['Active', 'In remission', 'Past'] : ['Current', 'Past'];
}

/** Cautions a therapist can tick on a condition's detail card. */
export const CONDITION_CAUTION_CHIPS: Readonly<Record<string, readonly string[]>> = {
  Cancer: ['Lymphoedema risk', 'Bone involvement', 'On active treatment'],
  'Cancer (Active/History)': ['Lymphoedema risk', 'Bone involvement', 'On active treatment'],
  Diabetes: ['Neuropathy', 'Slow wound healing'],
};

const BLOOD_THINNER_RE =
  /warfarin|acitrom|acenocoumarol|apixaban|rivaroxaban|dabigatran|edoxaban|clopidogrel|ticagrelor|prasugrel|heparin|enoxaparin|ecosprin|blood thinner/i;
export const isBloodThinnerName = (name: string): boolean => BLOOD_THINNER_RE.test(name);
export const isInjectionName = (name: string): boolean => /inject/i.test(name);

const MED_SPLIT = /[,;\n]+/;

/** "metformin, amlodipine 5 mg" -> separate names (pasted lists add several at once). */
export function splitMedicineNames(raw: string): string[] {
  return raw
    .split(MED_SPLIT)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** The medicines of a note: the list when there is one, else the old line split into Current entries. */
export function medicationsOf(h: HistoryV14): MedicationEntry[] {
  if (h.medicationList) return h.medicationList;
  return splitMedicineNames(h.medications ?? '').map((name) => ({ name, status: 'Current' as const }));
}

export function conditionDetailOf(h: HistoryV14, name: string): ConditionDetail {
  return h.conditionDetails?.[name] ?? {};
}

/** Past conditions (status Past) are history only; everything else reads as current. */
export const conditionIsPast = (d: ConditionDetail): boolean => d.status === 'Past';

const lower = (s: string) => s.toLowerCase();

/** "Cancer (in remission, 2022) — mastectomy; under treatment: oncology review yearly". */
export function conditionText(name: string, d: ConditionDetail): string {
  const inBrackets = [
    d.status && d.status !== 'Current' && d.status !== 'Past' ? lower(d.status) : '',
    d.since?.trim() ?? '',
  ].filter(Boolean);
  let out = name.trim();
  if (inBrackets.length) out += ` (${inBrackets.join(', ')})`;
  if (d.note?.trim()) out += ` — ${d.note.trim()}`;
  if (d.treatment?.trim()) out += `; under treatment: ${d.treatment.trim()}`;
  return out;
}

/** Past conditions read "Pulmonary TB (2009) — note". */
export function pastConditionText(name: string, d: ConditionDetail): string {
  const base = d.since?.trim() ? `${name.trim()} (${d.since.trim()})` : name.trim();
  return d.note?.trim() ? `${base} — ${d.note.trim()}` : base;
}

export function conditionParts(h: HistoryV14): { current: string[]; past: string[] } {
  const current: string[] = [];
  const past: string[] = [];
  for (const raw of h.medicalConditions ?? []) {
    const name = raw.trim();
    if (!name) continue;
    const d = conditionDetailOf(h, raw);
    if (conditionIsPast(d)) past.push(pastConditionText(name, d));
    else current.push(conditionText(name, d));
  }
  return { current, past };
}

/** "Metformin 500 mg BD (since 2018) — diabetes"; injections: "Injection, R shoulder (Sep 2026) — impingement". */
export function medicationText(m: MedicationEntry): string {
  let out = m.name.trim();
  if (m.site?.trim()) out += `, ${m.site.trim()}`;
  if (m.period?.trim()) out += ` (${m.period.trim()})`;
  if (m.reason?.trim()) out += ` — ${m.reason.trim()}`;
  return out;
}

export function medicationParts(h: HistoryV14): { current: string[]; past: string[] } {
  const current: string[] = [];
  const past: string[] = [];
  for (const m of medicationsOf(h)) {
    if (!m.name.trim()) continue;
    (m.status === 'Past' ? past : current).push(medicationText(m));
  }
  return { current, past };
}

/**
 * Conditions worth a quiet highlight on the treatment side: Active cancer, Osteoporosis and Blood disorder that are
 * not past, plus anything the therapist ticked. A cancer in remission, controlled diabetes etc. are plain history.
 */
export function conditionCautions(h: HistoryV14): string[] {
  const out: string[] = [];
  for (const raw of h.medicalConditions ?? []) {
    const d = conditionDetailOf(h, raw);
    if (conditionIsPast(d)) continue;
    if (isCancer(raw) && d.status === 'Active') out.push('Active cancer');
    else if (/^osteoporosis/i.test(raw)) out.push('Osteoporosis');
    else if (/^blood disorder/i.test(raw)) out.push('Blood disorder');
    for (const c of d.cautions ?? []) if (c.trim()) out.push(c.trim());
  }
  return [...new Set(out)];
}

/** True when the History carries anything in the new lists (used for "has history" checks). */
export function hasListData(h: HistoryV14): boolean {
  return Boolean(h.medicationList?.length || h.treatmentElsewhere?.length);
}
