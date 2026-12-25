import { Navigate } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { Therapists } from '@/features/settings/TeamSection';
import type { PersonKind } from './people/peopleRows';

/**
 * One person's page, under Team. Same guard as the Team page, typed URLs included: any admin, a manager only with HR on,
 * everyone else to the Workspace. A missing id, or someone from another clinic, reads "not found" inside.
 */
export function PersonRoutePage({ kind, id, filter, invite }: { kind: PersonKind; id: string; filter?: string; invite?: boolean }) {
  const clinic = useClinic();
  const { canManageHr, isAdmin, role, entitlementsLoading } = usePermissions();
  if (role === 'unknown' || entitlementsLoading) return null;
  if (!isAdmin && !canManageHr) return <Navigate to="/workspace" replace />;
  return <Therapists key={`${clinic.id}:${kind}:${id}`} canAdmin={isAdmin} canManageHr={canManageHr} filter={filter} startInvite={invite} person={{ kind, id }} />;
}
