/**
 * Pilot clinic gate for the new v1.4 Assessment editor.
 *
 * Mirrors `hepAvailableForClinic` (`src/domain/hep.ts`): used only in
 * `NoteEditorDispatch.tsx` so non-pilot clinics see zero change and no badge.
 * Replaced later by a per-clinic setting (no DB migration in P3).
 */
export function assessmentAvailableForClinic(
  clinic: { name?: string | null } | null | undefined,
): boolean {
  const name = (clinic?.name ?? '').trim().toLowerCase();
  return name === 'beyond mechanics' || name === 'physio clinic';
}
