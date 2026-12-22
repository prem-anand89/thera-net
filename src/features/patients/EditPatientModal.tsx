import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Patient, ReferringSourceItem } from '@/domain/types';
import { REFERRING_SOURCE_LABELS } from '@/domain/types';
import { useClinic } from '@/app/clinicContext';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { homeCareOn } from '@/domain/careLocations';
import { findSimilarPatients } from '@/domain/similarPatients';
import { btnPrimary, btnSecondary, SheetDialog } from '@/components/ui';
import { askConfirm } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';
import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { patientService, repos } from '@/services';
import { PatientFormFields, type PatientFormValue } from './PatientFormFields';
import { athleteProfileFromForm } from '@/domain/athleteProfile';

interface EditPatientModalProps {
  patient: Patient;
  open: boolean;
  onClose: () => void;
  onSave?: () => void;
}

const NO_REFERRING_SOURCES: ReferringSourceItem[] = [];

function snapshotFor(patient: Patient, referringSources: readonly ReferringSourceItem[]): PatientFormValue {
  const matchedLegacyId =
    patient.referringSourceId ??
    (patient.referringSource
      ? referringSources.find((s) => s.name === REFERRING_SOURCE_LABELS[patient.referringSource!])?.id
      : undefined) ??
    '';
  return {
    name: patient.name,
    mrno: patient.mrno,
    age: patient.age != null ? String(patient.age) : '',
    sex: patient.sex ?? '',
    phone: patient.phone ?? '',
    email: patient.email ?? '',
    altPhone: patient.altPhone ?? '',
    address: patient.address ?? '',
    primaryCondition: patient.primaryCondition ?? '',
    referringSourceId: matchedLegacyId,
    referringSourceDetail: patient.referringSourceDetail ?? '',
    referredByPatientId: patient.referredByPatientId ?? '',
    dateOfBirth: patient.dateOfBirth ?? '',
    sport: patient.athleteProfile?.sport ?? '',
    sportLevel: patient.athleteProfile?.level ?? '',
    sportPosition: patient.athleteProfile?.position ?? '',
  };
}

export function EditPatientModal({ patient, open, onClose, onSave }: EditPatientModalProps) {
  const clinic = useClinic();
  const referringSources =
    useLiveQuery(() => repos.referringSourceCatalog.list(clinic.id), [clinic.id]) ??
    NO_REFERRING_SOURCES;
  const allPatients = useLiveQuery(() => (open ? repos.patients.list(clinic.id) : []), [clinic.id, open]);

  const [initial, setInitial] = useState<PatientFormValue>(() => snapshotFor(patient, referringSources));
  const [formData, setFormData] = useState<PatientFormValue>(() => snapshotFor(patient, referringSources));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) {
      setLoaded(false);
      setError(null);
      return;
    }
    if (loaded) return;
    const snap = snapshotFor(patient, referringSources);
    setInitial(snap);
    setFormData(snap);
    setLoaded(true);
  }, [patient, referringSources, open, loaded]);

  const dirty = useMemo(
    () =>
      open &&
      (Object.keys(initial) as (keyof PatientFormValue)[]).some((k) => formData[k] !== initial[k]),
    [open, formData, initial]
  );
  useUnsavedWorkProbe(() => dirty);

  // Phone-only look-alike warning (excluding this patient): warns, never blocks saving.
  const phoneMatches = useMemo(() => {
    if (!open || !formData.phone.trim()) return [];
    const others = (allPatients ?? []).filter((p) => p.id !== patient.id);
    return findSimilarPatients(others, '', formData.phone, 3, clinicCountryCode(clinic));
  }, [open, allPatients, patient.id, formData.phone, clinic]);

  async function requestClose() {
    if (saving) return;
    if (dirty) {
      const discard = await askConfirm({
        title: 'Discard these changes?',
        message: "You've made changes that haven't been saved.",
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    onClose();
  }

  async function handleSave() {
    if (saving) return;
    setError(null);
    if (!formData.name.trim()) {
      setError("Enter the patient's name.");
      return;
    }
    setSaving(true);
    try {
      await patientService.update(patient.id, {
        name: formData.name,
        mrno: formData.mrno,
        age: formData.age === '' ? null : Number(formData.age),
        dateOfBirth: formData.dateOfBirth || null,
        athleteProfile: athleteProfileFromForm(
          { sport: formData.sport, level: formData.sportLevel, position: formData.sportPosition },
          patient.athleteProfile
        ),
        sex: (formData.sex as Patient['sex']) || null,
        phone: formData.phone || null,
        email: formData.email || null,
        altPhone: formData.altPhone || null,
        ...(homeCareOn(clinic) ? { address: formData.address || null } : {}),
        primaryCondition: formData.primaryCondition.trim() || null,
        referringSourceId: formData.referringSourceId || null,
        referringSourceDetail: formData.referringSourceDetail || null,
        referredByPatientId: formData.referredByPatientId || null,
      });
      onSave?.();
      onClose();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const footer = (
    <>
      <button type="button" className={btnSecondary} disabled={saving} onClick={() => void requestClose()}>
        Cancel
      </button>
      <button type="button" className={btnPrimary} disabled={saving} onClick={() => void handleSave()}>
        {saving ? 'Saving…' : 'Save changes'}
      </button>
    </>
  );

  return (
    <SheetDialog
      open
      title="Edit patient"
      onClose={() => void requestClose()}
      footer={footer}
      error={error}
      busy={saving}
    >
      <PatientFormFields
        value={formData}
        onChange={setFormData}
        disabled={saving}
        clinic={clinic}
        referringSources={referringSources}
        mode="edit"
        editingPatientId={patient.id}
        onEnterSubmit={() => void handleSave()}
        afterPhone={
          phoneMatches.length > 0 ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--amber)] bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
            >
              This phone number also matches{' '}
              <strong className="font-semibold">
                {phoneMatches.map((m) => `${m.patient.name} (ID ${m.patient.mrno})`).join(', ')}
              </strong>
              . You can still save if this is intentional.
            </div>
          ) : null
        }
      />
    </SheetDialog>
  );
}
