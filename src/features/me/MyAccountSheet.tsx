import { useEffect, useRef, useState } from 'react';
import { PhoneField } from '@/components/PhoneField';
import { Link } from '@tanstack/react-router';
import { Panel, ConfirmDialog, Field, ErrorNote, inputCls, btnPrimary, btnSecondary, pillSmAccent, pillSmDanger } from '@/components/ui';
import { useSession } from '@/app/useSession';
import { useEntitlements } from '@/app/useEntitlements';
import { repos } from '@/services';
import { getSupabase, publicLogoUrl, publicTherapistPhotoUrl } from '@/lib/supabase';
import { clearTherapistSignature, uploadTherapistSignature } from '@/services/therapistSignatureService';
import { PhotoCropDialog } from '@/components/PhotoCropDialog';
import { toFriendlyMessage } from '@/lib/errors';
import { initialsFor } from '@/app/accountInitials';
import type { Therapist } from '@/domain/types';

export function MyAccountSheet({
  open,
  onClose,
  clinicId,
  displayName,
  fallbackName,
  setDisplayName,
  therapist,
  hasPasswordIdentity,
  onChangePassword,
}: {
  open: boolean;
  onClose: () => void;
  clinicId: string;
  displayName: string | null;
  fallbackName: string;
  setDisplayName: (name: string) => Promise<void>;
  therapist: Therapist | undefined;
  hasPasswordIdentity: boolean;
  onChangePassword: () => void;
}) {
  const { session } = useSession();
  const teamPay = useEntitlements(clinicId).can('teamPay');
  const [name, setName] = useState('');
  const [invoiceName, setInvoiceName] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [qualification, setQualification] = useState('');
  const [designation, setDesignation] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sigBusy, setSigBusy] = useState(false);
  const [sigError, setSigError] = useState<string | null>(null);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [cropping, setCropping] = useState<File | null>(null);
  const [othersMessage, setOthersMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sigFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(displayName ?? '');
    setInvoiceName(therapist?.name ?? '');
    setRegistrationNo(therapist?.registrationNo ?? '');
    setQualification(therapist?.qualification ?? '');
    setDesignation(therapist?.designation ?? '');
    setPhone(therapist?.phone ?? '');
    setError(null);
    setSaved(false);
    setSigError(null);
    setOthersMessage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when opened
  }, [open]);

  async function saveProfile() {
    if (therapist && !invoiceName.trim()) {
      setError('Add the name that should print on invoices.');
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (name.trim() !== (displayName ?? '')) await setDisplayName(name.trim());
      if (therapist) {
        await repos.therapists.put({
          ...therapist,
          name: invoiceName.trim(),
          registrationNo: registrationNo.trim() || null,
          qualification: qualification.trim() || null,
          designation: designation.trim() || null,
          phone: phone.trim() || null,
          updatedAt: new Date().toISOString(),
        });
      }
      setSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignatureUpload(file: File) {
    if (!therapist) return;
    setSigBusy(true);
    setSigError(null);
    try {
      await uploadTherapistSignature(therapist, file);
    } catch (e) {
      setSigError(e instanceof Error ? e.message : toFriendlyMessage(e));
    } finally {
      setSigBusy(false);
    }
  }

  async function handleSignatureRemove() {
    if (!therapist) return;
    setSigBusy(true);
    setSigError(null);
    try {
      await clearTherapistSignature(therapist);
    } catch (e) {
      setSigError(e instanceof Error ? e.message : toFriendlyMessage(e));
    } finally {
      setSigBusy(false);
    }
  }

  async function uploadPhoto(photo: Blob) {
    if (!therapist) return;
    setError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setError('Photo upload needs a connection.');
      return;
    }
    try {
      const path = `${clinicId}/therapist-${therapist.id}-${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(path, photo, { contentType: 'image/jpeg' });
      if (uploadError) {
        setError(`Upload failed: ${toFriendlyMessage(uploadError)}`);
        return;
      }
      await repos.therapists.put({ ...therapist, photoPath: path, updatedAt: new Date().toISOString() });
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  async function signOutOthers() {
    setConfirmOthers(false);
    const supabase = getSupabase();
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
    setOthersMessage(
      signOutError ? `Could not sign out other devices: ${toFriendlyMessage(signOutError)}` : 'Signed out of your other devices.'
    );
  }

  const photoUrl = therapist?.photoPath ? publicTherapistPhotoUrl(therapist.photoPath) : null;
  const signatureUrl = therapist?.signaturePath ? publicLogoUrl(therapist.signaturePath) : null;

  return (
    <Panel open={open} onClose={onClose} title="My account">
      <div className="space-y-6">
        <section className="space-y-3" aria-labelledby="my-profile-heading">
          <h3 id="my-profile-heading" className="text-sm font-semibold text-[var(--ink)]">
            Profile
          </h3>
          {therapist && (
            <div className="flex items-center gap-3">
              {photoUrl ? (
                <img src={photoUrl} alt="" className="h-14 w-14 rounded-full border border-[var(--border)] object-cover" />
              ) : (
                <span
                  aria-hidden
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--teal)] text-lg font-semibold text-white"
                >
                  {initialsFor(therapist.name)}
                </span>
              )}
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) setCropping(file);
                    e.target.value = '';
                  }}
                />
                <button type="button" className={btnSecondary} onClick={() => fileRef.current?.click()}>
                  {photoUrl ? 'Change photo' : 'Add a photo'}
                </button>
              </div>
            </div>
          )}
          <Field label="Your name">
            <input
              className={inputCls}
              value={name}
              placeholder={fallbackName}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {therapist && (
            <>
              <Field label="Name on invoices *">
                <input className={inputCls} value={invoiceName} onChange={(e) => setInvoiceName(e.target.value)} />
              </Field>
              <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
                <Field label="Registration no.">
                  <input
                    className={inputCls}
                    placeholder="State council ID (optional)"
                    value={registrationNo}
                    onChange={(e) => setRegistrationNo(e.target.value)}
                  />
                </Field>
                <Field label="Phone" htmlFor="account-phone">
                  <PhoneField id="account-phone" value={phone} onChange={setPhone} />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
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
            </>
          )}
          <Field label="Email">
            <input className={`${inputCls} bg-[var(--paper)]`} value={session?.user?.email ?? ''} readOnly />
          </Field>
          <ErrorNote message={error} />
          <div className="flex items-center gap-3">
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void saveProfile()}>
              {busy ? 'Saving…' : 'Save profile'}
            </button>
            {saved && <span className="text-sm text-[var(--moss-strong)]">Profile saved</span>}
          </div>
        </section>

        {therapist && (
          <section className="space-y-3 border-t border-[var(--border)] pt-5" aria-labelledby="my-signature-heading">
            <h3 id="my-signature-heading" className="text-sm font-semibold text-[var(--ink)]">
              Signature
            </h3>
            <p className="text-hint text-[var(--muted)] leading-relaxed">
              Printed on your clinical notes (without it they get a blank line to sign by hand). If your clinic has each
              partner sign their own bills, it is also printed on your bills. PNG or JPG; needs a connection.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {signatureUrl ? (
                <img
                  src={signatureUrl}
                  alt="Your signature"
                  className="h-14 w-36 rounded border border-[var(--border)] bg-[var(--surface)] object-contain p-1"
                />
              ) : (
                <div className="flex h-14 w-36 items-center justify-center rounded border border-[var(--border)] bg-[var(--paper)] text-caption text-[var(--muted)]">
                  No signature
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={sigFileRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  aria-label="Upload signature image"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleSignatureUpload(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={sigBusy}
                  onClick={() => sigFileRef.current?.click()}
                >
                  {sigBusy ? 'Uploading…' : therapist.signaturePath ? 'Change signature' : 'Upload signature'}
                </button>
                {therapist.signaturePath && (
                  <button
                    type="button"
                    className={pillSmDanger}
                    disabled={sigBusy}
                    onClick={() => void handleSignatureRemove()}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <ErrorNote message={sigError} />
          </section>
        )}

        {therapist && teamPay && (
          <section className="space-y-3 border-t border-[var(--border)] pt-5" aria-labelledby="my-payslips-heading">
            <h3 id="my-payslips-heading" className="text-sm font-semibold text-[var(--ink)]">
              Payslips
            </h3>
            <p className="text-sm text-[var(--muted)]">Ask for a month's payslip.</p>
            <Link to="/my-pay" className={pillSmAccent} onClick={onClose}>
              My payslips
            </Link>
          </section>
        )}

        <section className="space-y-3 border-t border-[var(--border)] pt-5" aria-labelledby="my-security-heading">
          <h3 id="my-security-heading" className="text-sm font-semibold text-[var(--ink)]">
            Security
          </h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={onChangePassword}>
              {hasPasswordIdentity ? 'Change password' : 'Set a password'}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setConfirmOthers(true)}>
              Sign out of other devices
            </button>
          </div>
          {othersMessage && <p className="text-sm text-[var(--muted)]">{othersMessage}</p>}
        </section>
      </div>
      {cropping && (
        <PhotoCropDialog
          file={cropping}
          onCancel={() => setCropping(null)}
          onDone={async (photo) => {
            await uploadPhoto(photo);
            setCropping(null);
          }}
        />
      )}
      <ConfirmDialog
        open={confirmOthers}
        title="Sign out of other devices?"
        message="Every other phone or computer signed in to your account will need to sign in again. This device stays signed in."
        confirmLabel="Sign out other devices"
        onConfirm={() => void signOutOthers()}
        onCancel={() => setConfirmOthers(false)}
      />
    </Panel>
  );
}
