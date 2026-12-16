import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { leaveConflictMessage } from '@/domain/bookingMessages';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveRequest } from '@/domain/leave';
import { isActiveAppointmentStatus } from '@/domain/appointmentStatus';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm, notify } from '@/lib/notify';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { btnPrimary, ErrorNote, SectionCard, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { LeaveSheet } from './LeaveSheet';
import { LeaveStatusPill } from './LeaveStatusPill';
import { useLeavePeople } from './useLeavePeople';

/**
 * Team & Leave (admin and manager, when HR is on): requests waiting for a decision, leave coming up, and Record leave for
 * anyone, including support staff. Nobody decides their own leave (the server refuses it too). After approving a
 * therapist's leave, any booked appointments that fall on those days are listed to move; nothing is cancelled for you.
 */
export function TeamLeavePage() {
  const clinic = useClinic();
  const { session } = useSession();
  const { canManageHr, isAdmin } = usePermissions();
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const people = useLeavePeople(clinic, true);
  const [rows, setRows] = useState<LeaveRequest[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [rescue, setRescue] = useState<LeaveRequest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await leaveService.list(clinic.id));
      setError(null);
    } catch (e) {
      setRows([]);
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of people ?? []) map.set(p.key, p.label);
    return (r: LeaveRequest) => map.get(r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`) ?? 'Someone';
  }, [people]);
  // Nobody decides or changes their own leave except an admin (the server enforces the same rule).
  const ownBlocked = (r: LeaveRequest) => {
    const p = (people ?? []).find((x) => x.key === (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`));
    return !isAdmin && Boolean(p?.userId && p.userId === session?.user?.id);
  };

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function decide(r: LeaveRequest, approve: boolean) {
    if (!approve) {
      const ok = await askConfirm({ title: `Not approve ${nameOf(r)}'s leave?`, message: `${leaveRangeLabel(r.startDate, r.endDate)} · ${leaveDaysLabel(r.days)}.`, confirmLabel: 'Not approve', destructive: true });
      if (!ok) return;
    }
    await run(r.id, async () => {
      await leaveService.decide(r.id, approve);
      if (approve && r.therapistId) setRescue(r);
    });
  }

  async function cancel(r: LeaveRequest) {
    const ok = await askConfirm({ title: `Cancel ${nameOf(r)}'s leave?`, message: `${leaveRangeLabel(r.startDate, r.endDate)} · ${leaveDaysLabel(r.days)}. Their days become working days again.`, confirmLabel: 'Cancel leave', cancelLabel: 'Keep', destructive: true });
    if (ok) await run(r.id, () => leaveService.cancel(r.id));
  }

  async function shorten(r: LeaveRequest) {
    const days = r.dayList.map((d) => d.date).sort();
    if (days.length < 2) return notify.info('That leave is a single day. Cancel it instead.');
    const lastKept = days[days.length - 2];
    const ok = await askConfirm({ title: `Shorten ${nameOf(r)}'s leave?`, message: `The last leave day becomes ${leaveRangeLabel(lastKept, lastKept)}; the days after it become working days again.`, confirmLabel: 'Shorten' });
    if (ok) await run(r.id, () => leaveService.shorten(r.id, lastKept));
  }

  if (!canManageHr) return <p className="text-sm text-[var(--muted)]">Team leave is for admins and managers when HR is turned on.</p>;
  const pending = (rows ?? []).filter((r) => r.status === 'pending');
  const upcoming = (rows ?? []).filter((r) => r.status === 'approved' && r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = (rows ?? []).filter((r) => (r.status === 'approved' && r.endDate < today) || r.status === 'rejected' || r.status === 'withdrawn' || r.status === 'cancelled').slice(0, 30);

  const row = (r: LeaveRequest, actions: React.ReactNode) => (
    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--ink)]">
          {nameOf(r)} · {leaveRangeLabel(r.startDate, r.endDate)} · {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
        </p>
        <p className="text-xs text-[var(--muted)]">
          {leaveTypeLabel(r.leaveType, india)}
          {r.reason ? ` · ${r.reason}` : ''}
        </p>
      </div>
      <div className="flex items-center gap-2">{actions}</div>
    </li>
  );

  return (
    <div className="space-y-4">
      <SectionCard
        title="Team & Leave"
        action={
          <button type="button" className={btnPrimary} onClick={() => setLogOpen(true)} disabled={!people}>
            Record leave
          </button>
        }
      >
        {error && <ErrorNote message={error} />}
        {rows === undefined && <p className="text-sm text-[var(--muted)]">Loading…</p>}
        {rows && (
          <>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Waiting for approval ({pending.length})</h3>
            {pending.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--muted)]">Nothing is waiting.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {pending.map((r) =>
                  row(
                    r,
                    ownBlocked(r) ? (
                      <span className="text-xs text-[var(--muted)]">Another admin or manager has to decide this</span>
                    ) : (
                      <>
                        <button type="button" className={pillSmPrimary} disabled={busy === r.id} onClick={() => void decide(r, true)}>
                          Approve
                        </button>
                        <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => void decide(r, false)}>
                          Not approve
                        </button>
                      </>
                    )
                  )
                )}
              </ul>
            )}
            <h3 className="mt-4 text-sm font-semibold text-[var(--ink)]">Coming up ({upcoming.length})</h3>
            {upcoming.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--muted)]">No approved leave ahead.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {upcoming.map((r) =>
                  row(
                    r,
                    ownBlocked(r) ? (
                      <LeaveStatusPill status={r.status} />
                    ) : (
                      <>
                        {r.therapistId && (
                          <button type="button" className={pillSmAccent} onClick={() => setRescue(r)}>
                            Appointments
                          </button>
                        )}
                        {r.dayList.length > 1 && (
                          <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => void shorten(r)}>
                            Shorten
                          </button>
                        )}
                        <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => void cancel(r)}>
                          Cancel
                        </button>
                      </>
                    )
                  )
                )}
              </ul>
            )}
            {past.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--ink)]">Earlier ({past.length})</summary>
                <ul className="divide-y divide-[var(--border)]">{past.map((r) => row(r, <LeaveStatusPill status={r.status} />))}</ul>
              </details>
            )}
          </>
        )}
      </SectionCard>
      <LeaveSheet open={logOpen} clinic={clinic} people={people ?? []} mode="log" onClose={() => setLogOpen(false)} onSaved={() => void load()} />
      <LeaveConflicts request={rescue} name={rescue ? nameOf(rescue) : ''} clinicName={clinic.name} onClose={() => setRescue(null)} />
    </div>
  );
}

/** Booked appointments on an approved therapist leave: move them yourself (Schedule) or message the patient. */
function LeaveConflicts({ request, name, clinicName, onClose }: { request: LeaveRequest | null; name: string; clinicName: string; onClose: () => void }) {
  const appointments = useLiveQuery(() => (request?.therapistId ? repos.appointments.listByClinic(request.clinicId) : []), [request?.id]);
  if (!request) return null;
  const blocked = new Map(request.dayList.map((d) => [d.date, d.part]));
  const hits = (appointments ?? [])
    .filter((a) => a.therapistId === request.therapistId && isActiveAppointmentStatus(a.status) && !a.visitId && blocked.has(a.scheduledAt.slice(0, 10)))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return (
    <SectionCard title={`${name}'s leave: appointments to move`} action={<button type="button" className={pillSmNeutral} onClick={onClose}>Done</button>}>
      {appointments === undefined ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : hits.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">No booked appointments fall on these days.</p>
      ) : (
        <>
          <p className="mb-2 text-sm text-[var(--muted)]">These stay booked until you move them. Nothing is cancelled for you.</p>
          <ul className="divide-y divide-[var(--border)]">
            {hits.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm text-[var(--ink)]">
                  {a.patientName} · {new Date(a.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </span>
                <span className="flex gap-2">
                  <Link to="/schedule" search={{ date: a.scheduledAt.slice(0, 10), appointment: a.id }} className={pillSmAccent}>
                    Move
                  </Link>
                  {a.patientPhone && (
                    <button
                      type="button"
                      className={pillSmNeutral}
                      onClick={() => openPatientWhatsAppChat(leaveConflictMessage({ patientName: a.patientName, clinicName, scheduledAt: a.scheduledAt, therapistName: name }), a.patientPhone)}
                    >
                      Message
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </SectionCard>
  );
}
