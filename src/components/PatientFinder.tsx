import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { repos } from '@/services';
import { inputCls } from '@/components/ui';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { clinicToday } from '@/domain/clinicRegion';
import { appointmentStartsOnDate } from '@/domain/schedule';
import { findPatients } from '@/domain/patientSearch';
import type { Patient } from '@/domain/types';

const LIMIT = 8;
const BACK_TO: readonly PatientProfileBackTarget[] = ['/workspace', '/schedule', '/ledger'];

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.8" />
      <path d="M13.5 13.5L18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Find a patient from anywhere. `icon` is the small button in the top bar (iPad and computer); `phone` is the one
 * beside the greeting on the phone's Workspace. Both open the same window: today's patients to start with, then whoever
 * matches the name, patient ID or phone number typed; tap the person and their page opens. The people are the ones already on this device, so it also works offline.
 */
export function PatientFinder({ look }: { look: 'icon' | 'phone' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {look === 'icon' ? (
        <button
          type="button"
          aria-label="Find a patient"
          title="Find a patient"
          className="hidden min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)] sm:flex"
          onClick={() => setOpen(true)}
        >
          <SearchIcon />
        </button>
      ) : (
        <button
          type="button"
          aria-label="Find a patient"
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--muted)] before:absolute before:-inset-1 before:content-[''] sm:hidden"
          onClick={() => setOpen(true)}
        >
          <SearchIcon />
        </button>
      )}
      {open && <FinderSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function FinderSheet({ onClose }: { onClose: () => void }) {
  const clinic = useClinic();
  const navigate = useNavigate();
  // The patient's page goes back to the screen the search was opened on.
  const from = useRouterState({ select: (s) => BACK_TO.find((p) => s.location.pathname.startsWith(p)) });
  const [query, setQuery] = useState('');
  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  // Who is most likely meant before a letter is typed: everyone booked or seen today, by time.
  const todays = useLiveQuery(async () => {
    const day = clinicToday(clinic);
    const [appointments, visits] = await Promise.all([
      repos.appointments.listByClinic(clinic.id),
      repos.visits.list({ clinicId: clinic.id, from: day, to: day }),
    ]);
    const booked = appointments
      .filter((a) => a.patientId && a.status !== 'cancelled' && appointmentStartsOnDate(a, day))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .map((a) => a.patientId!);
    return [...new Set([...booked, ...visits.filter((v) => !v.deleted).map((v) => v.patientId)])];
  }, [clinic.id]);
  const typed = query.trim() !== '';
  const found = useMemo(() => {
    if (typed) return findPatients(patients ?? [], query);
    const byId = new Map((patients ?? []).filter((p) => !p.deletedAt).map((p) => [p.id, p]));
    return (todays ?? []).map((id) => byId.get(id)).filter((p): p is Patient => p !== undefined);
  }, [patients, todays, typed, query]);
  const shown = typed ? found.slice(0, LIMIT) : found;
  const panelRef = useDialogBehavior<HTMLDivElement>(true, onClose);

  function go(patientId: string) {
    onClose();
    void navigate({ to: '/patients/$patientId', params: { patientId }, search: from ? { from } : {} });
  }

  // From the top and one size throughout: a phone's keyboard comes up from the bottom, and nothing moves while typing.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-[var(--ink)]/40 sm:p-4 sm:pt-20" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Find a patient"
        className="flex h-dvh w-full min-w-0 flex-col bg-[var(--surface)] pt-[env(safe-area-inset-top)] sm:h-[min(30rem,calc(100dvh-6rem))] sm:max-w-md sm:rounded-2xl sm:pt-0 sm:shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-1 border-b border-[var(--border)] py-2.5 pl-4 pr-1">
          <form
            className="min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              // Enter opens the person only when there is no doubt who is meant.
              if (typed && found.length === 1) go(found[0].id);
            }}
          >
            <input
              autoFocus
              type="search"
              autoComplete="off"
              className={inputCls}
              placeholder="Name, patient ID or phone"
              aria-label="Name, patient ID or phone"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          <button type="button" className="min-h-11 shrink-0 px-3 text-sm font-medium text-[var(--teal)]" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {!typed && todays !== undefined && patients !== undefined && (
            <p className="pt-3 text-xs font-medium text-[var(--muted)]">{found.length > 0 ? "Today's patients" : 'Type a name, patient ID or phone number.'}</p>
          )}
          {typed && patients !== undefined && found.length === 0 && (
            <p className="mt-3 text-sm text-[var(--muted)]">No patient found. Try part of the name, or the last digits of the phone number.</p>
          )}
          <ul className="divide-y divide-[var(--border)]">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-[var(--paper)]" onClick={() => go(p.id)}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[var(--ink)]">{p.name}</span>
                    {p.phone && <span className="block font-num text-xs text-[var(--muted)]">{p.phone}</span>}
                  </span>
                  <span className="shrink-0 font-num text-xs text-[var(--muted)]">{p.mrno}</span>
                </button>
              </li>
            ))}
          </ul>
          {found.length > shown.length && <p className="mt-2 text-xs text-[var(--muted)]">{found.length - shown.length} more. Type a little more to narrow it down.</p>}
        </div>
      </div>
    </div>,
    document.body
  );
}
