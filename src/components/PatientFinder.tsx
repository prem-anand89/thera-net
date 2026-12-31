import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { repos } from '@/services';
import { inputCls, SheetDialog, btnSecondary } from '@/components/ui';
import { findPatients } from '@/domain/patientSearch';

const LIMIT = 8;

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.8" />
      <path d="M13.5 13.5L18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Find a patient from anywhere. `icon` is the small button in the top bar (iPad and computer); `bar` is the slim search
 * box at the top of the phone's Workspace. Both open the same window: type a name, patient ID or phone number, tap the
 * person, and their page opens. The people are the ones already on this device, so it also works offline.
 */
export function PatientFinder({ look }: { look: 'icon' | 'bar' }) {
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
          className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-left text-sm text-[var(--muted)] sm:hidden"
          onClick={() => setOpen(true)}
        >
          <SearchIcon />
          Find a patient
        </button>
      )}
      {open && <FinderSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function FinderSheet({ onClose }: { onClose: () => void }) {
  const clinic = useClinic();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const found = useMemo(() => findPatients(patients ?? [], query), [patients, query]);
  const shown = found.slice(0, LIMIT);

  function go(patientId: string) {
    onClose();
    void navigate({ to: '/patients/$patientId', params: { patientId } });
  }

  return (
    <SheetDialog
      open
      title="Find a patient"
      onClose={onClose}
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Close
        </button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Enter opens the person only when there is no doubt who is meant.
          if (found.length === 1) go(found[0].id);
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
      {query.trim() !== '' && patients !== undefined && found.length === 0 && (
        <p className="mt-3 text-sm text-[var(--muted)]">No patient found. Try part of the name, or the last digits of the phone number.</p>
      )}
      <ul className="mt-2 divide-y divide-[var(--border)]">
        {shown.map((p) => (
          <li key={p.id}>
            <button type="button" className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm hover:bg-[var(--paper)]" onClick={() => go(p.id)}>
              <span className="min-w-0 truncate font-medium text-[var(--ink)]">{p.name}</span>
              <span className="shrink-0 font-num text-xs text-[var(--muted)]">{[p.mrno, p.phone].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length > LIMIT && <p className="mt-2 text-xs text-[var(--muted)]">{found.length - LIMIT} more. Type a little more to narrow it down.</p>}
    </SheetDialog>
  );
}
