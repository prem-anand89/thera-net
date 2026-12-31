/**
 * Treatment/intervention vocabulary shared between the heavy Core
 * Assessment editor's three-way split (manual therapy / therapeutic
 * exercise / modalities — see coreAssessment.ts's inline options in
 * NoteEditorPage.tsx) and the light session note's single combined
 * Intervention field. Extracted here, unchanged, so both editors draw from
 * one list rather than drifting — and so dashboardService.ts's
 * modalityUsage aggregate can recognize the modality subset regardless of
 * which note kind picked it.
 */

export const MODALITY_OPTIONS = [
  'Ultrasound',
  'TENS',
  'IFC',
  'Heat/ice',
  'Laser',
  'Shockwave',
] as const;

export const MANUAL_THERAPY_OPTIONS = [
  'Joint mobilisation',
  'Manipulation',
  'MFR',
  'Taping',
  'Dry needling',
] as const;

export const THERAPEUTIC_EXERCISE_OPTIONS = [
  'Strengthening',
  'Stretching',
  'ROM',
  'Neuromuscular',
  'Balance',
  'Plyometric',
] as const;

/** A session note's single Intervention field combines all three heavy
 *  categories — SOAP's "I" isn't modality-only, unlike the heavy editor's
 *  dedicated modalities picker. */
export const SESSION_INTERVENTION_OPTIONS = [
  ...MANUAL_THERAPY_OPTIONS,
  ...THERAPEUTIC_EXERCISE_OPTIONS,
  ...MODALITY_OPTIONS,
] as const;

/**
 * The treatments ticked on a visit (clinic catalog ids) as session-note Intervention labels: catalog names, in ticked
 * order, once each. A name that matches a standard option apart from letter case becomes that option, so its own pill
 * lights up; any other name is kept as the clinic wrote it. Ids no longer in the catalog are skipped.
 */
export function visitTreatmentLabels(
  treatmentIds: readonly string[],
  catalog: readonly { id: string; name: string }[]
): string[] {
  const standard = new Map<string, string>(SESSION_INTERVENTION_OPTIONS.map((o) => [o.toLowerCase(), o]));
  const nameById = new Map(catalog.map((t) => [t.id, t.name.trim()]));
  const labels = treatmentIds
    .map((id) => nameById.get(id))
    .filter((n): n is string => Boolean(n))
    .map((n) => standard.get(n.toLowerCase()) ?? n);
  return [...new Set(labels)];
}

/** The other way round: Intervention labels from a session note as the clinic's own treatments. Labels it has no active treatment for are left out. */
export function treatmentIdsForLabels(labels: readonly string[], catalog: readonly { id: string; name: string; active?: boolean }[]): string[] {
  const idByName = new Map(catalog.filter((t) => t.active !== false).map((t) => [t.name.trim().toLowerCase(), t.id]));
  return [...new Set(labels.map((l) => idByName.get(l.trim().toLowerCase())).filter((id): id is string => Boolean(id)))];
}
