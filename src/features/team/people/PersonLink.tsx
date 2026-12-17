import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/** A person's name as a link to their Team page (a therapist's or a support-staff member's). Plain text when neither id is known. */
export function PersonLink({ therapistId, staffId, className, children }: { therapistId?: string | null; staffId?: string | null; className?: string; children: ReactNode }) {
  const cls = className ?? 'underline-offset-2 hover:text-[var(--teal)] hover:underline';
  if (therapistId) return <Link to="/team/therapists/$id" params={{ id: therapistId }} className={cls}>{children}</Link>;
  if (staffId) return <Link to="/team/staff/$id" params={{ id: staffId }} className={cls}>{children}</Link>;
  return <>{children}</>;
}
