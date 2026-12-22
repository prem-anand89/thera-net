import { useEffect, useState } from 'react';
import { PhoneField } from '@/components/PhoneField';
import { useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { repos } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { Field, inputCls, btnPrimary, ErrorNote } from '@/components/ui';
import { hasPasswordIdentity } from '@/domain/onboarding';
import { OnboardingPasswordStep } from './OnboardingPasswordStep';

export function TherapistProfileOnboardingPage() {
  const clinic = useClinic();
  const { session } = useSession();
  const navigate = useNavigate();
  const userId = session?.user?.id;
  const therapists = useLiveQuery(
    () => (userId ? repos.therapists.list(clinic.id) : []),
    [clinic.id, userId]
  );
  const therapist = therapists?.find((t) => t.userId === userId);

  const [name, setName] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [qualification, setQualification] = useState('');
  const [designation, setDesignation] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsPassword = !hasPasswordIdentity(session?.user?.identities);
  const [passwordDone, setPasswordDone] = useState(false);

  useEffect(() => {
    if (!therapist) return;
    setName(therapist.name);
    setRegistrationNo(therapist.registrationNo ?? '');
    setQualification(therapist.qualification ?? '');
    setDesignation(therapist.designation ?? '');
    setPhone(therapist.phone ?? '');
  }, [therapist]);

  async function save() {
    if (!therapist || !userId) return;
    if (!name.trim()) {
      setError('Name on invoices is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      await repos.therapists.put({
        ...therapist,
        name: name.trim(),
        registrationNo: registrationNo.trim() || null,
        qualification: qualification.trim() || null,
        designation: designation.trim() || null,
        phone: phone.trim() || null,
        profileConfirmedAt: now,
        updatedAt: now,
      });
      void navigate({ to: '/workspace' });
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!userId) {
    return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  }

  if (therapists && !therapist) {
    return (
      <div className="mx-auto max-w-lg space-y-3">
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">Welcome to {clinic.name}</h1>
        <p className="text-sm text-[var(--muted)]">
          Your login isn&apos;t linked to a team member yet. Ask an admin to link you under Settings →
          Team, or continue to Workspace.
        </p>
        <button
          type="button"
          className={`${btnPrimary} w-full sm:w-auto`}
          onClick={() => void navigate({ to: '/workspace' })}
        >
          Go to Workspace
        </button>
      </div>
    );
  }

  if (needsPassword && !passwordDone) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[var(--ink)]">Welcome to {clinic.name}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Set up your login details and how you appear on patient invoices.
          </p>
        </div>
        <OnboardingPasswordStep
          nested
          onSkip={() => setPasswordDone(true)}
          onDone={() => setPasswordDone(true)}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">Welcome to {clinic.name}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          How you appear on bills. This name prints on invoices. Your account display name can be different —
          change it anytime from the account menu.
        </p>
      </div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <Field label="Name on invoices *">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Registration no.">
          <input
            className={inputCls}
            placeholder="State council ID (optional)"
            value={registrationNo}
            onChange={(e) => setRegistrationNo(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Qualification">
            <input
              className={inputCls}
              placeholder="e.g. MPT (Ortho)"
              value={qualification}
              onChange={(e) => setQualification(e.target.value)}
            />
          </Field>
          <Field label="Designation">
            <input
              className={inputCls}
              placeholder="e.g. Senior Physiotherapist"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Phone" htmlFor="therapist-phone">
          <PhoneField id="therapist-phone" value={phone} onChange={setPhone} />
        </Field>
      </div>
      <ErrorNote message={error} />
      <button
        type="button"
        className={`${btnPrimary} w-full sm:w-auto`}
        disabled={busy || !therapist}
        onClick={() => void save()}
      >
        {busy ? 'Saving…' : 'Go to Workspace'}
      </button>
    </div>
  );
}
