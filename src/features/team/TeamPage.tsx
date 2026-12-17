import { Navigate, useNavigate } from '@tanstack/react-router';
import { Segmented } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { TeamLeavePage } from '@/features/leave/TeamLeavePage';
import { useTeamLeaveNav } from '@/features/leave/useTeamLeaveNav';
import { ShiftAssignmentsSection } from '@/features/settings/ShiftAssignmentsSection';
import { ShiftTemplatesSection } from '@/features/settings/ShiftTemplatesSection';
import { Therapists } from '@/features/settings/TeamSection';
import { TodayTab } from './TodayTab';
import { TEAM_TAB_LABELS, resolveTeamTab, teamTabsFor, type TeamTab } from './teamTabs';
import { useTeamHours } from './useTeamHours';

/**
 * Team: one page for the clinic's people. Tabs: Today and Leave (HR on), People (the roster, logins, support staff) and
 * Hours (shifts and requests; only when the clinic has more than one set of hours). Guarded by permission, typed URLs
 * included: any admin may open it; a manager only with HR on; everyone else goes to the Workspace. Inviting, roles and
 * removing people stay admin-only: a manager sees the list and works with hours.
 */
export function TeamPage({ tab, onTabChange }: { tab?: string; onTabChange: (next: TeamTab) => void }) {
  const clinic = useClinic();
  const navigate = useNavigate();
  const { canManageHr, isAdmin, role, entitlementsLoading } = usePermissions();
  const { pending } = useTeamLeaveNav(clinic, role);
  const { showHours, pendingShifts } = useTeamHours(clinic.id);

  // Wait for the plan and role to load so a refresh on /team never bounces a valid admin.
  if (role === 'unknown' || entitlementsLoading) return null;
  if (!isAdmin && !canManageHr) return <Navigate to="/workspace" replace />;

  const tabs = teamTabsFor({ hr: canManageHr, hours: showHours });
  const active = resolveTeamTab(tab, tabs);
  const badge = (t: TeamTab) => (t === 'leave' ? pending : t === 'hours' ? pendingShifts : undefined);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Team</h1>
      {tabs.length > 1 && (
        <Segmented
          label="Team sections"
          options={tabs.map((t) => ({ value: t, label: TEAM_TAB_LABELS[t], badge: badge(t) }))}
          value={active}
          onChange={onTabChange}
        />
      )}
      {active === 'today' && <TodayTab onOpenLeave={() => onTabChange('leave')} />}
      {active === 'leave' && <TeamLeavePage />}
      {active === 'people' && <Therapists canAdmin={isAdmin} />}
      {active === 'hours' && (
        <>
          {/* Settings is admin-only, so a manager gets the clinic-hours line as plain text. */}
          <ShiftAssignmentsSection onOpenClinicHours={isAdmin ? () => void navigate({ to: '/settings', search: { tab: 'booking' } }) : undefined} />
          <ShiftTemplatesSection />
        </>
      )}
    </div>
  );
}
