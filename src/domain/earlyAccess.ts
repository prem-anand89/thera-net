/**
 * Features still being tested. Only clinics with `clinics.early_access` see them; every other clinic sees "Coming soon".
 * The mark is given by running SQL on the database (a trigger keeps it as it is for anyone signed in), never in the app.
 * To open a feature to every clinic, remove it from this list.
 */
const IN_TESTING = ['sports', 'exercises', 'inpatient'] as const;
export type EarlyFeature = 'sports' | 'exercises' | 'inpatient';

export type EarlyAccessClinic = { earlyAccess?: boolean | null } | null | undefined;

export function featureOpenToClinic(feature: EarlyFeature, clinic: EarlyAccessClinic): boolean {
  if (!clinic) return false;
  return !(IN_TESTING as readonly EarlyFeature[]).includes(feature) || clinic.earlyAccess === true;
}
