import { featureOpenToClinic, type EarlyAccessClinic } from '../earlyAccess';

/** Whether this clinic may turn Sports on at all (it is still being tested: `clinics.early_access`). */
export function sportsAvailableForClinic(clinic: EarlyAccessClinic): boolean {
  return featureOpenToClinic('sports', clinic);
}

/** Sports is on: the clinic may use it and has turned it on (`clinics.sports_enabled`). */
export function sportsOnForClinic(clinic: { earlyAccess?: boolean | null; sportsEnabled?: boolean | null } | null | undefined): boolean {
  return sportsAvailableForClinic(clinic) && clinic?.sportsEnabled === true;
}

let clinicValue = false;

/** Called by the Shell with `sportsOnForClinic` of the signed-in clinic. */
export function setClinicSports(on: boolean): void {
  clinicValue = on;
}

/**
 * Whether sports (the ACL pathway and sport tests) is offered for NEW use. A patient already on a pathway keeps it either
 * way.
 */
export function isAclPathwayEnabled(): boolean {
  return clinicValue;
}
