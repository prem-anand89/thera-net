/**
 * Leave, attendance, support-staff hours and the other HR & Expenses features are still being built, so the Settings
 * switch that turns them on is restricted to the clinics testing them (like Inpatient). A clinic outside the list that
 * already has HR on keeps it and can only turn it off. Remove this gate (return true) when HR is released to everyone.
 */
const HR_TEST_CLINICS: readonly string[] = ['beyond mechanics', 'physio clinic'];

export function hrAvailableForClinic(clinic: { name?: string | null } | null | undefined): boolean {
  return HR_TEST_CLINICS.includes((clinic?.name ?? '').trim().toLowerCase());
}
