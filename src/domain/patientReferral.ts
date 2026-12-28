/**
 * Patient-to-patient referrals (R1 / R2): who referred a patient, finding a referrer to pick, how a missing or archived
 * referrer reads, and the stable form of a referring doctor's or hospital's name. Pure: no Dexie, no React.
 */
import type { Patient, ReferringSourceItem } from './types';

/** The source that links to a registered patient: the per-row flag, else (rows cached before it existed) the default name. */
export function isPatientReferralSource(
  source: Pick<ReferringSourceItem, 'name' | 'isPatientReferral'> | null | undefined
): boolean {
  if (!source) return false;
  return source.isPatientReferral ?? source.name.trim().toLowerCase() === 'word of mouth';
}

/** Registered patients to offer as the referrer: by name, Patient ID (start) or phone digits; never the patient being edited. */
export function searchReferrers(
  patients: readonly Patient[],
  query: string,
  opts: { excludeId?: string | null; limit?: number } = {}
): Patient[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const digits = q.replace(/\D/g, '');
  return patients
    .filter((p) => !p.deletedAt && p.id !== opts.excludeId)
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.mrno.toLowerCase().startsWith(q) ||
        (digits.length >= 3 &&
          [p.phone, p.altPhone].some((ph) => (ph ?? '').replace(/\D/g, '').includes(digits)))
    )
    .slice(0, opts.limit ?? 8);
}

export type ReferrerState =
  | { kind: 'none' }
  | { kind: 'found'; patient: Patient }
  /** A soft-deleted referrer: the row still resolves, so its name is kept and marked archived. */
  | { kind: 'archived'; patient: Patient }
  /** Not on this device (not synced yet) or hard-deleted. */
  | { kind: 'missing' };

export function referrerState(
  referredByPatientId: string | null | undefined,
  lookup: (id: string) => Patient | undefined
): ReferrerState {
  if (!referredByPatientId) return { kind: 'none' };
  const patient = lookup(referredByPatientId);
  if (!patient) return { kind: 'missing' };
  return patient.deletedAt ? { kind: 'archived', patient } : { kind: 'found', patient };
}

/** "Anita Rao", "Anita Rao (archived)" or "Referred by a patient (not found)"; null when there is no link. */
export function referrerLabel(state: ReferrerState): string | null {
  switch (state.kind) {
    case 'found':
      return state.patient.name;
    case 'archived':
      return `${state.patient.name} (archived)`;
    case 'missing':
      return 'Referred by a patient (not found)';
    default:
      return null;
  }
}

/** The patients this one referred, for their profile ("Referred N patients"); soft-deleted patients are left out. */
export function patientsReferredBy(patients: readonly Patient[], referrerId: string): Patient[] {
  return patients
    .filter((p) => !p.deletedAt && p.referredByPatientId === referrerId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * One key for "Dr. Mehta", "Dr Mehta", "dr mehta" and "Dr.A.Mehta" vs "Dr A Mehta": lower-case, dots to spaces (before the
 * whitespace collapse, so "Dr.A.Mehta" splits), collapse whitespace, drop a leading "dr", trim. '' when nothing is left.
 */
export function normalizeReferrerName(raw: string | null | undefined): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^dr\b\s*/, '')
    .trim();
}

/**
 * Names already typed for this source in the clinic (a doctor, a hospital, an online channel), most used first.
 * Scoped to one source so doctor names, hospital names and channels never mix; spellings that normalise alike are one
 * suggestion, shown as the most common spelling.
 */
export function referralNamesUsed(
  patients: readonly Patient[],
  referringSourceId: string
): { name: string; uses: number }[] {
  const groups = new Map<string, Map<string, number>>();
  for (const p of patients) {
    if (p.deletedAt || p.referringSourceId !== referringSourceId) continue;
    const raw = p.referringSourceDetail?.trim();
    const key = normalizeReferrerName(raw);
    if (!raw || !key) continue;
    const spellings = groups.get(key) ?? new Map<string, number>();
    spellings.set(raw, (spellings.get(raw) ?? 0) + 1);
    groups.set(key, spellings);
  }
  return [...groups.values()]
    .map((sp) => ({
      name: [...sp.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      uses: [...sp.values()].reduce((x, y) => x + y, 0),
    }))
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
}

/** How many single-letter changes turn one word into the other. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/**
 * Names that look like a misspelling of what was typed ("Metha" for "Dr A. Mehta"): some word of four or more letters
 * is within two changes. Only a hint to pick from; nothing is ever merged or corrected by itself.
 */
export function closeNames(query: string, names: readonly string[], limit = 3): string[] {
  const typed = normalizeReferrerName(query)
    .split(' ')
    .filter((w) => w.length >= 4);
  if (typed.length === 0) return [];
  return names
    .filter((name) =>
      normalizeReferrerName(name)
        .split(' ')
        .some((w) => w.length >= 4 && typed.some((q) => editDistance(q, w) <= (Math.min(q.length, w.length) > 4 ? 2 : 1)))
    )
    .slice(0, limit);
}
