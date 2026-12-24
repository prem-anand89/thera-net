/**
 * Whether sports (the ACL pathway and sport tests) is offered for NEW use. A patient already on a pathway keeps it either
 * way. The clinic's own setting decides (`clinics.sports_enabled`, set by the Shell from the clinic row); while the
 * database has no such column yet, the older per-device switch (localStorage) is used.
 */
const KEY = 'theranet:acl-pathway-enabled';

let clinicValue: boolean | null = null;

/** Called with the signed-in clinic's setting; undefined or null = not known, use the device switch. */
export function setClinicSports(value: boolean | null | undefined): void {
  clinicValue = value ?? null;
}

export function isAclPathwayEnabled(): boolean {
  if (clinicValue !== null) return clinicValue;
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setAclPathwayEnabled(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(KEY, '1');
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the switch stays off.
  }
}
