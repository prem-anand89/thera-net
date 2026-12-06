import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '@/components/Button';
import { inputCls } from '@/components/ui';
import { referrerLabel, referrerState, searchReferrers } from '@/domain/patientReferral';
import { repos } from '@/services';
import type { Patient } from '@/domain/types';

/**
 * "Referring patient" picker for a source flagged `isPatientReferral` (R1). Finds a registered patient of this clinic by
 * name, Patient ID or phone; the patient being edited is never offered. A picked patient shows as a chip with Clear. When
 * the referrer is not registered, the form's free-text detail field (shown by the caller) is the fallback.
 */
export function ReferringPatientPicker({
  clinicId,
  selectedId,
  excludeId,
  onChange,
  disabled = false,
  inputId,
}: {
  clinicId: string;
  /** The picked referrer's patient id, '' for none. */
  selectedId: string;
  /** The patient being edited (never their own referrer). */
  excludeId?: string | null;
  onChange: (patientId: string) => void;
  disabled?: boolean;
  inputId?: string;
}) {
  const [query, setQuery] = useState('');
  const patients = useLiveQuery(() => repos.patients.list(clinicId), [clinicId]);
  const byId = useMemo(() => new Map((patients ?? []).map((p: Patient) => [p.id, p])), [patients]);
  const matches = useMemo(
    () => searchReferrers(patients ?? [], query, { excludeId }),
    [patients, query, excludeId]
  );

  if (selectedId) {
    const state = referrerState(selectedId, (id) => byId.get(id));
    const picked = state.kind === 'found' || state.kind === 'archived' ? state.patient : null;
    return (
      <div
        data-testid="referrer-chip"
        className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-sm"
      >
        <span className="min-w-0 truncate text-[var(--ink)]">
          {referrerLabel(state)}
          {picked && <span className="font-num text-xs text-[var(--muted)]"> · {picked.mrno}</span>}
        </span>
        {!disabled && (
          <Button
            type="button"
            onClick={() => onChange('')}
            className="shrink-0 text-xs font-semibold text-[var(--teal)] hover:underline"
            aria-label="Clear referring patient"
          >
            Clear
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <input
        id={inputId}
        type="search"
        className={inputCls}
        placeholder="Search a registered patient by name, ID or phone"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={disabled}
        autoComplete="off"
      />
      {query.trim() && (
        <ul
          aria-label="Matching patients"
          className="max-h-48 divide-y divide-[var(--border)]/60 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[var(--muted)]">
              No registered patient found. Type their name below instead.
            </li>
          ) : (
            matches.map((p) => (
              <li key={p.id}>
                <Button
                  type="button"
                  onClick={() => {
                    onChange(p.id);
                    setQuery('');
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-[var(--paper)]"
                >
                  <span className="min-w-0 truncate text-[var(--ink)]">{p.name}</span>
                  <span className="font-num shrink-0 text-xs text-[var(--muted)]">{p.mrno}</span>
                </Button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
