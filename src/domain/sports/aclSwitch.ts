/**
 * Developer / per-user switch for the ACL pathway (off by default until the owner's physio review signs it off;
 * a clinic setting comes later). Remembered on this device only (localStorage), same pattern as `useShowUsage`.
 */
const KEY = 'theranet:acl-pathway-enabled';

export function isAclPathwayEnabled(): boolean {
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
