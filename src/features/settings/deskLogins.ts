/**
 * "The desk" = a login that works the counter and is not treating patients: front desk, or a manager with no active
 * therapist row of their own. Settings uses it to offer billing-staff mode with the first hire and to warn when the
 * last desk login is about to go while that mode is on. (The server-side `clinic_has_desk` answers the same question
 * for people who can't read the member list.)
 */
export interface DeskMemberInput {
  userId: string;
  role: string;
}

export interface DeskTherapistInput {
  userId?: string | null;
  active?: boolean;
}

export function isDeskLogin(member: DeskMemberInput, therapists: readonly DeskTherapistInput[]): boolean {
  if (member.role === 'front_desk') return true;
  if (member.role !== 'manager') return false;
  return !therapists.some((t) => t.userId === member.userId && t.active !== false);
}

export function deskLoginCount(members: readonly DeskMemberInput[], therapists: readonly DeskTherapistInput[]): number {
  return members.filter((m) => isDeskLogin(m, therapists)).length;
}

/** True when this member is the only desk login (so removing or re-roling them leaves the clinic with none). */
export function isLastDeskLogin(
  member: DeskMemberInput,
  members: readonly DeskMemberInput[],
  therapists: readonly DeskTherapistInput[]
): boolean {
  return isDeskLogin(member, therapists) && deskLoginCount(members, therapists) <= 1;
}

export const LAST_DESK_WARNING =
  'This is the last front desk login. Check in will be hidden. Admins and managers can still take payments.';
