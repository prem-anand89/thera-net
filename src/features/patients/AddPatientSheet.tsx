import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { repos, patientService } from '@/services';
import type { Patient } from '@/domain/types';
import { findSimilarPatients } from '@/domain/similarPatients';
import { enquirySourceFor } from '@/domain/enquiry';
import { homeCareOn } from '@/domain/careLocations';
import { SimilarPatients } from '@/components/SimilarPatients';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { btnPrimary, btnSecondary, SheetDialog } from '@/components/ui';
import { askConfirm } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';
import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { PatientFormFields, type PatientFormValue } from './PatientFormFields';
import { athleteProfileFromForm } from '@/domain/athleteProfile';

export interface AddPatientSheetProps {
  open: boolean;
  onClose: () => void;
  /** Name and phone the sheet opens with (for example an appointment booked by someone not yet on file). */
  initialName?: string;
  initialPhone?: string;
  /** The patient was saved. */
  onCreated: (patient: Patient, opts?: { startVisit?: boolean }) => void;
  /** "Use this patient" on a look-alike: carry on with the existing record instead of creating one. */
  onUseExisting: (patient: Patient) => void;
}

/**
 * Add a patient, on its own: one sheet, one clear button. Used by New Visit (the new patient is chosen in place),
 * the Patients page, and an appointment's "Create visit" for someone not yet on file. The patient is saved only by
 * the sheet's own button, so a half-filled patient form can never sit beside a visit form. Look-alikes must be
 * answered ("Use this patient" or "Different person") before saving. Mounted only while open, so it always starts fresh.
 */
export function AddPatientSheet(props: AddPatientSheetProps) {
  return props.open ? <AddPatientForm {...props} /> : null;
}

function AddPatientForm({ onClose, initialName = '', initialPhone = '', onCreated, onUseExisting }: AddPatientSheetProps) {
  const clinic = useClinic();
  const [newPatient, setNewPatient] = useState<PatientFormValue>({
    name: initialName,
    mrno: '',
    age: '',
    sex: '',
    phone: initialPhone,
    email: '',
    altPhone: '',
    address: '',
    primaryCondition: '',
    referringSourceId: '',
    referringSourceDetail: '',
    referredByPatientId: '',
    dateOfBirth: '',
    sport: '',
    sportLevel: '',
    sportPosition: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const referringSources = useLiveQuery(() => repos.referringSourceCatalog.list(clinic.id), [clinic.id]) ?? [];
  const allPatients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  // Look-alikes of the patient being typed (same phone, or a near-identical name), with what tells people apart.
  const { lastVisitOn } = usePatientDirectory(clinic.id, true);
  const similar = useMemo(
    () => findSimilarPatients(allPatients ?? [], newPatient.name, newPatient.phone, 3, clinicCountryCode(clinic)),
    [allPatients, newPatient.name, newPatient.phone, clinic]
  );
  const similarKey = similar.map((m) => m.patient.id).join(',');
  const [differentKey, setDifferentKey] = useState<string | null>(null);
  const differentConfirmed = similar.length > 0 && differentKey === similarKey;

  // Someone who enquired first already told us how they heard of the clinic: offer it until the field is changed.
  const requests = useLiveQuery(() => repos.appointmentRequests.listByClinic(clinic.id), [clinic.id]);
  const [sourceChosen, setSourceChosen] = useState(false);
  const fromEnquiry = enquirySourceFor(requests ?? [], newPatient.phone, clinicCountryCode(clinic));
  const carried = !sourceChosen && referringSources.some((s) => s.id === fromEnquiry) ? fromEnquiry : null;
  const form: PatientFormValue = carried ? { ...newPatient, referringSourceId: carried } : newPatient;
  function change(next: PatientFormValue) {
    const chose = sourceChosen || next.referringSourceId !== form.referringSourceId;
    setSourceChosen(chose);
    setNewPatient(chose ? next : { ...next, referringSourceId: '' });
  }

  // Anything entered in any field beyond what the sheet opened with.
  const dirty = Object.entries(newPatient).some(
    ([key, value]) => value !== (key === 'name' ? initialName : key === 'phone' ? initialPhone : '')
  );
  useUnsavedWorkProbe(() => dirty);
  async function requestClose() {
    if (busy) return;
    if (dirty) {
      const discard = await askConfirm({
        title: 'Discard this new patient?',
        message: "You've typed details that haven't been saved.",
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    onClose();
  }

  async function create() {
    setError(null);
    if (!newPatient.name.trim()) return setError('Enter the patient\'s name.');
    if (similar.length > 0 && !differentConfirmed) {
      return setError('This patient may already be on file. Choose "Use this patient" or "Different person".');
    }
    if (differentConfirmed && (!(newPatient.age || newPatient.dateOfBirth) || !newPatient.sex)) {
      return setError('Add age and sex so this patient can be told apart from the similar one.');
    }
    if (busy) return;
    setBusy(true);
    try {
      const created = await patientService.create({
        clinicId: clinic.id,
        name: newPatient.name,
        mrno: newPatient.mrno || undefined,
        age: newPatient.age ? Number(newPatient.age) : null,
        dateOfBirth: newPatient.dateOfBirth || null,
        athleteProfile: athleteProfileFromForm({
          sport: newPatient.sport,
          level: newPatient.sportLevel,
          position: newPatient.sportPosition,
        }),
        sex: (newPatient.sex || null) as Patient['sex'],
        phone: newPatient.phone || null,
        email: newPatient.email || null,
        altPhone: newPatient.altPhone || null,
        ...(homeCareOn(clinic) ? { address: newPatient.address || null } : {}),
        primaryCondition: newPatient.primaryCondition || null,
        referringSourceId: form.referringSourceId || null,
        referringSourceDetail: (form.referringSourceId && newPatient.referringSourceDetail) || null,
        referredByPatientId: (form.referringSourceId && newPatient.referredByPatientId) || null,
      });
      onCreated(created, { startVisit: false });
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void requestClose()}>
        Cancel
      </button>
      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void create()}>
        {busy ? 'Adding…' : 'Add patient'}
      </button>
    </>
  );

  return (
    <SheetDialog open title="Add patient" onClose={() => void requestClose()} footer={footer} error={error} busy={busy}>
      <div className="space-y-3">
        <PatientFormFields
          value={form}
          onChange={change}
          disabled={busy}
          clinic={clinic}
          referringSources={referringSources}
          mode="add"
          afterPhone={
            <>
              <SimilarPatients
                matches={similar}
                lastVisitOn={lastVisitOn}
                differentConfirmed={differentConfirmed}
                onUse={onUseExisting}
                onDifferent={() => setDifferentKey(similarKey)}
              />
              {!newPatient.phone.trim() && (
                <p className="text-xs text-[var(--muted)]">
                  No phone on file — fine for a walk-in with none, but it limits later search and duplicate checks.
                </p>
              )}
            </>
          }
        />
        {carried && (
          <p className="text-xs text-[var(--muted)]">Referral source is taken from their enquiry. Change it if needed.</p>
        )}
        <p className="text-xs text-[var(--muted)]">
          You can complete the rest of these later from the profile.
        </p>
      </div>
    </SheetDialog>
  );
}
