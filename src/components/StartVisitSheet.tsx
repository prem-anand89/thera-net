import { useDialogBehavior } from '@/components/dialogBehavior';
import type { NewVisitBackTarget } from '@/app/router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { ErrorNote, Field, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { SimilarPatients } from '@/components/SimilarPatients';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { findSimilarPatients, patientSummary } from '@/domain/similarPatients';
import { SearchableSelect } from '@/components/SearchableSelect';
import { useClinic } from '@/app/clinicContext';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { defaultBookingLocation } from '@/domain/careLocations';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { usePermissions } from '@/app/usePermissions';
import { toFriendlyMessage } from '@/lib/errors';
import { bookingService, patientService, repos } from '@/services';
import { startWalkInSynced } from '@/services/walkInStart';
import type { Appointment, Patient, UUID } from '@/domain/types';
import { enquirySourceFor } from '@/domain/enquiry';
import { patientAge } from '@/domain/athleteProfile';
import { clinicToday } from '@/domain/clinicRegion';
import { firstVisitDates, isFollowUpDate, noteTargetFor } from '@/domain/noteEntry';
import { visitForNote } from '@/domain/sameDayVisit';

/**
 * Start seeing a patient before deciding the service:
 *  - "Start note" opens the Core Assessment with no visit yet. A walk-in gets
 *    an arrived appointment (`start_walk_in`) so it shows as "in progress" and
 *    the visit — service, treatment, payment — can be completed later; the
 *    note joins that visit automatically when it's logged.
 *  - "Log visit now" is the usual New Visit form.
 * Opened from an appointment ("Start note") or New Visit ("Start a note first").
 */
export function StartVisitSheet({
  open,
  onClose,
  appointment,
  initialPatientId,
  returnTo,
  secondVisit = false,
}: {
  open: boolean;
  onClose: () => void;
  /** Starting from a booked appointment instead of a walk-in. */
  appointment?: Appointment | null;
  /** Pre-select an existing patient (e.g. from New Visit). */
  initialPatientId?: UUID;
  /** Where "Log visit now" → Done should return to (see Log visit's `from`). */
  returnTo?: NewVisitBackTarget;
  /** The patient came twice: a note started here is for a new visit, not for the one already logged. */
  secondVisit?: boolean;
}) {
  const clinic = useClinic();
  const navigate = useNavigate();
  const scope = useWorkspaceScope();
  const { canViewClinicalNotes } = usePermissions();
  const canWriteNotes = Boolean(clinic.clinicalDocsEnabled) && canViewClinicalNotes;
  const canManageAll = scope.isClinicWideView;

  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const dialogRef = useDialogBehavior<HTMLDivElement>(open, onClose, () => !busy);
  const [mode, setMode] = useState<'find' | 'new'>('find');
  const [patientId, setPatientId] = useState<UUID | ''>('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('');
  const { lastVisitOn } = usePatientDirectory(clinic.id, true);
  // A new patient may already be on file: choose the existing record, or confirm a different person.
  const similar = useMemo(
    () => (mode === 'new' ? findSimilarPatients(patients ?? [], name, phone, 3, clinicCountryCode(clinic)) : []),
    [mode, patients, name, phone, clinic]
  );
  const similarKey = similar.map((m) => m.patient.id).join(',');
  const [differentKey, setDifferentKey] = useState<string | null>(null);
  const differentConfirmed = similar.length > 0 && differentKey === similarKey;
  const [therapistId, setTherapistId] = useState<UUID | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A "New patient" created on a try whose next step failed (e.g. offline
  // for start_walk_in) — reused on retry instead of creating a duplicate.
  const createdPatient = useRef<Patient | null>(null);

  useEffect(() => {
    if (!open) return;
    createdPatient.current = null;
    setError(null);
    setBusy(false);
    setPatientId(appointment?.patientId ?? initialPatientId ?? '');
    setMode(appointment && !appointment.patientId ? 'new' : 'find');
    setName(appointment?.patientName ?? '');
    setPhone(appointment?.patientPhone ?? '');
    setTherapistId(appointment?.therapistId ?? scope.myTherapistId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when opened
  }, [open, appointment?.id]);

  // A single-therapist clinic, or a therapist login, shouldn't have to choose.
  useEffect(() => {
    if (!open || therapistId || !therapists) return;
    if (therapists.length === 1) setTherapistId(therapists[0].id);
  }, [open, therapistId, therapists]);

  // The front desk may have logged the visit already: the note then goes on it, instead of starting a second one.
  const chosenId = mode === 'find' && !appointment && !secondVisit ? patientId : '';
  const logged = useLiveQuery(async () => {
    if (!open || !chosenId) return null;
    const [visits, notes] = await Promise.all([
      repos.visits.list({ clinicId: clinic.id, patientId: chosenId }),
      repos.consultationNotes.listByPatient(clinic.id, chosenId),
    ]);
    const found = visitForNote(visits, notes, clinicToday(clinic), therapistId || null);
    if (!found) return null;
    const followUp = isFollowUpDate(found.visit.visitDate, firstVisitDates(visits).get(chosenId));
    return { visitId: found.visit.id, draftId: found.draftId, target: noteTargetFor(notes, followUp) };
  }, [open, chosenId, clinic.id, therapistId]);

  const options = useMemo(
    () =>
      [...(patients ?? [])]
        .filter((p) => !p.deletedAt)
        .sort((a: Patient, b: Patient) => a.name.localeCompare(b.name))
        .map((p: Patient) => ({ value: p.id, label: `${p.name} · ${patientSummary(p)}${p.phone ? ` · ${p.phone}` : ''}` })),
    [patients]
  );

  if (!open) return null;
  const therapistLocked = !canManageAll;

  /** The chosen patient, creating them first when "New patient" is picked. */
  async function resolvePatient(): Promise<Patient> {
    if (mode === 'find') {
      const found = patients?.find((p) => p.id === patientId);
      if (!found) throw new Error('Choose a patient, or switch to New patient.');
      return found;
    }
    if (!name.trim()) throw new Error('Enter the patient name.');
    if (similar.length > 0 && !differentConfirmed) {
      throw new Error('This patient may already be on file. Choose "Use this patient" or "Different person".');
    }
    if (differentConfirmed && (!age || !sex)) throw new Error('Add age and sex so this patient can be told apart from the similar one.');
    const earlier = createdPatient.current;
    if (earlier && earlier.name.trim() === name.trim() && (earlier.phone ?? '').trim() === phone.trim()) return earlier;
    // Someone who enquired first already said how they heard of the clinic: keep it on their record.
    const requests = await repos.appointmentRequests.listByClinic(clinic.id);
    const referringSourceId =
      requests.find((r) => r.id === appointment?.requestId)?.referringSourceId ??
      enquirySourceFor(requests, phone, clinicCountryCode(clinic));
    const created = await patientService.create({
      clinicId: clinic.id,
      name,
      referringSourceId,
      phone: phone || null,
      age: age ? Number(age) : null,
      sex: (sex || null) as Patient['sex'],
    });
    createdPatient.current = created;
    return created;
  }

  async function startNote() {
    if (logged) {
      onClose();
      const search = { from: '/workspace' as const };
      if (logged.draftId) {
        void navigate({ to: '/patients/$patientId/notes/$noteId', params: { patientId: chosenId, noteId: logged.draftId }, search });
      } else {
        void navigate({
          to: logged.target === 'session' ? '/patients/$patientId/notes/new-session' : '/patients/$patientId/notes/new',
          params: { patientId: chosenId },
          search: { ...search, visitId: logged.visitId },
        });
      }
      return;
    }
    if (!therapistId) return setError('Choose a therapist.');
    setBusy(true);
    setError(null);
    try {
      const patient = await resolvePatient();
      let appointmentId = appointment?.id;
      if (appointment) {
        if (appointment.status === 'confirmed' || appointment.status === 'rescheduled') {
          await bookingService.markAppointmentArrived(appointment.id);
        }
      } else {
        // A patient just created on this device is pushed to the server first (see startWalkInSynced).
        appointmentId = await startWalkInSynced({
          clinicId: clinic.id,
          therapistId,
          patientName: patient.name,
          patientPhone: patient.phone,
          patientId: patient.id,
          location: defaultBookingLocation(clinic),
        });
      }
      onClose();
      void navigate({
        to: '/patients/$patientId/notes/new',
        params: { patientId: patient.id },
        search: { appointmentId, from: '/workspace' },
      });
    } catch (startError) {
      setError(toFriendlyMessage(startError));
    } finally {
      setBusy(false);
    }
  }

  async function logVisit() {
    setBusy(true);
    setError(null);
    try {
      const patient = await resolvePatient();
      onClose();
      void navigate({
        to: '/visits/new',
        search: {
          patientId: patient.id,
          ...(appointment ? { appointmentId: appointment.id } : {}),
          prefillName: patient.name,
          ...(patient.phone ? { prefillPhone: patient.phone } : {}),
          ...(returnTo ? { from: returnTo } : {}),
        },
      });
    } catch (startError) {
      setError(toFriendlyMessage(startError));
    } finally {
      setBusy(false);
    }
  }

  const therapistName = (therapists ?? []).find((t) => t.id === therapistId)?.name;
  const isKnownPatient = Boolean(appointment?.patientId || initialPatientId);
  const isFromNewVisit = Boolean(initialPatientId && !appointment);
  const targetPatient = (patients ?? []).find(
    (p) => p.id === (patientId || appointment?.patientId || initialPatientId)
  );

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--ink)]/45 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-visit-title"
        className="w-full rounded-t-2xl bg-[var(--surface)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-w-md sm:rounded-2xl sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="start-visit-title" className="font-display text-lg font-semibold text-[var(--ink)]">
              {isFromNewVisit
                ? 'Start clinical note'
                : appointment
                  ? `Start with ${appointment.patientName}`
                  : 'Start a visit'}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {isFromNewVisit
                ? 'Write clinical notes now — your visit services and payment can be completed anytime.'
                : 'Write notes now and add the service and payment later — or log the visit straight away.'}
            </p>
          </div>
          <button type="button" className="min-h-11 px-2 text-sm text-[var(--muted)] hover:text-[var(--ink)]" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="space-y-4">
          {isKnownPatient ? (
            <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--teal-light)] font-display text-base font-semibold text-[var(--teal)]">
                {targetPatient?.name?.slice(0, 2).toUpperCase() ?? appointment?.patientName?.slice(0, 2).toUpperCase() ?? 'PT'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-display font-medium text-[var(--ink)]">
                  {targetPatient?.name ?? appointment?.patientName}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  {targetPatient?.mrno && (
                    <span>Patient ID <span className="font-num font-medium text-[var(--ink)]">{targetPatient.mrno}</span></span>
                  )}
                  {patientAge(targetPatient) != null && ` · ${patientAge(targetPatient)}y`}
                  {targetPatient?.sex && ` · ${targetPatient.sex}`}
                  {targetPatient?.phone && ` · ${targetPatient.phone}`}
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div className="mb-3 flex gap-2">
                <button type="button" className={mode === 'find' ? btnPrimary : btnSecondary} onClick={() => setMode('find')}>
                  Find patient
                </button>
                <button type="button" className={mode === 'new' ? btnPrimary : btnSecondary} onClick={() => setMode('new')}>
                  New patient
                </button>
              </div>
              {mode === 'find' ? (
                <SearchableSelect label="" value={patientId} onChange={(value) => setPatientId(value as UUID)} options={options} placeholder="Search name, phone or ID" />
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Patient name *">
                    <input className={inputCls} value={name} onChange={(event) => setName(event.target.value)} autoFocus />
                  </Field>
                  <Field label="Phone" htmlFor="start-visit-phone">
                    <PhoneField id="start-visit-phone" value={phone} onChange={setPhone} />
                  </Field>
                  <div className="sm:col-span-2">
                    <SimilarPatients
                      matches={similar}
                      lastVisitOn={lastVisitOn}
                      differentConfirmed={differentConfirmed}
                      onUse={(p) => {
                        setMode('find');
                        setPatientId(p.id);
                      }}
                      onDifferent={() => setDifferentKey(similarKey)}
                    />
                  </div>
                  {differentConfirmed && (
                    <>
                      <Field label="Age *">
                        <input type="number" className={inputCls} value={age} onChange={(event) => setAge(event.target.value)} />
                      </Field>
                      <Field label="Sex *">
                        <select className={inputCls} value={sex} onChange={(event) => setSex(event.target.value)}>
                          <option value="">—</option>
                          <option value="F">Female</option>
                          <option value="M">Male</option>
                          <option value="Other">Other</option>
                        </select>
                      </Field>
                    </>
                  )}
                  <p className="text-xs text-[var(--muted)] sm:col-span-2">Add age, email and other details later from their profile.</p>
                </div>
              )}
            </div>
          )}

          {therapistLocked ? (
            therapistName && <p className="text-sm text-[var(--muted)]">Therapist: <span className="text-[var(--ink)]">{therapistName}</span></p>
          ) : (
            <Field label="Therapist">
              <select className={inputCls} value={therapistId} onChange={(event) => setTherapistId(event.target.value as UUID)}>
                <option value="">Choose therapist</option>
                {(therapists ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <ErrorNote message={error} />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {canWriteNotes && (
              <button type="button" className={btnPrimary} disabled={busy || logged === undefined} onClick={() => void startNote()}>
                {busy ? 'Starting…' : 'Start note'}
              </button>
            )}
            {isFromNewVisit ? (
              <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
                Cancel
              </button>
            ) : (
              <button type="button" className={canWriteNotes ? btnSecondary : btnPrimary} disabled={busy} onClick={() => void logVisit()}>
                Log visit now
              </button>
            )}
          </div>
          {canWriteNotes && (
            <p className="text-xs text-[var(--muted)]">
              {logged
                ? "Today's visit is already logged. The note goes on that visit."
                : '"Start note" marks them as arrived and keeps the visit open under Today → Appointments until you add the service and payment.'}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
