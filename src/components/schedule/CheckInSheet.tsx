import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { AddPatientSheet } from '@/features/patients/AddPatientSheet';
import { toFriendlyMessage } from '@/lib/errors';
import { startWalkInSynced } from '@/services/walkInStart';
import { bookingService } from '@/services';
import { notify } from '@/lib/notify';
import { certainPatientMatch } from '@/domain/similarPatients';
import type { AppointmentRequest, Patient, UUID } from '@/domain/types';

const MAX_MATCHES = 5;
const ANY_THERAPIST = '';

/**
 * "Check in" for someone who walked in with no appointment (Outpatient, front desk). Step 1 finds the patient by
 * name, phone or Patient ID, or adds a new one with the usual Add patient form (which creates the Patient ID);
 * step 2 picks the therapist, or Any therapist, and starts the walk-in: it lands under In progress as "Walk-in", and
 * Log visit completes it. Needs a connection. A booked appointment keeps its own Arrived button.
 */
export function CheckInSheet({
  open,
  clinicId,
  therapists,
  enquiry = null,
  countryCode,
  onClose,
  onCheckedIn,
}: {
  open: boolean;
  clinicId: UUID;
  therapists: { id: UUID; name: string }[];
  /** Checking in someone from an enquiry: their name and phone are filled in, and the enquiry is marked booked. */
  enquiry?: Pick<AppointmentRequest, 'id' | 'name' | 'phone'> | null;
  /** The clinic's phone country code, to match that phone against patients. */
  countryCode?: string;
  onClose: () => void;
  onCheckedIn?: () => void;
}) {
  const { patients } = usePatientDirectory(clinicId);
  const [query, setQuery] = useState('');
  const [patient, setPatient] = useState<Patient | null>(null);
  const [therapistId, setTherapistId] = useState<string>(ANY_THERAPIST);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(enquiry?.name ?? '');
    setPatient(null);
    setTherapistId(ANY_THERAPIST);
    setAdding(false);
    setBusy(false);
    setError(null);
  }, [open, enquiry]);

  // The one patient who has this phone and name: chosen already, once, when an enquiry opens the sheet.
  const known = useMemo(() => (open && enquiry ? certainPatientMatch(patients, enquiry.name, enquiry.phone, countryCode) : null), [open, enquiry, patients, countryCode]);
  const chosenFor = useRef<UUID | null>(null);
  useEffect(() => {
    if (!open) chosenFor.current = null;
    else if (known && enquiry && chosenFor.current !== enquiry.id) {
      chosenFor.current = enquiry.id;
      setPatient(known);
    }
  }, [open, known, enquiry]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    return patients
      .filter((p) => !p.deletedAt)
      .filter(
        (p) =>
          p.name.toLowerCase().includes(needle) ||
          (p.phone ?? '').includes(needle) ||
          p.mrno.toLowerCase().includes(needle)
      )
      .slice(0, MAX_MATCHES);
  }, [patients, query]);

  async function checkIn() {
    if (!patient) return;
    setBusy(true);
    setError(null);
    try {
      const appointmentId = await startWalkInSynced({
        clinicId,
        therapistId: therapistId || null,
        patientName: patient.name,
        patientPhone: patient.phone ?? null,
        patientId: patient.id,
      });
      // They are checked in either way; an enquiry that could not be marked stays under today's follow-ups.
      if (enquiry) await bookingService.enquiryCheckedIn(enquiry.id, appointmentId).catch((e: unknown) => notify.error(`Checked in, but the enquiry is still open. ${toFriendlyMessage(e)}`));
      onCheckedIn?.();
      onClose();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetDialog
        open={open && !adding}
        title="Check in"
        onClose={onClose}
        busy={busy}
        error={error}
        footer={
          patient ? (
            <>
              <button type="button" className={btnSecondary} onClick={() => setPatient(null)} disabled={busy}>
                Back
              </button>
              <button type="button" className={btnPrimary} onClick={() => void checkIn()} disabled={busy}>
                {busy ? 'Checking in…' : 'Check in'}
              </button>
            </>
          ) : (
            <button type="button" className={btnSecondary} onClick={onClose}>
              Cancel
            </button>
          )
        }
      >
        {!patient ? (
          <div className="space-y-3">
            <p className="text-sm text-[var(--muted)]">
              For someone who walked in with no appointment. Booked patients use Arrived on their row. Needs a connection.
            </p>
            <input
              type="search"
              aria-label="Find patient"
              className={inputCls}
              placeholder="Search Patient ID, name or phone…"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            {matches.map((p) => (
              <button
                type="button"
                key={p.id}
                className="flex min-h-11 w-full items-center justify-between rounded-md border border-[var(--border)] px-3 py-2 text-left text-sm hover:bg-[var(--paper)]"
                onClick={() => setPatient(p)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-[var(--ink)]">{p.name}</span>
                  {p.phone && <span className="block truncate text-xs text-[var(--muted)]">{p.phone}</span>}
                </span>
                <span className="ml-2 shrink-0 text-xs tabular-nums text-[var(--muted)]">{p.mrno}</span>
              </button>
            ))}
            <button
              type="button"
              className="text-sm font-medium text-[var(--teal)] hover:underline"
              onClick={() => setAdding(true)}
            >
              + Add new patient
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-md bg-[var(--paper)] px-3 py-2 text-sm">
              <div className="font-medium text-[var(--ink)]">{patient.name}</div>
              <div className="text-xs text-[var(--muted)]">
                Patient ID {patient.mrno}
                {patient.phone ? ` · ${patient.phone}` : ''}
              </div>
            </div>
            <Field label="Therapist" htmlFor="checkin-therapist">
              <select
                id="checkin-therapist"
                className={inputCls}
                value={therapistId}
                onChange={(e) => setTherapistId(e.target.value)}
              >
                <option value={ANY_THERAPIST}>Any therapist</option>
                {therapists.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-[var(--muted)]">
              They appear under In progress as a walk-in. The therapist who logs the visit is recorded on it.
            </p>
          </div>
        )}
      </SheetDialog>
      <AddPatientSheet
        open={open && adding}
        onClose={() => setAdding(false)}
        initialName={query.trim()}
        initialPhone={enquiry?.phone}
        onCreated={(created) => {
          setAdding(false);
          setPatient(created);
        }}
        onUseExisting={(existing) => {
          setAdding(false);
          setPatient(existing);
        }}
      />
    </>
  );
}
