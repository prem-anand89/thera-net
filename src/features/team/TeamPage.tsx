import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { SetupProgressBar } from '@/features/setup/SetupProgressBar';
import { useClinic } from '@/app/clinicContext';
import { useMediaQuery } from '@/components/useMediaQuery';
import { usePermissions } from '@/app/usePermissions';
import { TeamLeavePage } from '@/features/leave/TeamLeavePage';
import { useTeamLeaveNav } from '@/features/leave/useTeamLeaveNav';
import { ShiftAssignmentsSection } from '@/features/settings/ShiftAssignmentsSection';
import { ShiftTemplatesSection } from '@/features/settings/ShiftTemplatesSection';
import { Therapists } from '@/features/settings/TeamSection';
import type { PeopleFilter } from '@/features/team/people/peopleRows';
import { ApprovalsButton, ApprovalsPanel, ApprovalsSide } from './approvals/ApprovalsPanel';
import { AttendanceRulesCard } from './attendance/AttendanceRulesCard';
import { AttendanceTab } from './attendance/AttendanceTab';
import { TEAM_TAB_LABELS, clinicOpenNow, resolveTeamTab, teamTabsFor, type TeamTab } from './teamTabs';
import { useTeamHours } from './useTeamHours';

/** Room for the list beside a tab without squeezing it (the `wide` breakpoint). */
const WIDE = '(min-width: 80rem)';
/** Set when someone hides the open list on this device; pressing Approvals clears it. */
const HIDDEN_KEY = 'thera.approvals.hidden';
const readHidden = () => {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Team: one page for the clinic's people. Everything waiting on a decision is in one Approvals list (leave, clock times,
 * comp-off, shift requests), so no tab carries its own count: open beside the tabs on a wide screen while something waits,
 * behind the Approvals button otherwise. Tabs with HR on: Attendance (today, with the weekly shifts under it), Leave and Staff
 * (the directory of people, logins and support staff). Without HR: Shifts (when the clinic has more than one set of hours) and Staff. Guarded by permission, typed URLs
 * included: any admin may open it; a manager only with HR on; everyone else goes to the Workspace. Inviting, roles and
 * removing people stay admin-only: a manager sees the list and works with hours.
 */
export function TeamPage({
  tab,
  filter,
  fromSetup,
  openApprovals,
  openRules,
  onRulesOpened,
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
  /** Arrived from Settings for the leave and attendance rules (`?card=rules`): opens that card once the page is ready. */
  openRules?: boolean;
  onRulesOpened?: () => void;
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

  // An older link to the Shifts tab: they are under today's table now, so bring them into view (once).
  const [toShifts, setToShifts] = useState(tab === 'hours' && !openApprovals);
  const onRevealed = useCallback(() => setToShifts(false), []);

  // The rules card is at the foot of Attendance, so wait for what is above it before bringing it into view.
  const [attendanceReady, setAttendanceReady] = useState(false);
  const onAttendanceReady = useCallback(() => setAttendanceReady(true), []);

  const wide = useMediaQuery(WIDE);
  const [hidden, setHidden] = useState(readHidden);
  const waitingTotal = (canManageHr ? pending + waiting : 0) + pendingShifts;
  // The list has read everything and nothing waits, though the count (refreshed on its own timer) still says so.
  const [listEmpty, setListEmpty] = useState(false);
  useEffect(() => setListEmpty(false), [waitingTotal]);
  const onListEmpty = useCallback(() => setListEmpty(true), []);

  // Wait for the plan and role to load so a refresh on /team never bounces a valid admin.
  if (role === 'unknown' || entitlementsLoading) return null;
  if (!isAdmin && !canManageHr) return <Navigate to="/workspace" replace />;

  const tabs = teamTabsFor({ hr: canManageHr, hours: showHours });
  const active = resolveTeamTab(tab, tabs, pending > 0, clinicOpenNow(clinic));
  const beside = wide && waitingTotal > 0 && !listEmpty && (!hidden || approvalsOpen);
  const remember = (next: boolean) => {
    setHidden(next);
    try {
      if (next) localStorage.setItem(HIDDEN_KEY, '1');
      else localStorage.removeItem(HIDDEN_KEY);
    } catch {
      // Not remembered on this device; it still applies now.
    }
  };
  const openList = () => {
    if (wide) remember(false);
    // With nothing to keep beside the page, the button opens the list over it, which says so.
    if (!wide || waitingTotal === 0 || listEmpty) setApprovalsOpen(true);
  };
  const closeApprovals = () => {
    setApprovalsOpen(false);
    if (openApprovals) onApprovalsClosed?.();
  };
  /** The usual week and its shift types: under today's table (`folding`), or a tab of their own without HR. */
  const shifts = (folding: boolean) => (
    <>
      {/* Settings is admin-only, so a manager gets the clinic-hours line as plain text. */}
      <ShiftAssignmentsSection
        folding={folding}
        reveal={folding && toShifts}
        onRevealed={onRevealed}
        onOpenClinicHours={isAdmin ? () => void navigate({ to: '/settings', search: { tab: 'booking' } }) : undefined}
      />
      <ShiftTemplatesSection folding={folding} />
    </>
  );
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
          {!beside && <ApprovalsButton count={waitingTotal} onClick={openList} />}
        </div>
      )}
      {approvalsOpen && !beside && <ApprovalsPanel clinic={clinic} hr={canManageHr} onClose={closeApprovals} />}
      {/* The tab keeps its place in the tree either way, so nothing in it resets when the list comes and goes. */}
      <div className={beside ? 'grid grid-cols-[minmax(0,1fr)_21rem] items-start gap-6' : ''}>
        <div className="min-w-0 space-y-4">
          {active === 'attendance' && (
            <>
              <AttendanceTab onOpenStaff={() => onTabChange('people')} shifts={showHours ? shifts(true) : undefined} onReady={onAttendanceReady} />
              {/* Outside the tab, so switching between Today and Month keeps what is typed in it. */}
              {isAdmin && <AttendanceRulesCard startClosed reveal={Boolean(openRules) && attendanceReady} onRevealed={onRulesOpened} />}
            </>
          )}
          {active === 'leave' && <TeamLeavePage />}
          {active === 'people' && <Therapists canAdmin={isAdmin} canManageHr={canManageHr} filter={filter} onFilterChange={onFilterChange} />}
          {active === 'hours' && shifts(false)}
        </div>
        {beside && (
          <ApprovalsSide
            clinic={clinic}
            hr={canManageHr}
            count={waitingTotal}
            boxed={active === 'hours'}
            onEmpty={onListEmpty}
            onHide={() => {
              remember(true);
              closeApprovals();
            }}
          />
        )}
      </div>
    </div>
  );
}
