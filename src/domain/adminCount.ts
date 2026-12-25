/** Two is healthy (one can let the other back in), a third is common; past that it is worth a second look. */
export const ADMINS_WITHOUT_NOTE = 3;

/**
 * Shown where someone is about to be made an admin, when the clinic already has three or more. Only a note, never a
 * limit: the plan caps logins, and the clinic decides who its admins are. Null = nothing to say.
 */
export function adminCountNote(adminsNow: number): string | null {
  if (adminsNow < ADMINS_WITHOUT_NOTE) return null;
  return `This clinic already has ${adminsNow} admins. An admin can see pay, change settings and delete data. If they don't need all that, pick another role.`;
}

export function countAdmins(members: readonly { role: string }[] | null | undefined): number {
  return (members ?? []).filter((m) => m.role === 'admin').length;
}
