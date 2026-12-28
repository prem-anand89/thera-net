import { useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { inputCls, pillSmNeutral } from '@/components/ui';
import {
  closeNames,
  normalizeReferrerName,
  referralNamesUsed,
  referrerLabel,
  referrerState,
  searchReferrers,
} from '@/domain/patientReferral';
import type { Patient } from '@/domain/types';

/**
 * "Referred by": one box for who sent this patient. It offers the clinic's own patients (when the source is a patient
 * referral), names already used for this source, and a near miss when a name looks misspelt. Whatever is typed is kept
 * as typed, so a new name needs no extra step. A picked patient is stored by id and shows as a chip.
 */
export function ReferrerField({
  inputId,
  patients,
  sourceId,
  allowPatients,
  selectedId,
  text,
  excludeId,
  onText,
  onPickPatient,
  onEnter,
  disabled = false,
}: {
  inputId: string;
  patients: readonly Patient[];
  sourceId: string;
  allowPatients: boolean;
  /** The picked referrer's patient id, '' for none. */
  selectedId: string;
  text: string;
  /** The patient being edited (never their own referrer). */
  excludeId?: string | null;
  onText: (name: string) => void;
  onPickPatient: (patientId: string) => void;
  onEnter?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (selectedId) {
    const state = referrerState(selectedId, (id) => patients.find((p) => p.id === id));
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
          <Button type="button" onClick={() => onPickPatient('')} className={pillSmNeutral} aria-label="Clear referring patient">
            Clear
          </Button>
        )}
      </div>
    );
  }

  const key = normalizeReferrerName(text);
  const used = referralNamesUsed(patients, sourceId);
  const usedHits = (key ? used.filter((u) => normalizeReferrerName(u.name).includes(key)) : used).slice(0, 5);
  const patientHits = allowPatients ? searchReferrers(patients, text, { excludeId, limit: 5 }) : [];
  const known = used.some((u) => normalizeReferrerName(u.name) === key);
  const nothing = usedHits.length === 0 && patientHits.length === 0;
  // A near miss is either a name typed before, or a patient: each patient apart, since two can share a name.
  const others = allowPatients ? patients.filter((p) => !p.deletedAt && p.id !== excludeId) : [];
  const near = key && nothing ? closeNames(text, [...new Set([...used.map((u) => u.name), ...others.map((p) => p.name)])]) : [];
  const nearNames = near.filter((name) => used.some((u) => u.name === name));
  const nearPatients = others.filter((p) => near.includes(p.name) && !nearNames.includes(p.name)).slice(0, 5);

  function pickName(name: string) {
    onText(name);
    setOpen(false);
  }
  function pickPatient(id: string) {
    onPickPatient(id);
    setOpen(false);
  }

  return (
    <div
      className="space-y-1.5"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <input
        id={inputId}
        type="text"
        className={inputCls}
        placeholder={allowPatients ? 'Patient name, ID, phone, or anyone else' : 'Name'}
        value={text}
        onChange={(e) => {
          onText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        disabled={disabled}
        autoComplete="off"
      />
      {open && !disabled && (patientHits.length > 0 || usedHits.length > 0 || near.length > 0) && (
        <div
          // Safari does not focus a tapped button, so without this the box would lose focus and close before the tap lands.
          onMouseDown={(e) => e.preventDefault()}
          className="max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]"
        >
          <Group title="Your patients">
            {patientHits.map((p) => (
              <Option key={p.id} label={p.name} detail={p.mrno} onClick={() => pickPatient(p.id)} />
            ))}
          </Group>
          <Group title={key ? 'Used before' : 'Most used'}>
            {usedHits.map((u) => (
              <Option
                key={u.name}
                label={u.name}
                detail={`${u.uses} ${u.uses === 1 ? 'patient' : 'patients'}`}
                onClick={() => pickName(u.name)}
              />
            ))}
          </Group>
          <Group title="Did you mean">
            {[
              ...nearPatients.map((p) => <Option key={p.id} label={p.name} detail={p.mrno} onClick={() => pickPatient(p.id)} />),
              ...nearNames.map((name) => <Option key={name} label={name} onClick={() => pickName(name)} />),
            ]}
          </Group>
        </div>
      )}
      {key && !known && nothing && <p className="text-xs text-[var(--muted)]">New name. It will be suggested next time.</p>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <div>
      <p className="bg-[var(--paper)] px-3 py-1 text-xs text-[var(--muted)]">{title}</p>
      <ul aria-label={title} className="divide-y divide-[var(--border)]/60">
        {children}
      </ul>
    </div>
  );
}

function Option({ label, detail, onClick }: { label: string; detail?: string; onClick: () => void }) {
  return (
    <li>
      <Button
        type="button"
        onClick={onClick}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-[var(--paper)]"
      >
        <span className="min-w-0 truncate text-[var(--ink)]">{label}</span>
        {detail && <span className="font-num shrink-0 text-xs text-[var(--muted)]">{detail}</span>}
      </Button>
    </li>
  );
}
