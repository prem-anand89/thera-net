import type { Visit } from './types';

/** What a logged visit still lacks, of the two things only the treating side knows (the front desk often logs without them). */
export function missingVisitDetails(v: {
  condition: string | null;
  treatmentNames: readonly string[];
  treatmentNotes: string | null;
}): 'both' | 'condition' | 'treatment' | null {
  const noCondition = !v.condition?.trim();
  const noTreatment = v.treatmentNames.length === 0 && !v.treatmentNotes?.trim();
  if (noCondition && noTreatment) return 'both';
  if (noCondition) return 'condition';
  return noTreatment ? 'treatment' : null;
}

/** The conditions on a patient's file and earlier visits, once each, the first spelling kept unless a later one is less shouty. */
export function knownConditions(names: readonly (string | null | undefined)[]): string[] {
  const map = new Map<string, string>();
  for (const raw of names) {
    const name = raw?.trim();
    if (!name) continue;
    const kept = map.get(name.toLowerCase());
    // "Ankle sprain" over "ANKLE SPRAIN".
    if (!kept || (/[A-Z]{2,}/.test(kept) && !/[A-Z]{2,}/.test(name))) map.set(name.toLowerCase(), name);
  }
  return [...map.values()];
}

type TreatedVisit = Pick<Visit, 'id' | 'visitDate' | 'deleted'>;

/** The patient's visits on earlier days, newest first. */
export function visitsBefore<T extends TreatedVisit>(visit: T, all: readonly T[]): T[] {
  return all
    .filter((v) => !v.deleted && v.id !== visit.id && v.visitDate < visit.visitDate)
    .sort((a, b) => b.visitDate.localeCompare(a.visitDate));
}
