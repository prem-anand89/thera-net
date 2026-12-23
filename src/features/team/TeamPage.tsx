import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { SetupProgressBar } from '@/features/setup/SetupProgressBar';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { TeamLeavePage } from '@/features/leave/TeamLeavePage';
import { useTeamLeaveNav } from '@/features/leave/useTeamLeaveNav';
import { ShiftAssignmentsSection } from '@/features/settings/ShiftAssignmentsSection';
import { ShiftTemplatesSection } from '@/features/settings/ShiftTemplatesSection';
import { Therapists } from '@/features/settings/TeamSection';
import type { PeopleFilter } from '@/features/team/people/peopleRows';
import { ApprovalsButton, ApprovalsPanel } from './approvals/ApprovalsPanel';
import { AttendanceTab } from './attendance/AttendanceTab';
import { TEAM_TAB_LABELS, clinicOpenNow, resolveTeamTab, teamTabsFor, type TeamTab } from './teamTabs';
import { useTeamHours } from './useTeamHours';

/**
 * Team: one page for the clinic's people. Everything waiting on a decision is behind one Approvals button beside the tabs
 * (leave, clock times, comp-off, shift requests), so no tab carries its own count. Tabs: Leave (HR on), Shifts (the usual week and shift requests; only when the clinic has more than one set of hours) and
 * Staff (the directory of people, logins and support staff). Guarded by permission, typed URLs
 * included: any admin may open it; a manager only with HR on; everyone else goes to the Workspace. Inviting, roles and
 * removing people stay admin-only: a manager sees the list and works with hours.
 */
export function TeamPage({
  tab,
  filter,
  fromSetup,
  openApprovals,
  onApprovalsClosed,
  onTabChange,
  onFilterChange,
}: {
  tab?: string;
  /** The People list filter, kept in the URL. */
  filter?: string;
  /** Opened from the setup checklist: shows the way back and the setup progress, as Settings does. */
  fromSetup?: boolean;
  /** Arrived from a link that asks for the Approvals list (`?approvals=true`); closing it clears the link. */
  openApprovals?: boolean;
  onApprovalsClosed?: () => void;
  onTabChange: (next: TeamTab) => void;
  onFilterChange?: (next: PeopleFilter) => void;
}) {
  const clinic = useClinic();
  const navigate = useNavigate();
  const { canManageHr, isAdmin, role, entitlementsLoading } = usePermissions();
  const { pending, waiting } = useTeamLeaveNav(clinic, role);
  const { showHours, pendingShifts } = useTeamHours(clinic.id);

  const [approvalsOpen, setApprovalsOpen] = useState(Boolean(openApprovals));
  useEffect(() => {
    if (openApprovals) setApprovalsOpen(true);
  }, [openApprovals]);

  // Wait for the plan and role to load so a refresh on /team never bounces a valid admin.
  if (role === 'unknown' || entitlementsLoading) return null;
  if (!isAdmin && !canManageHr) return <Navigate to="/workspace" replace />;

  const tabs = teamTabsFor({ hr: canManageHr, hours: showHours });
  const active = resolveTeamTab(tab, tabs, pending > 0, clinicOpenNow(clinic));
  const waitingTotal = (canManageHr ? pending + waiting : 0) + pendingShifts;
  const closeApprovals = () => {
    setApprovalsOpen(false);
    if (openApprovals) onApprovalsClosed?.();
  };
  return (
    <div className="space-y-4">
      {/* The header's Team item is the visible title, as on Ledger; the heading stays for screen readers. */}
      <h1 className="sr-only">Team</h1>
      {fromSetup && (
        <div className="flex justify-end">
          <Link
            to="/setup"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--teal-light)] px-3 py-1 text-sm font-medium text-[var(--teal-strong)] hover:bg-[var(--teal)]/20"
          >
            ← Back to setup
          </Link>
        </div>
      )}
      {fromSetup && <SetupProgressBar clinicId={clinic.id} />}
      {(tabs.length > 1 || waitingTotal > 0) && (
        <div className="flex items-center justify-between gap-2">
          {tabs.length > 1 ? (
            // The same pill tabs as Ledger.
            <div role="tablist" aria-label="Team sections" className="hide-scrollbar flex w-fit min-w-0 gap-0.5 overflow-x-auto rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 sm:gap-1 sm:p-1">
              {tabs.map((t) => {
                const selected = active === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={`whitespace-nowrap rounded-full px-1.5 py-1 text-xs font-medium transition-colors min-[380px]:px-2.5 sm:px-4 sm:py-1.5 sm:text-sm ${selected ? 'bg-[var(--teal)] text-white shadow-sm' : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'}`}
                    onClick={() => onTabChange(t)}
                  >
                    {TEAM_TAB_LABELS[t]}
                  </button>
                );
              })}
            </div>
          ) : (
            <span />
          )}
          <ApprovalsButton count={waitingTotal} onClick={() => setApprovalsOpen(true)} />
        </div>
      )}
      {approvalsOpen && <ApprovalsPanel clinic={clinic} hr={canManageHr} onClose={closeApprovals} />}
      {active === 'attendance' && <AttendanceTab onOpenStaff={() => onTabChange('people')} />}
      {active === 'leave' && <TeamLeavePage />}
      {active === 'people' && <Therapists canAdmin={isAdmin} canManageHr={canManageHr} filter={filter} onFilterChange={onFilterChange} />}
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
