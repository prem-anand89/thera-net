import { useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { PhoneField } from '@/components/PhoneField';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls } from '@/components/ui';
import { bestEffortClinicAddress, formatClinicAddress, type StructuredClinicAddress } from '@/domain/clinicAddress';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { withOpenDays } from '@/domain/operatingHours';
import type { SetupSheetId } from '@/domain/setupGuide';
import type { Clinic } from '@/domain/types';
import { isValidUpiVpa } from '@/domain/upiPay';
import { OpenDaysStrip } from '@/features/settings/OpenDaysStrip';
import { OperatingHoursEditor } from '@/features/settings/OperatingHoursEditor';
import { useClinicSectionForm } from '@/features/settings/settingsShared';
import { toFriendlyMessage } from '@/lib/errors';
import { getSupabase, publicLogoUrl } from '@/lib/supabase';
import { repos } from '@/services';
import { AlertsSheet, InstallSheet } from './DeviceSheets';
import { PracticeVisitSheet } from './PracticeVisitSheet';

const NOOP_DIRTY = () => {};

/**
 * Focused single-setting sheets opened directly from the Workspace
 * "Finish setting up" card (F2). Each sheet edits one item, reuses the
 * Settings section save/validation logic, and returns cleanly to Workspace.
 */
export function SetupActionSheet({
  sheet,
  onClose,
  onDone,
}: {
  sheet: SetupSheetId;
  onClose: () => void;
  /** Ticks a step the app cannot see for itself. */
  onDone?: (stepId: string) => void;
}) {
  if (sheet === 'password') {
    return <ChangePasswordDialog isFirstPassword onClose={onClose} />;
  }
  if (sheet === 'address') return <AddressPhoneSheet onClose={onClose} />;
  if (sheet === 'upi') return <UpiSheet onClose={onClose} />;
  if (sheet === 'registration') return <RegistrationSheet onClose={onClose} />;
  if (sheet === 'branding') return <BrandingSheet onClose={onClose} />;
  const done = (stepId: string) => () => {
    onDone?.(stepId);
    onClose();
  };
  if (sheet === 'install') return <InstallSheet onClose={onClose} onDone={done('install')} />;
  if (sheet === 'alerts') return <AlertsSheet onClose={onClose} onDone={done('alerts')} />;
  if (sheet === 'practice') return <PracticeVisitSheet onClose={onClose} onTried={() => onDone?.('practice-visit')} />;
  if (sheet === 'hours') return <ClinicHoursSheet onClose={onClose} />;
  return null;
}

function SheetFrame({
  title,
  subtitle,
  wide = false,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose, () => !busy);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--ink)]/40 p-3 sm:p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-sheet-title"
        className={`dialog-panel max-h-[90dvh] w-full overflow-y-auto rounded-2xl bg-[var(--surface)] p-4 sm:p-5 ${
          wide ? 'max-w-lg' : 'max-w-md'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="setup-sheet-title" className="font-display text-base font-semibold text-[var(--ink)]">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-[var(--muted)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
            className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

type AddressFields = Pick<Clinic, 'address' | 'phone'>;

function AddressPhoneSheet({ onClose }: { onClose: () => void }) {
  const { clinic, form, set, save, busy, error, setError } = useClinicSectionForm<AddressFields>(
    (c) => ({ address: c.address ?? '', phone: c.phone ?? '' }),
    NOOP_DIRTY
  );
  const isIndia = clinicCountryCode(clinic) === '+91';
  const [addr, setAddr] = useState<StructuredClinicAddress>(() => bestEffortClinicAddress(form.address).structured);

  function updateAddr(patch: Partial<StructuredClinicAddress>) {
    const next = { ...addr, ...patch };
    setAddr(next);
    set({ address: formatClinicAddress(next) ?? '' });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!formatClinicAddress(addr)) {
      setError('Enter your clinic address.');
      return;
    }
    const ok = await save();
    if (ok) onClose();
  }

  return (
    <SheetFrame
      title="Your clinic's address and phone"
      subtitle="Printed at the top of your bills and clinical notes."
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-3.5">
        <Field label="Street / Building" htmlFor="setup-addr-street">
          <input
            id="setup-addr-street"
            type="text"
            className={inputCls}
            autoComplete="street-address"
            placeholder={isIndia ? 'e.g. 12 Gandhi Road, Near Bus Stand' : 'e.g. 12 High Street, Suite 4'}
            value={addr.street}
            onChange={(e) => updateAddr({ street: e.target.value })}
            disabled={busy}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="City" htmlFor="setup-addr-city">
            <input
              id="setup-addr-city"
              type="text"
              className={inputCls}
              autoComplete="address-level2"
              placeholder={isIndia ? 'e.g. Chennai' : 'City'}
              value={addr.city}
              onChange={(e) => updateAddr({ city: e.target.value })}
              disabled={busy}
            />
          </Field>
          <Field label={isIndia ? 'State' : 'State / Region'} htmlFor="setup-addr-state">
            <input
              id="setup-addr-state"
              type="text"
              className={inputCls}
              autoComplete="address-level1"
              placeholder={isIndia ? 'e.g. Tamil Nadu' : 'State'}
              value={addr.state}
              onChange={(e) => updateAddr({ state: e.target.value })}
              disabled={busy}
            />
          </Field>
          <Field label={isIndia ? 'PIN' : 'Postal code'} htmlFor="setup-addr-pin">
            <input
              id="setup-addr-pin"
              type="text"
              className={inputCls}
              autoComplete="postal-code"
              placeholder={isIndia ? '638001' : 'Postal code'}
              value={addr.postalCode}
              onChange={(e) => updateAddr({ postalCode: e.target.value })}
              disabled={busy}
            />
          </Field>
        </div>
        <Field label="Clinic phone" htmlFor="setup-clinic-phone">
          <PhoneField
            id="setup-clinic-phone"
            value={form.phone ?? ''}
            onChange={(phone) => set({ phone })}
            defaultCode={clinicCountryCode(clinic)}
            disabled={busy}
          />
        </Field>
        {error && <ErrorNote message={error} />}
        <div className="flex flex-col gap-2 pt-1">
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            className="w-full py-1.5 text-center text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={onClose}
            disabled={busy}
          >
            Not now, I'll do this later
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}

type UpiFields = Pick<Clinic, 'upiVpa' | 'upiQrEnabled'>;

function UpiSheet({ onClose }: { onClose: () => void }) {
  const { form, set, saveFieldNow, busy, error, setError } = useClinicSectionForm<UpiFields>(
    (c) => ({ upiVpa: c.upiVpa ?? '', upiQrEnabled: c.upiQrEnabled ?? false }),
    NOOP_DIRTY
  );
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const vpa = (form.upiVpa ?? '').trim();
    if (!vpa || !isValidUpiVpa(vpa)) {
      setError('Enter a valid UPI ID (e.g. clinic@okaxis).');
      return;
    }
    setSaving(true);
    try {
      await saveFieldNow({ upiVpa: vpa, upiQrEnabled: true });
      onClose();
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const isBusy = busy || saving;

  return (
    <SheetFrame
      title="UPI ID"
      subtitle="Patients scan the code on their bill or at collection and pay you directly."
      busy={isBusy}
      onClose={onClose}
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <Field label="UPI ID" htmlFor="setup-upi-vpa">
          <input
            id="setup-upi-vpa"
            type="text"
            className={inputCls}
            placeholder="e.g. yourname@okicici"
            value={form.upiVpa ?? ''}
            onChange={(e) => set({ upiVpa: e.target.value })}
            disabled={isBusy}
          />
        </Field>
        {error && <ErrorNote message={error} />}
        <div className="flex flex-col gap-2">
          <button type="submit" className={`${btnPrimary} w-full`} disabled={isBusy}>
            {isBusy ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            className="w-full py-1.5 text-center text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={onClose}
            disabled={isBusy}
          >
            Not now, I'll do this later
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}

function RegistrationSheet({ onClose }: { onClose: () => void }) {
  const clinic = useClinic();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const myTherapist = useLiveQuery(async () => {
    if (!userId) return undefined;
    const list = await repos.therapists.list(clinic.id);
    return list.find((t) => t.active && t.userId === userId);
  }, [clinic.id, userId]);

  const [qualification, setQualification] = useState<string | null>(null);
  const [registrationNo, setRegistrationNo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qualValue = qualification ?? myTherapist?.qualification ?? '';
  const regValue = registrationNo ?? myTherapist?.registrationNo ?? '';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!myTherapist) {
      setError('Your therapist profile could not be found. Check Team → Staff.');
      return;
    }
    const trimmedReg = regValue.trim();
    if (!trimmedReg) {
      setError('Enter your registration number.');
      return;
    }
    setBusy(true);
    try {
      await repos.therapists.put({
        ...myTherapist,
        qualification: qualValue.trim() || null,
        registrationNo: trimmedReg,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetFrame
      title="Your registration number"
      subtitle="Printed on bills and clinical notes under your name."
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-3.5">
        <Field label="Qualification (optional)" htmlFor="setup-therapist-qual">
          <input
            id="setup-therapist-qual"
            type="text"
            className={inputCls}
            placeholder="e.g. MPT (Ortho)"
            value={qualValue}
            onChange={(e) => setQualification(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Field label="Registration number" htmlFor="setup-therapist-reg">
          <input
            id="setup-therapist-reg"
            type="text"
            className={inputCls}
            placeholder="e.g. IAP-12345"
            value={regValue}
            onChange={(e) => setRegistrationNo(e.target.value)}
            disabled={busy}
          />
        </Field>
        {error && <ErrorNote message={error} />}
        <div className="flex flex-col gap-2 pt-1">
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            className="w-full py-1.5 text-center text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={onClose}
            disabled={busy}
          >
            Not now, I'll do this later
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}

type BrandingFields = Pick<Clinic, 'logoPath' | 'signaturePath'>;

function BrandingSheet({ onClose }: { onClose: () => void }) {
  const { clinic, form, saveFieldNow, error, setError } = useClinicSectionForm<BrandingFields>(
    (c) => ({ logoPath: c.logoPath ?? null, signaturePath: c.signaturePath ?? null }),
    NOOP_DIRTY
  );
  const [uploading, setUploading] = useState<'logo' | 'signature' | null>(null);
  const logoPreviewUrl = publicLogoUrl(form.logoPath);
  const signaturePreviewUrl = publicLogoUrl(form.signaturePath);

  async function uploadAsset(kind: 'logo' | 'signature', file: File) {
    setError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setError(`${kind === 'logo' ? 'Logo' : 'Signature'} upload needs a connection.`);
      return;
    }
    setUploading(kind);
    try {
      const ext = file.name.split('.').pop() || 'png';
      const path = `${clinic.id}/${kind}-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from('clinic-assets').upload(path, file);
      if (uploadError) {
        setError(`Upload failed: ${toFriendlyMessage(uploadError)}`);
        return;
      }
      await saveFieldNow(kind === 'logo' ? { logoPath: path } : { signaturePath: path });
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setUploading(null);
    }
  }

  return (
    <SheetFrame
      title="Logo and signature on your bills"
      subtitle="Optional — take a photo or pick a file. Uploads save right away."
      busy={uploading !== null}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
          <div className="flex items-center gap-3">
            {logoPreviewUrl ? (
              <img
                src={logoPreviewUrl}
                alt="Clinic logo"
                className="h-12 w-12 rounded-lg border border-[var(--border)] bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--muted)]">
                Logo
              </div>
            )}
            <div>
              <p className="text-sm font-medium text-[var(--ink)]">Clinic logo</p>
              <p className="text-xs text-[var(--muted)]">Shown at the top of your bills</p>
            </div>
          </div>
          <label className={`${btnSecondary} min-h-9 cursor-pointer px-3 text-xs`}>
            {uploading === 'logo' ? 'Uploading…' : logoPreviewUrl ? 'Change' : 'Upload'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploading !== null}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadAsset('logo', file);
              }}
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
          <div className="flex items-center gap-3">
            {signaturePreviewUrl ? (
              <img
                src={signaturePreviewUrl}
                alt="Authorised signature"
                className="h-12 w-20 rounded-lg border border-[var(--border)] bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-12 w-20 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--muted)]">
                Sign
              </div>
            )}
            <div>
              <p className="text-sm font-medium text-[var(--ink)]">Authorised signature</p>
              <p className="text-xs text-[var(--muted)]">Printed at the bottom of bills</p>
            </div>
          </div>
          <label className={`${btnSecondary} min-h-9 cursor-pointer px-3 text-xs`}>
            {uploading === 'signature' ? 'Uploading…' : signaturePreviewUrl ? 'Change' : 'Upload'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploading !== null}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadAsset('signature', file);
              }}
            />
          </label>
        </div>

        {error && <ErrorNote message={error} />}

        <button
          type="button"
          className={`${btnPrimary} w-full`}
          onClick={onClose}
          disabled={uploading !== null}
        >
          Not now, I'll do this later
        </button>
      </div>
    </SheetFrame>
  );
}

type HoursFields = Pick<
  Clinic,
  'bookingStartHour' | 'bookingEndHour' | 'operatingHours' | 'staffBookingBufferHours' | 'closedWeekdays'
>;

function ClinicHoursSheet({ onClose }: { onClose: () => void }) {
  const { form, set, save, saveFieldNow, dirty, busy, error, setError } =
    useClinicSectionForm<HoursFields>(
      (c) => ({
        bookingStartHour: c.bookingStartHour ?? 9,
        bookingEndHour: c.bookingEndHour ?? 17,
        ...(c.operatingHours ? { operatingHours: c.operatingHours } : {}),
        staffBookingBufferHours: c.staffBookingBufferHours ?? 3,
        closedWeekdays: c.closedWeekdays ?? [],
      }),
      NOOP_DIRTY
    );
  const [hoursProblem, setHoursProblem] = useState<string | null>(null);

  async function handlePrimary() {
    setError(null);
    const now = new Date().toISOString();
    if (dirty) {
      if (hoursProblem) {
        setError(hoursProblem);
        return;
      }
      const ok = await save({ hoursConfirmedAt: now });
      if (!ok) return;
    } else {
      const ok = await saveFieldNow({ hoursConfirmedAt: now });
      if (!ok) return;
    }
    onClose();
  }

  const isBusy = busy;

  return (
    <SheetFrame
      title="Check your clinic hours"
      subtitle="Used for the schedule grid and online booking."
      wide
      busy={isBusy}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1 text-xs font-medium text-[var(--muted)]">Open days</p>
          <OpenDaysStrip
            closedWeekdays={form.closedWeekdays ?? []}
            disabled={isBusy}
            onChange={(closedWeekdays) =>
              set({
                closedWeekdays,
                ...(form.operatingHours ? { operatingHours: withOpenDays(form.operatingHours, closedWeekdays) } : {}),
              })
            }
          />
        </div>

        <OperatingHoursEditor
          bufferHours={form.staffBookingBufferHours ?? 3}
          operatingHours={form.operatingHours}
          startHour={form.bookingStartHour ?? 9}
          endHour={form.bookingEndHour ?? 17}
          closedWeekdays={form.closedWeekdays ?? []}
          onChange={(change, problem) => {
            setHoursProblem(problem);
            set(change);
          }}
        />

        {error && <ErrorNote message={error} />}

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            className={`${btnPrimary} w-full`}
            onClick={() => void handlePrimary()}
            disabled={isBusy}
          >
            {isBusy ? 'Saving…' : dirty ? 'Save' : 'Done'}
          </button>
          <button
            type="button"
            className="w-full py-1.5 text-center text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={onClose}
            disabled={isBusy}
          >
            Not now, I'll do this later
          </button>
        </div>
      </div>
    </SheetFrame>
  );
}
