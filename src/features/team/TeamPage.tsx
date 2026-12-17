import { Navigate } from '@tanstack/react-router';
import { Segmented } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { TeamLeavePage } from '@/features/leave/TeamLeavePage';
import { useTeamLeaveNav } from '@/features/leave/useTeamLeaveNav';
import { TodayTab } from './TodayTab';
import { resolveTeamTab, teamTabsFor, type TeamTab } from './teamTabs';

/**
 * Team: one page for the clinic's people. Phase A has the two HR tabs (Today, Leave); People and Hours move in from
 * Settings in Phase B. Guarded by permission, typed URLs included: an admin or manager with HR on may open it, an admin
 * without HR goes to Settings → Team (where the team screens still are), anyone else to the Workspace.
 */
export function TeamPage({ tab, onTabChange }: { tab?: string; onTabChange: (next: TeamTab) => void }) {
  const clinic = useClinic();
  const { canManageHr, isAdmin, role, entitlementsLoading } = usePermissions();
  const { pending } = useTeamLeaveNav(clinic, role);

  // Wait for the plan and role to load so a refresh on /team never bounces a valid admin.
  if (role === 'unknown' || entitlementsLoading) return null;
  if (!canManageHr) return isAdmin ? <Navigate to="/settings" search={{ tab: 'team' }} replace /> : <Navigate to="/workspace" replace />;

  const tabs = teamTabsFor({ hr: true });
  const active = resolveTeamTab(tab, tabs);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Team</h1>
      {tabs.length > 1 && (
        <Segmented
          label="Team sections"
          options={tabs.map((t) => ({ value: t, label: t === 'today' ? 'Today' : 'Leave', badge: t === 'leave' ? pending : undefined }))}
          value={active}
          onChange={onTabChange}
        />
      )}
      {active === 'today' ? <TodayTab onOpenLeave={() => onTabChange('leave')} /> : <TeamLeavePage />}
    </div>
  );
}
