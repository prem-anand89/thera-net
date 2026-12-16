/**
 * What the signed-in user may do to a saved visit — mirrors the database policies (visits / lines /
 * shares): admin and front desk may correct any visit, a therapist only their own (as the visit's
 * primary); an assisting therapist who isn't the primary can change nothing. Deleting stays admin or
 * the primary, and only before invoicing. Display-level only; RLS is the real boundary.
 */
export function visitPermissions(args: {
  isAdmin: boolean;
  isFrontDesk: boolean;
  isManager?: boolean;
  myTherapistId: string | undefined;
  visitTherapistId: string;
  invoiced: boolean;
}): { canModify: boolean; canDelete: boolean; isOwn: boolean } {
  const isOwn = Boolean(args.myTherapistId) && args.visitTherapistId === args.myTherapistId;
  return {
    canModify: args.isAdmin || args.isFrontDesk || Boolean(args.isManager) || isOwn,
    canDelete: !args.invoiced && (args.isAdmin || isOwn),
    isOwn,
  };
}

/**
 * The person who logged a visit may remove it again, but only the same day, before any invoice, payment or
 * completed clinical note. Mirrors the server rule (guard_visit_soft_delete), which is the real boundary.
 */
export function canRemoveMistakenLog(args: {
  userId: string | null | undefined;
  createdBy: string | null | undefined;
  visitDate: string;
  /** The clinic's today (yyyy-mm-dd), from clinicToday(). */
  today: string;
  invoiced: boolean;
  collectedPaise: number;
  hasCompletedNote: boolean;
}): boolean {
  return (
    Boolean(args.userId) &&
    args.createdBy === args.userId &&
    args.visitDate === args.today &&
    !args.invoiced &&
    args.collectedPaise <= 0 &&
    !args.hasCompletedNote
  );
}
