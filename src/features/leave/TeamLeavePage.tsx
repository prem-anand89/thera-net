import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { leaveConflictMessage } from '@/domain/bookingMessages';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveRequest } from '@/domain/leave';
import { toLocalDateStr } from '@/domain/schedule';
import type { Appointment } from '@/domain/types';
import { isActiveAppointmentStatus } from '@/domain/appointmentStatus';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm, notify } from '@/lib/notify';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { btnPrimary, ErrorNote, SectionCard, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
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
  // The leave whose booked appointments are open under its row (opened by the count button, and after approving).
  const [openMove, setOpenMove] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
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

  async function decide(r: LeaveRequest, approve: boolean, note?: string) {
    await run(r.id, async () => {
      await leaveService.decide(r.id, approve, note);
      if (approve && r.therapistId) setOpenMove(r.id);
      setDeclining(null);
      setDeclineNote('');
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
  const awayToday = upcoming.filter((r) => r.dayList.some((d) => d.date === today));

  /** Booked appointments of that therapist on the leave's days (nothing is cancelled for you). */
  const hitsFor = (r: LeaveRequest): Appointment[] => {
    if (!r.therapistId || !appointments) return [];
    const days = new Set(r.dayList.map((d) => d.date));
    return appointments
      .filter((a) => a.therapistId === r.therapistId && isActiveAppointmentStatus(a.status) && !a.visitId && days.has(toLocalDateStr(new Date(a.scheduledAt))))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  };
  /** Other people already off on any of this request's days (so the approver sees a clash before deciding). */
  const alsoAway = (r: LeaveRequest): string[] => {
    const mine = new Set(r.dayList.map((d) => d.date));
    const names = new Set<string>();
    for (const o of rows ?? []) {
      if (o.id === r.id || o.status !== 'approved') continue;
      if (o.dayList.some((d) => mine.has(d.date))) names.add(nameOf(o));
    }
    return [...names];
  };

  const meta = (r: LeaveRequest) => (
    <>
      <p className="text-sm font-medium text-[var(--ink)]">
        {nameOf(r)} · {leaveRangeLabel(r.startDate, r.endDate)} · {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
        {r.status === 'approved' && r.dayList.some((d) => d.date === today) && (
          <span className="ml-2 rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber-strong)]">Away today</span>
        )}
      </p>
      <p className="text-xs text-[var(--muted)]">{leaveTypeLabel(r.leaveType, india)}</p>
      {r.reason && <p className="text-xs text-[var(--muted)]">Reason: {r.reason}</p>}
      {r.status === 'rejected' && r.decisionNote && <p className="text-xs text-[var(--muted)]">Note: {r.decisionNote}</p>}
    </>
  );

  return (
    <div className="space-y-4">
      <SectionCard
        title="Team leave"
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
            <p className="text-sm text-[var(--muted)]">
              {awayToday.length === 0 ? 'Nobody is away today' : `Away today: ${awayToday.map(nameOf).join(', ')}`}
              {pending.length > 0 ? ` · ${pending.length} waiting for you` : ''}
            </p>

            {pending.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold text-[var(--ink)]">Waiting for approval ({pending.length})</h3>
                <ul className="divide-y divide-[var(--border)]">
                  {pending.map((r) => {
                    const clash = alsoAway(r);
                    return (
                      <li key={r.id} className="py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">{meta(r)}</div>
                          <div className="flex items-center gap-2">
                            {ownBlocked(r) ? (
                              <span className="text-xs text-[var(--muted)]">Another admin or manager has to decide this</span>
                            ) : (
                              <>
                                <button type="button" className={pillSmPrimary} disabled={busy === r.id} onClick={() => void decide(r, true)}>
                                  Approve
                                </button>
                                <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => { setDeclining(r.id); setDeclineNote(''); }}>
                                  Decline
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        {clash.length > 0 && <p className="mt-1 text-xs text-[var(--amber-strong)]">Also away on these days: {clash.join(', ')}</p>}
                        {declining === r.id && (
                          <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
                            <label className="text-xs font-medium text-[var(--ink)]" htmlFor={`decline-${r.id}`}>
                              A note for {nameOf(r)} (optional)
                            </label>
                            <textarea
                              id={`decline-${r.id}`}
                              rows={2}
                              maxLength={300}
                              value={declineNote}
                              onChange={(e) => setDeclineNote(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
                            />
                            <div className="mt-2 flex gap-2">
                              <button type="button" className={pillSmDanger} disabled={busy === r.id} onClick={() => void decide(r, false, declineNote)}>
                                Decline leave
                              </button>
                              <button type="button" className={pillSmNeutral} onClick={() => setDeclining(null)}>
                                Back
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            <h3 className="mt-4 text-sm font-semibold text-[var(--ink)]">Coming up ({upcoming.length})</h3>
            {upcoming.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--muted)]">No approved leave ahead.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {upcoming.map((r) => {
                  const hits = hitsFor(r);
                  const open = openMove === r.id;
                  return (
                    <li key={r.id} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">{meta(r)}</div>
                        <div className="flex items-center gap-2">
                          {ownBlocked(r) ? (
                            <LeaveStatusPill status={r.status} />
                          ) : (
                            <>
                              {hits.length > 0 && (
                                <button type="button" className={pillSmAccent} aria-expanded={open} onClick={() => setOpenMove(open ? null : r.id)}>
                                  {hits.length} to move
                                </button>
                              )}
                              <RowMenu
                                disabled={busy === r.id}
                                items={[
                                  ...(r.dayList.length > 1 ? [{ label: 'Shorten leave', onSelect: () => void shorten(r) }] : []),
                                  { label: 'Cancel leave', danger: true, onSelect: () => void cancel(r) },
                                ]}
                              />
                            </>
                          )}
                        </div>
                      </div>
                      {open && <MoveList hits={hits} name={nameOf(r)} clinicName={clinic.name} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {past.length > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--ink)]">Earlier ({past.length})</summary>
                <ul className="divide-y divide-[var(--border)]">
                  {past.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">{meta(r)}</div>
                      <LeaveStatusPill status={r.status} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </SectionCard>
      <LeaveSheet open={logOpen} clinic={clinic} people={people ?? []} mode="log" onClose={() => setLogOpen(false)} onSaved={() => void load()} />
    </div>
  );
}

/** A small "⋯" menu for the less common row actions (Shorten, Cancel), so the destructive one is not a loose button. */
function RowMenu({ items, disabled }: { items: { label: string; danger?: boolean; onSelect: () => void }[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" className={pillSmNeutral} aria-haspopup="menu" aria-expanded={open} aria-label="More actions" disabled={disabled} onClick={() => setOpen((v) => !v)}>
        ⋯
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 z-20 mt-1 min-w-40 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-[var(--paper)] ${item.danger ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The booked appointments on an approved therapist leave, under its row: move them (Schedule) or message the patient. */
function MoveList({ hits, name, clinicName }: { hits: Appointment[]; name: string; clinicName: string }) {
  return (
    <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
      <p className="mb-1 text-xs text-[var(--muted)]">These stay booked until you move them. Nothing is cancelled for you.</p>
      <ul className="divide-y divide-[var(--border)]">
        {hits.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm text-[var(--ink)]">
              {a.patientName} · {new Date(a.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </span>
            <span className="flex gap-2">
              <Link to="/schedule" search={{ date: toLocalDateStr(new Date(a.scheduledAt)), appointment: a.id }} className={pillSmAccent}>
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
    </div>
  );
}
