import { OperatingHoursEditor } from './OperatingHoursEditor';
import { ClinicCodeField } from './ClinicCodeField';
import { COUNTRY_CODES } from '@/domain/countryCodes';
import { canonicalTimezone, clinicCountryCode, clinicTimezone, regionSummary, timezoneGroups, timezoneHint } from '@/domain/clinicRegion';
import { MONTH_NAMES } from '@/domain/fiscalYear';
import { PhoneField } from '@/components/PhoneField';
import { type ReactNode, useMemo, useState } from 'react';
import { bestEffortClinicAddress, formatClinicAddress, type StructuredClinicAddress } from '@/domain/clinicAddress';
import { getSupabase, publicLogoUrl } from '@/lib/supabase';
import { type CareLocation, type Clinic } from '@/domain/types';
import { CARE_LOCATION_LABELS, clinicCareLocations, homeCareAvailableForClinic, inpatientAvailableForClinic } from '@/domain/careLocations';
import { validateEmail } from '@/domain/publicBookingDays';
import { noteRemindersOf, type NoteReminders } from '@/domain/noteReminders';
import { ConfirmDialog, Field, inputCls, Pill, SectionCard, Segmented, InfoTip } from '@/components/ui';
import { OpenDaysStrip } from './OpenDaysStrip';
import { withOpenDays } from '@/domain/operatingHours';
import { LetterheadPreview } from './LetterheadPreview';
import { clampBufferHours } from './shiftUtils';
import { toFriendlyMessage } from '@/lib/errors';
import { isValidUpiVpa } from '@/domain/upiPay';
import { useClinicSectionForm, SectionSaveBar, SavedIndicator, SwitchRow } from './settingsShared';
import { useEntitlements } from '@/app/useEntitlements';
import { PLAN_TIER_LABELS, minimumTierFor } from '@/domain/plans';
import { DEFAULT_PRESET_WARDS } from '@/domain/admissions';

type ProfileFields = Pick<
  Clinic,
  | 'name'
  | 'address'
  | 'phone'
  | 'email'
  | 'invoicePrefix'
  | 'walkInMrnoPrefix'
  | 'tagline'
  | 'logoPath'
  | 'signaturePath'
  | 'signatoryName'
  | 'registrationNo'
  | 'registrationPrint'
  | 'invoiceSignatory'
>;

export function ClinicProfileSection({
  onDirtyChange,
  invoicing = true,
  children,
}: {
  onDirtyChange: (dirty: boolean) => void;
  invoicing?: boolean;
  children?: ReactNode;
}) {
  const { clinic, form, set, save, cancel, saveFieldNow, dirty, saved, busy, error, setError, showSaveBar } =
    useClinicSectionForm<ProfileFields>(
      (c) => ({
        name: c.name,
        tagline: c.tagline ?? null,
        address: c.address,
        phone: c.phone,
        email: c.email,
        invoicePrefix: c.invoicePrefix,
        walkInMrnoPrefix: c.walkInMrnoPrefix,
        logoPath: c.logoPath,
        signaturePath: c.signaturePath,
        signatoryName: c.signatoryName ?? null,
        registrationNo: c.registrationNo ?? null,
        registrationPrint: c.registrationPrint ?? 'therapist',
        invoiceSignatory: c.invoiceSignatory ?? 'clinic',
      }),
      onDirtyChange
    );
  // A profile that is filled in is rarely revisited: it opens as a one-glance summary with an Edit button, and stays
  // open while anything needed on bills is missing or while there are unsaved changes.
  const profileComplete = Boolean(
    clinic.name?.trim() && clinic.address?.trim() && clinic.phone?.trim() && clinic.invoicePrefix?.trim()
  );
  const [editingProfile, setEditingProfile] = useState(false);
  const showProfileForm = !profileComplete || editingProfile || dirty;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [expandedPreview, setExpandedPreview] = useState(false);
  const [confirmRemoveAsset, setConfirmRemoveAsset] = useState<'logo' | 'signature' | null>(null);
  const initialAddr = useMemo(() => bestEffortClinicAddress(clinic.address), [clinic.address]);
  const [addrDraft, setAddrDraft] = useState<StructuredClinicAddress>(initialAddr.structured);
  const isIndia = clinicCountryCode(clinic) === '+91';
  const logoPreviewUrl = publicLogoUrl(form.logoPath);
  const showOneLineCommaHint =
    !initialAddr.moved &&
    !addrDraft.city.trim() &&
    !addrDraft.state.trim() &&
    !addrDraft.postalCode.trim() &&
    addrDraft.street.includes(',');

  function updateStructuredAddress(patch: Partial<StructuredClinicAddress>) {
    const next = { ...addrDraft, ...patch };
    setAddrDraft(next);
    set({ address: formatClinicAddress(next) });
  }
  // Partner name and logo are edited in Payments & billing → Partner revenue share; the letterhead preview shows the saved ones.
  const partnerLogoPreviewUrl = clinic.hasPartner ? publicLogoUrl(clinic.partnerHospitalLogoPath) : null;
  const signaturePreviewUrl = publicLogoUrl(form.signaturePath);

  async function uploadLogo(file: File) {
    setError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setError('Logo upload needs a connection.');
      return;
    }
    const path = `${clinic.id}/logo-${Date.now()}.${file.name.split('.').pop()}`;
    const { error: uploadError } = await supabase.storage.from('clinic-assets').upload(path, file);
    if (uploadError) {
      setError(`Upload failed: ${toFriendlyMessage(uploadError)}`);
      return;
    }
    await saveFieldNow({ logoPath: path } as Partial<ProfileFields>);
  }

  async function uploadSignature(file: File) {
    setError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setError('Signature upload needs a connection.');
      return;
    }
    const path = `${clinic.id}/signature-${Date.now()}.${file.name.split('.').pop()}`;
    const { error: uploadError } = await supabase.storage.from('clinic-assets').upload(path, file);
    if (uploadError) {
      setError(`Upload failed: ${toFriendlyMessage(uploadError)}`);
      return;
    }
    await saveFieldNow({ signaturePath: path } as Partial<ProfileFields>);
  }

  // The email is optional, but if there is one it has to look like an address: it prints on bills and receipts.
  const emailProblem = validateEmail(form.email ?? '');
  const registrationPrint = form.registrationPrint ?? 'therapist';
  const invoiceSignatory = form.invoiceSignatory ?? 'clinic';
  const needsClinicRegNo = registrationPrint === 'clinic' || registrationPrint === 'both';
  const registrationProblem =
    needsClinicRegNo && !(form.registrationNo ?? '').trim()
      ? "Enter the clinic registration number, or switch back to each therapist's own."
      : null;

  async function saveProfile() {
    if (emailProblem || registrationProblem) return;
    await save();
  }

  return (
    // Both columns pin to row 1 explicitly (same reasoning as
    // PatientProfilePage.tsx's identical grid): without `desktop:row-start-1`
    // on both, grid auto-placement would put the side column (first in DOM,
    // at col-start-2) in row 1, then drop the main column to row 2.
    <div className="grid grid-cols-1 gap-6 desktop:grid-cols-[minmax(0,1fr)_16rem] desktop:items-start">
      <div className="order-1 min-w-0 space-y-6 desktop:order-none desktop:col-start-1 desktop:row-start-1">
        <SectionCard
          id="settings-card-general-profile"
          title="Clinic profile"
          action={
            profileComplete && !dirty ? (
              <div className="flex items-center gap-3">
                {!showProfileForm && (
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)] hover:underline"
                    onClick={() => setExpandedPreview(true)}
                  >
                    Preview invoice
                  </button>
                )}
                <button
                  type="button"
                  aria-expanded={showProfileForm}
                  className="text-sm font-semibold text-[var(--teal)] hover:underline"
                  onClick={() => setEditingProfile((v) => !v)}
                >
                  {showProfileForm ? 'Hide' : 'Edit'}
                </button>
              </div>
            ) : undefined
          }
        >
          {!showProfileForm && (
            <div className="space-y-3.5">
              <div className="flex items-start gap-3.5">
                {logoPreviewUrl ? (
                  <img src={logoPreviewUrl} alt="Clinic logo" className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border)] bg-white object-contain p-1" />
                ) : null}
                <div className="min-w-0">
                  <p className="font-semibold leading-snug text-[var(--ink)]">{form.name}</p>
                  {form.tagline && (
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{form.tagline}</p>
                  )}
                </div>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-t border-[var(--border)] pt-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-[var(--muted)]">Address</dt>
                  <dd className="mt-0.5 whitespace-pre-line text-[var(--ink)]">{form.address || '—'}</dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">Contact</dt>
                  <dd className="mt-0.5 space-y-0.5 text-[var(--ink)]">
                    {form.phone && <p>{form.phone}</p>}
                    {form.email && <p className="break-all text-[var(--muted)]">{form.email}</p>}
                    {!form.phone && !form.email && <p>—</p>}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">Bills &amp; Patient IDs</dt>
                  <dd className="mt-0.5 font-mono text-[var(--ink)]">Code {form.invoicePrefix}</dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--muted)]">Authorised signatory</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {form.signatoryName?.trim() || (invoiceSignatory === 'partners' ? 'Each partner signs their own bills' : 'Blank signature line')}
                  </dd>
                </div>
              </dl>
            </div>
          )}
          {showProfileForm && (
          <fieldset disabled={busy} className="contents">
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row gap-6 items-start">
                <div className="shrink-0 flex flex-col items-center gap-2">
                  {logoPreviewUrl ? (
                    <img
                      src={logoPreviewUrl}
                      alt="Clinic logo"
                      className="h-20 w-20 object-contain rounded-xl border border-[var(--border)] bg-white p-2 shadow-sm"
                    />
                  ) : (
                    <div className="h-20 w-20 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-sm flex items-center justify-center text-[var(--muted)]">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <label className="cursor-pointer text-xs font-semibold text-[var(--teal)] hover:underline">
                      {logoPreviewUrl ? 'Change logo' : 'Upload logo'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && void uploadLogo(e.target.files[0])}
                      />
                    </label>
                    {logoPreviewUrl && (
                      <button
                        type="button"
                        className="text-xs font-medium text-[var(--rust)] hover:underline"
                        onClick={() => setConfirmRemoveAsset('logo')}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 w-full space-y-4">
                  <div className="flex flex-wrap gap-4">
                    <div className="flex-1 min-w-[200px]">
                      <Field label="Clinic name" htmlFor="clinic-name">
                        <input
                          id="clinic-name"
                          className={inputCls}
                          value={form.name}
                          autoComplete="organization"
                          onChange={(e) => set({ name: e.target.value })}
                          placeholder="Your clinic name"
                        />
                      </Field>
                    </div>
                  </div>

                  <Field label="Tagline (optional)" htmlFor="clinic-tagline" hint="One line under your clinic name on bills and receipts.">
                    <input
                      id="clinic-tagline"
                      className={inputCls}
                      maxLength={60}
                      value={form.tagline ?? ''}
                      onChange={(e) => set({ tagline: e.target.value || null })}
                      placeholder="e.g. Physiotherapy and Sports Rehabilitation"
                    />
                  </Field>

                  <div className="space-y-3">
                    <span className="block text-label font-medium text-[var(--muted)]">Address</span>
                    <div className="space-y-3">
                      <Field label="Street / Building" htmlFor="clinic-address-street">
                        <input
                          id="clinic-address-street"
                          type="text"
                          className={inputCls}
                          autoComplete="street-address"
                          placeholder={isIndia ? 'e.g. 12 Main Road, Near Bus Stand' : 'e.g. 12 High Street, Suite 4'}
                          value={addrDraft.street}
                          onChange={(e) => updateStructuredAddress({ street: e.target.value })}
                        />
                      </Field>
                      {showOneLineCommaHint && (
                        <p className="-mt-1.5 text-xs text-[var(--muted)]">
                          Move the city, state and PIN into their own boxes so they print neatly.
                        </p>
                      )}
                      {initialAddr.moved && (
                        <p className="-mt-1.5 text-xs text-[var(--amber-strong)]">
                          We moved your address into these boxes. Check it, then Save.
                        </p>
                      )}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Field label="City" htmlFor="clinic-address-city">
                          <input
                            id="clinic-address-city"
                            type="text"
                            className={inputCls}
                            autoComplete="address-level2"
                            placeholder={isIndia ? 'e.g. Chennai' : 'City'}
                            value={addrDraft.city}
                            onChange={(e) => updateStructuredAddress({ city: e.target.value })}
                          />
                        </Field>
                        <Field label={isIndia ? 'State' : 'State / Region'} htmlFor="clinic-address-state">
                          <input
                            id="clinic-address-state"
                            type="text"
                            className={inputCls}
                            autoComplete="address-level1"
                            placeholder={isIndia ? 'e.g. Tamil Nadu' : 'Region'}
                            value={addrDraft.state}
                            onChange={(e) => updateStructuredAddress({ state: e.target.value })}
                          />
                        </Field>
                        <Field label={isIndia ? 'PIN' : 'Postal code'} htmlFor="clinic-address-postal">
                          <input
                            id="clinic-address-postal"
                            type="text"
                            className={inputCls}
                            autoComplete="postal-code"
                            placeholder={isIndia ? 'e.g. 638001' : 'Postal code'}
                            value={addrDraft.postalCode}
                            onChange={(e) => updateStructuredAddress({ postalCode: e.target.value })}
                          />
                        </Field>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <div className="flex-1 min-w-[140px]">
                      <Field label="Phone" htmlFor="clinic-phone">
                        <PhoneField
                          id="clinic-phone"
                          value={form.phone ?? ''}
                          onChange={(phone) => set({ phone: phone || null })}
                          ariaLabel="Clinic phone"
                        />
                      </Field>
                    </div>
                    <div className="flex-[1.5] min-w-[200px]">
                      <Field label="Email" htmlFor="clinic-email">
                        {/* An email keyboard on phones (with @ and .com), no auto-capital or spell-check, and a plain
                              message under the box when what is typed can't be an address. */}
                        <input
                          id="clinic-email"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          className={inputCls}
                          value={form.email ?? ''}
                          aria-invalid={emailProblem ? true : undefined}
                          aria-describedby={emailProblem ? 'clinic-email-problem' : undefined}
                          onChange={(e) => set({ email: e.target.value.trim() || null })}
                          placeholder="clinic@example.com"
                        />
                        {emailProblem && (
                          <p id="clinic-email-problem" role="alert" className="mt-1 text-hint text-[var(--rust)]">
                            {emailProblem}
                          </p>
                        )}
                      </Field>
                    </div>
                  </div>

                  <ClinicCodeField
                    invoicePrefix={form.invoicePrefix ?? ''}
                    walkInMrnoPrefix={form.walkInMrnoPrefix}
                    fyStartMonth={clinic.fyStartMonth}
                    invoicing={invoicing}
                    onChange={(code) => set(code)}
                  />
                </div>
              </div>

              <div className="space-y-6 border-t border-[var(--border)] pt-6">
                {/* Registration number on printed documents */}
                <fieldset className="space-y-3">
                  <legend className="text-label font-medium text-[var(--muted)]">
                    Registration number on documents
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { value: 'therapist', label: "Each therapist's own" },
                        { value: 'clinic', label: 'One clinic number' },
                        { value: 'both', label: 'Both' },
                      ] as const
                    ).map((opt) => {
                      const active = registrationPrint === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-deep)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/60'
                          }`}
                        >
                          <input
                            type="radio"
                            name="clinic-registration-print"
                            value={opt.value}
                            checked={active}
                            onChange={() => set({ registrationPrint: opt.value })}
                            className="accent-[var(--teal)]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  {needsClinicRegNo && (
                    <div className="max-w-xs">
                      <Field label="Clinic registration no." htmlFor="clinic-registration-no">
                        <input
                          id="clinic-registration-no"
                          type="text"
                          className={inputCls}
                          value={form.registrationNo ?? ''}
                          aria-invalid={registrationProblem ? true : undefined}
                          aria-describedby={registrationProblem ? 'clinic-registration-problem' : undefined}
                          onChange={(e) => set({ registrationNo: e.target.value || null })}
                          placeholder="e.g. KPME/BLR/2021/1042"
                        />
                        {registrationProblem && (
                          <p
                            id="clinic-registration-problem"
                            role="alert"
                            className="mt-1 text-hint text-[var(--rust)]"
                          >
                            {registrationProblem}
                          </p>
                        )}
                      </Field>
                    </div>
                  )}
                </fieldset>

                {/* Who signs invoices */}
                <fieldset className="space-y-2 border-t border-[var(--border)] pt-5">
                  <legend className="text-label font-medium text-[var(--muted)]">
                    Who signs bills
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { value: 'clinic', label: 'The clinic signatory' },
                        { value: 'partners', label: 'Each partner signs their own' },
                      ] as const
                    ).map((opt) => {
                      const active = invoiceSignatory === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-deep)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/60'
                          }`}
                        >
                          <input
                            type="radio"
                            name="clinic-invoice-signatory"
                            value={opt.value}
                            checked={active}
                            onChange={() => set({ invoiceSignatory: opt.value })}
                            className="accent-[var(--teal)]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-hint text-[var(--muted)] leading-relaxed">
                    {invoiceSignatory === 'partners'
                      ? 'A partner is an admin who also treats patients. A bill for one partner’s own visits carries the signature they add in My account. Every other bill, a bill shared between therapists, and a partner with no signature yet use the clinic signatory below.'
                      : 'Every bill and receipt carries the clinic signatory below.'}
                  </p>
                </fieldset>

                {/* Signature Column */}
                <div className="border-t border-[var(--border)] pt-5">
                  <p className="mb-1.5 block text-label font-medium text-[var(--muted)]">Authorised signature</p>
                  <p className="text-hint text-[var(--muted)] mb-3 leading-relaxed">
                    Printed on bills, receipts and session logs in place of the blank signature line, with the signatory&apos;s
                    name below it. Clinical notes use the treating therapist&apos;s own signature.
                  </p>
                  <label className="mb-3 block max-w-xs">
                    <span className="mb-1 block text-label font-medium text-[var(--muted)]">Signatory name</span>
                    <input
                      type="text"
                      className={inputCls}
                      value={form.signatoryName ?? ''}
                      placeholder="e.g. Dr Anita Rao"
                      onChange={(e) => set({ signatoryName: e.target.value || null })}
                    />
                  </label>
                  <div className="flex flex-col items-start gap-2">
                    {signaturePreviewUrl ? (
                      <img
                        src={signaturePreviewUrl}
                        alt="Signature"
                        className="h-16 w-32 object-contain rounded border border-[var(--border)] bg-white p-1 shadow-sm"
                      />
                    ) : (
                      <div className="h-16 w-32 rounded bg-white border border-[var(--border)] shadow-sm flex items-center justify-center text-[var(--muted)] text-caption">
                        No signature
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <label className="cursor-pointer text-xs font-semibold text-[var(--teal)] hover:underline">
                        {signaturePreviewUrl ? 'Change signature' : 'Upload signature'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => e.target.files?.[0] && void uploadSignature(e.target.files[0])}
                        />
                      </label>
                      {signaturePreviewUrl && (
                        <button
                          type="button"
                          className="text-xs font-medium text-[var(--rust)] hover:underline"
                          onClick={() => setConfirmRemoveAsset('signature')}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </fieldset>
          )}

          {showSaveBar && showProfileForm && (
            <SectionSaveBar
              dirty={dirty}
              saved={saved}
              busy={busy}
              onSave={() => void saveProfile()}
              saveDisabled={
                !(form.invoicePrefix ?? '').trim() || emailProblem !== null || registrationProblem !== null
              }
              onCancel={() => {
                cancel();
                setAddrDraft(bestEffortClinicAddress(clinic.address).structured);
              }}
              error={error}
            />
          )}
          <ConfirmDialog
            open={confirmRemoveAsset !== null}
            title={confirmRemoveAsset === 'logo' ? 'Remove clinic logo?' : 'Remove authorised signature?'}
            message={
              confirmRemoveAsset === 'logo'
                ? 'Bills, receipts and notes will print without a logo until you upload a new one.'
                : 'Bills, receipts and session logs will print with a blank signature line until you upload a new one.'
            }
            confirmLabel="Remove"
            destructive
            onCancel={() => setConfirmRemoveAsset(null)}
            onConfirm={() => {
              const target = confirmRemoveAsset;
              setConfirmRemoveAsset(null);
              if (target === 'logo') void saveFieldNow({ logoPath: null } as Partial<ProfileFields>);
              if (target === 'signature') void saveFieldNow({ signaturePath: null } as Partial<ProfileFields>);
            }}
          />
        </SectionCard>
        {children}
      </div>

      {/* One mounted instance — stacks inline below the form on mobile,
          sits as a sticky sidebar on desktop, via the grid order/placement
          above rather than mounting (and re-rendering, and double-fetching
          images for) two separate copies. */}
      <div className="order-2 desktop:order-none desktop:sticky desktop:top-20 desktop:col-start-2 desktop:row-start-1 desktop:w-[16rem] desktop:shrink-0">
        {/* On phones the preview is tall, so it stays folded until asked for; beside the form on desktop it is always shown. */}
        <button
          type="button"
          className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--teal)] desktop:hidden"
          aria-expanded={previewOpen}
          onClick={() => setPreviewOpen((v) => !v)}
        >
          {previewOpen ? 'Hide invoice preview' : 'Show invoice preview'}
          <span aria-hidden="true">{previewOpen ? '▴' : '▾'}</span>
        </button>
        <div className={`${previewOpen ? 'mt-3 block' : 'hidden'} desktop:mt-0 desktop:block`}>
          <LetterheadPreview
            draft={{
              name: form.name,
              tagline: form.tagline,
              address: form.address,
              phone: form.phone,
              email: form.email,
              gstNo: clinic.gstNo,
              partnerHospitalName: clinic.hasPartner ? clinic.partnerHospitalName : null
            }}
            logoUrl={logoPreviewUrl}
            partnerLogoUrl={partnerLogoPreviewUrl}
            expanded={expandedPreview}
            onExpandedChange={setExpandedPreview}
          />
        </div>
      </div>
    </div>
  );
}

type ClinicRegionFields = Pick<Clinic, 'timezone' | 'defaultCountryCode' | 'fyStartMonth'>;
type DailyAgendaFields = Pick<Clinic, 'agendaEnabled' | 'agendaHour'>;

/** Time zone and phone country code: what every server-sent time and every new phone number starts from. */
/** Evening hours offered for the agenda email (clinic time). */
const AGENDA_HOURS = [16, 17, 18, 19, 20, 21, 22];

const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12}:00 ${hour < 12 ? 'am' : 'pm'}`;

export function ClinicRegionSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { clinic, form, saveFieldNow, savedKey, busy, error } = useClinicSectionForm<ClinicRegionFields>(
    (c) => ({
      timezone: clinicTimezone(c),
      defaultCountryCode: clinicCountryCode(c),
      fyStartMonth: c.fyStartMonth,
    }),
    onDirtyChange
  );
  // A new time zone shifts the times on the public booking page and in the emailed agendas, so it asks first.
  const [pendingZone, setPendingZone] = useState<string | null>(null);
  const [showAllZones, setShowAllZones] = useState(false);
  const zoneGroups = useMemo(() => timezoneGroups(form.timezone ?? 'Asia/Kolkata', showAllZones), [form.timezone, showAllZones]);
  // The region is one line of text until someone wants to change it. A disclosure, not a lock: nothing is disabled.
  const [open, setOpen] = useState(false);
  const country = COUNTRY_CODES.find((c) => c.code === (form.defaultCountryCode ?? '+91'));
  const summary = regionSummary({
    country: country?.code ? `${country.name} (${country.code})` : 'Other country',
    timezone: form.timezone ?? 'Asia/Kolkata',
    fyStartMonth: form.fyStartMonth,
  });

  function onZoneChange(nextZone: string) {
    if (canonicalTimezone(nextZone) === canonicalTimezone(form.timezone ?? 'Asia/Kolkata')) return;
    setPendingZone(nextZone);
  }

  return (
    <div>
      <SectionCard
        id="settings-card-region"
        title="Region (set automatically)"
      >
        <fieldset disabled={busy} className="contents">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-[var(--ink)]" data-testid="region-summary">
              {summary}
            </p>
            <button
              type="button"
              className="min-h-8 shrink-0 rounded-md px-2 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--paper)]"
              aria-expanded={open}
              disabled={busy}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? 'Hide' : 'Change'}
            </button>
          </div>
          {open && (
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label={
                  <span className="inline-flex items-center gap-2">
                    <span>
                      Time zone
                      <InfoTip text="Emails, push notifications, the daily agenda and your public booking page show times in this zone." />
                    </span>
                    <SavedIndicator show={savedKey === 'timezone'} />
                  </span>
                }
                htmlFor="clinic-timezone"
              >
                <select
                  id="clinic-timezone"
                  className={inputCls}
                  value={canonicalTimezone(form.timezone ?? 'Asia/Kolkata')}
                  onChange={(e) => onZoneChange(e.target.value)}
                >
                  {zoneGroups.map((group) => (
                    <optgroup key={group.region} label={group.region}>
                      {group.zones.map((z) => (
                        <option key={z.zone} value={z.zone}>
                          {z.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <span className="mt-1 block text-hint text-[var(--muted)]">
                  {timezoneHint(form.timezone ?? 'Asia/Kolkata')}
                  {!showAllZones && (
                    <>
                      {' · '}
                      <button type="button" className="font-medium text-[var(--teal)] hover:underline" onClick={() => setShowAllZones(true)}>
                        Not listed? Show all time zones
                      </button>
                    </>
                  )}
                </span>
              </Field>
              <Field
                label={
                  <span className="inline-flex items-center gap-2">
                    <span>
                      Phone country code
                      <InfoTip text="New phone numbers start with this code. Each number can still use another." />
                    </span>
                    <SavedIndicator show={savedKey === 'defaultCountryCode'} />
                  </span>
                }
                htmlFor="clinic-country-code"
              >
                <select
                  id="clinic-country-code"
                  className={inputCls}
                  value={form.defaultCountryCode ?? '+91'}
                  onChange={(e) => void saveFieldNow({ defaultCountryCode: e.target.value }, 'defaultCountryCode')}
                >
                  {COUNTRY_CODES.filter((c) => c.code).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.name} {c.code}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={
                  <span className="inline-flex items-center gap-2">
                    <span>
                      Financial year starts in
                      <InfoTip text="Invoice numbers restart each financial year (for example BM/26-27/0001). April is the usual choice in India." />
                    </span>
                    <SavedIndicator show={savedKey === 'fyStartMonth'} />
                  </span>
                }
                htmlFor="clinic-fy-start"
                hint={form.fyStartMonth !== clinic.fyStartMonth ? 'Applies to invoices issued from now on. Invoices already issued keep their numbers.' : undefined}
              >
                <select
                  id="clinic-fy-start"
                  className={inputCls}
                  value={form.fyStartMonth}
                  onChange={(e) => void saveFieldNow({ fyStartMonth: Number(e.target.value) }, 'fyStartMonth')}
                >
                  {MONTH_NAMES.map((label, i) => (
                    <option key={label} value={i + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </fieldset>
        {error && <p role="alert" className="mt-2 text-xs text-[var(--rust)]">{error}</p>}
        <ConfirmDialog
          open={pendingZone !== null}
          title="Change the time zone?"
          message="Times patients and staff see in booking pages and emails will change."
          confirmLabel="Change time zone"
          onCancel={() => setPendingZone(null)}
          onConfirm={() => {
            const next = pendingZone;
            setPendingZone(null);
            if (next) void saveFieldNow({ timezone: next }, 'timezone');
          }}
        />
      </SectionCard>
    </div>
  );
}

export function DailyAgendaSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { form, saveFieldNow, savedKey, busy, error } = useClinicSectionForm<DailyAgendaFields>(
    (c) => ({
      agendaEnabled: c.agendaEnabled !== false,
      agendaHour: c.agendaHour ?? 20,
    }),
    onDirtyChange
  );

  return (
    <SectionCard id="settings-card-daily-agenda" title="Daily agenda email">
      <fieldset disabled={busy} className="contents">
        <div className="space-y-2.5">
          <SwitchRow
            label="Daily agenda email"
            hint="Each therapist with a login gets tomorrow's appointments in one email, with a calendar file."
            checked={form.agendaEnabled !== false}
            saved={savedKey === 'agendaEnabled'}
            onChange={(v) => void saveFieldNow({ agendaEnabled: v }, 'agendaEnabled')}
          />
          {form.agendaEnabled !== false && (
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="clinic-agenda-hour" className="text-xs font-medium text-[var(--muted)]">
                Send at
              </label>
              <select
                id="clinic-agenda-hour"
                className={`${inputCls} w-auto min-w-[7.5rem] py-1.5 text-sm`}
                value={form.agendaHour ?? 20}
                onChange={(e) => void saveFieldNow({ agendaHour: Number(e.target.value) }, 'agendaHour')}
              >
                {[...new Set([...AGENDA_HOURS, form.agendaHour ?? 20])].sort((a, b) => a - b).map((hour) => (
                  <option key={hour} value={hour}>
                    {hourLabel(hour)}
                  </option>
                ))}
              </select>
              <SavedIndicator show={savedKey === 'agendaHour'} />
            </div>
          )}
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-2 text-xs text-[var(--rust)]">{error}</p>}
    </SectionCard>
  );
}

type ClinicHoursFields = Pick<
  Clinic,
  | 'bookingStartHour'
  | 'bookingEndHour'
  | 'operatingHours'
  | 'staffBookingBufferHours'
  | 'closedWeekdays'
  | 'slotDurationMinutes'
>;

export function ClinicHoursSection({
  onDirtyChange,
  onOpenWorkingHours,
}: {
  onDirtyChange: (dirty: boolean) => void;
  onOpenWorkingHours?: () => void;
}) {
  const { form, set, save, cancel, dirty, saved, busy, error, setError, showSaveBar } =
    useClinicSectionForm<ClinicHoursFields>(
      (c) => ({
        bookingStartHour: c.bookingStartHour ?? 9,
        bookingEndHour: c.bookingEndHour ?? 17,
        // Only present once the clinic has set some (or the editor changes it): a clinic row saved before the
        // operating_hours migration is applied must not start sending a column the database does not have yet.
        ...(c.operatingHours ? { operatingHours: c.operatingHours } : {}),
        staffBookingBufferHours: c.staffBookingBufferHours ?? 3,
        closedWeekdays: c.closedWeekdays ?? [],
        slotDurationMinutes: c.slotDurationMinutes ?? 30,
      }),
      onDirtyChange
    );
  // What is wrong with the hours as typed (a second session that starts before the first ends, ...): Save refuses until it is fixed.
  const [hoursProblem, setHoursProblem] = useState<string | null>(null);
  async function saveHours() {
    if (hoursProblem) {
      setError(hoursProblem);
      return;
    }
    await save({ hoursConfirmedAt: new Date().toISOString() });
  }

  return (
    <div>
      <SectionCard
        id="settings-card-booking-hours"
        title="Hours & closures"
      >
        <fieldset disabled={busy} className="contents">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <p className="mb-1 text-xs font-medium text-[var(--muted)]">
                Open days
                <InfoTip text="The days the clinic is open every week. Holidays and one-off closures are set on the Schedule." />
              </p>
              <OpenDaysStrip closedWeekdays={form.closedWeekdays ?? []} disabled={busy} onChange={(closedWeekdays) =>
                set({ closedWeekdays, ...(form.operatingHours ? { operatingHours: withOpenDays(form.operatingHours, closedWeekdays) } : {}) })
              }
              />
            </div>

            <div className="sm:col-span-2">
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
            </div>

            <p className="sm:col-span-2 border-t border-[var(--border)] pt-4 text-sm font-semibold text-[var(--ink)]">
              Appointments
            </p>

            <Field
              label={
                <>
                  Appointment length
                  <InfoTip text="The length of a standard appointment. Online booking offers patients start times at this interval." />
                </>
              }
            >
              <select
                className={inputCls}
                value={form.slotDurationMinutes ?? 30}
                onChange={(e) => set({ slotDurationMinutes: Number(e.target.value) })}
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </Field>

            <Field
              label="Staff can book outside opening hours"
              htmlFor="staff-booking-buffer"
              hint="For early or late appointments that staff add. Patients booking online only see opening hours."
            >
              <select
                id="staff-booking-buffer"
                className={inputCls}
                value={form.staffBookingBufferHours ?? 3}
                onChange={(e) => set({ staffBookingBufferHours: clampBufferHours(Number(e.target.value)) })}
              >
                {[...new Set([0, 1, 2, 3, 4, 5, 6, form.staffBookingBufferHours ?? 3])]
                  .sort((x, y) => x - y)
                  .map((hours) => (
                    <option key={hours} value={hours}>
                      {hours === 0 ? 'No, opening hours only' : `Up to ${hours} hour${hours === 1 ? '' : 's'} before and after`}
                    </option>
                  ))}
              </select>
            </Field>

          </div>
        </fieldset>
        <p className="mt-3 text-xs text-[var(--muted)]">
          Holidays and one-off closures are set on the{' '}
          <span className="font-medium text-[var(--ink)]">Schedule</span>.
          {onOpenWorkingHours && (
            <>
              {' '}Your own working hours are in{' '}
              <button
                type="button"
                onClick={onOpenWorkingHours}
                className="font-medium text-[var(--teal)] hover:underline"
              >
                Team → Working hours
              </button>
              .
            </>
          )}
        </p>
        {showSaveBar && (
          <SectionSaveBar
            dirty={dirty}
            saved={saved}
            busy={busy}
            onSave={() => void saveHours()}
            onCancel={() => {
              cancel();
              setHoursProblem(null);
            }}
            error={error}
          />
        )}
      </SectionCard>
    </div>
  );
}

type AfterVisitFields = Pick<Clinic, 'clinicalDocsEnabled' | 'noteReminders' | 'enablePatientComms' | 'googleReviewUrl' | 'hepRequirePin'>;

/**
 * What staff are offered right after logging a visit: a prompt for the clinical note, and a feedback request (with the
 * clinic's Google review link). Both sit here, on General, so a plan without invoicing reaches them too.
 */
export function AfterVisitSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { form, set, save, cancel, saveFieldNow, dirty, saved, savedKey, busy, error, showSaveBar } = useClinicSectionForm<AfterVisitFields>(
    (c) => ({
      clinicalDocsEnabled: c.clinicalDocsEnabled ?? false,
      noteReminders: noteRemindersOf(c),
      enablePatientComms: c.enablePatientComms ?? false,
      googleReviewUrl: c.googleReviewUrl ?? null,
      hepRequirePin: c.hepRequirePin ?? true,
    }),
    onDirtyChange
  );

  return (
    <div>
      <SectionCard id="settings-card-after-visit" title="After a visit">
        <fieldset disabled={busy} className="contents">
          <div className="space-y-3">
            <SwitchRow
              label="Remind therapists to write clinical notes"
              hint="When off, therapists can still open a patient's notes from their profile."
              checked={form.clinicalDocsEnabled ?? false}
              saved={savedKey === 'clinicalDocsEnabled'}
              onChange={(v) => void saveFieldNow({ clinicalDocsEnabled: v }, 'clinicalDocsEnabled')}
            />
            {form.clinicalDocsEnabled && (
              <div className="space-y-1.5 border-l-2 border-[var(--border)] pl-3" data-testid="note-reminders">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-sm">Remind about</span>
                  <Segmented<NoteReminders>
                    label="Remind about notes for"
                    options={[
                      { value: 'key', label: 'Key visits only' },
                      { value: 'every', label: 'Every visit' },
                    ]}
                    value={form.noteReminders ?? 'key'}
                    onChange={(v) => void saveFieldNow({ noteReminders: v }, 'noteReminders')}
                  />
                  {savedKey === 'noteReminders' && <span className="text-xs text-[var(--moss)]" role="status">Saved</span>}
                </div>
                <p className="text-xs text-[var(--muted)]">
                  {(form.noteReminders ?? 'key') === 'key'
                    ? 'First visit, first visit after 90 days away, a visit with a new condition, and when a progress review is due. A note can still be added to any visit.'
                    : 'Every visit without a note is flagged.'}
                </p>
              </div>
            )}
            <SwitchRow
              label="Require 4-digit PIN on home exercise links"
              hint="When off, opening the link shows the patient's exercises right away without a PIN."
              checked={form.hepRequirePin ?? true}
              saved={savedKey === 'hepRequirePin'}
              onChange={(v) => void saveFieldNow({ hepRequirePin: v }, 'hepRequirePin')}
            />
            <SwitchRow
              label="Ask patients for feedback"
              hint="Staff can send a one-time feedback link by WhatsApp. No patient login needed."
              checked={form.enablePatientComms ?? false}
              saved={savedKey === 'enablePatientComms'}
              onChange={(v) => void saveFieldNow({ enablePatientComms: v }, 'enablePatientComms')}
            />
            {form.enablePatientComms && (
              <Field
                label={
                  <>
                    Google review link (optional)
                    <InfoTip text="Your clinic's Google review page. Set it to offer a 'Leave a Google review' prompt to patients who rate 5 stars, and an 'Ask for a Google review' action for staff. Leave blank to skip Google review nudges." />
                  </>
                }
                htmlFor="clinic-google-review"
              >
                <input
                  id="clinic-google-review"
                  type="url"
                  className={inputCls}
                  placeholder="https://g.page/r/…/review"
                  value={form.googleReviewUrl ?? ''}
                  onChange={(e) => set({ googleReviewUrl: e.target.value.trim() || null })}
                />
              </Field>
            )}
          </div>
        </fieldset>
        {showSaveBar && (
          <SectionSaveBar dirty={dirty} saved={saved} busy={busy} onSave={() => void save()} onCancel={cancel} error={error} />
        )}
      </SectionCard>
    </div>
  );
}

type CareLocationFields = Pick<Clinic, 'careLocations' | 'wards' | 'ipBilledByPartner'>;

/**
 * Where the clinic sees patients. Clinic, Home visit and Inpatient are switches (at least one stays on). Inpatient needs
 * a plan with the `inpatient` feature (Clinic and above); a lower plan sees which plan has it instead of a switch. With one place on, nothing about location is asked anywhere in the app.
 */
export function CareLocationsSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { clinic, form, set, save, cancel, saveFieldNow, dirty, saved, savedKey, busy, error, showSaveBar } = useClinicSectionForm<CareLocationFields>(
    (c) => ({
      careLocations: clinicCareLocations(c),
      wards: c.wards ?? null,
      ipBilledByPartner: c.ipBilledByPartner ?? false,
    }),
    onDirtyChange
  );
  const entitlements = useEntitlements(clinic.id);
  const inpatientEnabled = inpatientAvailableForClinic(clinic);
  const homeEnabled = homeCareAvailableForClinic(clinic);
  const on = clinicCareLocations(form);
  const toggle = (loc: CareLocation, next: boolean) => {
    if (loc === 'home' && next && !homeEnabled) return;
    if (loc === 'ward' && next && (!inpatientEnabled || !entitlements.can('inpatient'))) return;
    const list = next ? [...on, loc] : on.filter((l) => l !== loc);
    if (list.length === 0) return;
    void saveFieldNow({ careLocations: clinicCareLocations({ careLocations: list }) }, `loc-${loc}`);
  };
  const onlyOne = on.length === 1;

  const [newWard, setNewWard] = useState('');
  const activeWards = form.wards && form.wards.length > 0 ? form.wards : DEFAULT_PRESET_WARDS;
  const missingPresets = DEFAULT_PRESET_WARDS.filter(
    (p) => !activeWards.some((w) => w.toLowerCase() === p.toLowerCase())
  );
  const addWard = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (activeWards.some((w) => w.toLowerCase() === trimmed.toLowerCase())) return;
    set({ wards: [...activeWards, trimmed] });
    setNewWard('');
  };
  const removeWard = (name: string) => {
    const next = activeWards.filter((w) => w.toLowerCase() !== name.toLowerCase());
    set({ wards: next });
  };

  return (
    <SectionCard id="settings-card-care-locations" title="Places you see patients">
      <fieldset disabled={busy} className="contents">
        <p className="mb-3 text-sm text-[var(--muted)]">
          Turn on every place you treat patients. With one place on, nothing about location is asked anywhere in the app.
        </p>
        <div className="space-y-3">
          <SwitchRow
            label={CARE_LOCATION_LABELS.clinic}
            hint="Patients come to you."
            checked={on.includes('clinic')}
            disabled={onlyOne && on.includes('clinic')}
            saved={savedKey === 'loc-clinic'}
            onChange={(v) => toggle('clinic', v)}
          />
          <SwitchRow
            label={CARE_LOCATION_LABELS.home}
            badge={homeEnabled ? undefined : <Pill tone="slate">Coming soon</Pill>}
            hint="You go to the patient. Adds an optional address on each patient."
            checked={on.includes('home')}
            // A clinic outside the test list that already has it on keeps it and can only turn it off.
            disabled={(onlyOne && on.includes('home')) || (!homeEnabled && !on.includes('home'))}
            saved={savedKey === 'loc-home'}
            onChange={(v) => toggle('home', v)}
          />
          {!inpatientEnabled ? (
            <SwitchRow
              label={CARE_LOCATION_LABELS.ward}
              badge={<Pill tone="slate">Coming soon</Pill>}
              hint="Admit patients, ward rounds, discharge bill."
              checked={on.includes('ward')}
              disabled={!on.includes('ward') || (onlyOne && on.includes('ward'))}
              onChange={(v) => toggle('ward', v)}
            />
          ) : entitlements.planPending ? null : entitlements.can('inpatient') || on.includes('ward') ? (
            <>
              <SwitchRow
                label={CARE_LOCATION_LABELS.ward}
                hint="Admit patients, ward rounds, discharge bill."
                checked={on.includes('ward')}
                // A clinic that is on a plan without it keeps what it has but can only turn it off.
                disabled={(onlyOne && on.includes('ward')) || (!entitlements.can('inpatient') && !on.includes('ward'))}
                onChange={(v) => toggle('ward', v)}
              />
              {on.includes('ward') && (
                <div className="ml-2 mt-2 space-y-4 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-4 text-sm">
                  <div>
                    <p className="font-semibold text-[var(--ink)]">Who bills inpatients?</p>
                    <p className="mb-2 text-xs text-[var(--muted)]">
                      Choose whether your clinic collects inpatient stay charges or the hospital handles billing.
                    </p>
                    <div className="space-y-2">
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="radio"
                          name="ipBillingParty"
                          checked={!form.ipBilledByPartner}
                          onChange={() => set({ ipBilledByPartner: false })}
                          className="mt-0.5 text-[var(--teal)] focus:ring-[var(--teal)]"
                        />
                        <div>
                          <p className="font-medium text-[var(--ink)]">We bill inpatients (stay / discharge bill)</p>
                          <p className="text-xs text-[var(--muted)]">
                            Sessions accumulate as running charges and are billed together at discharge or interim.
                          </p>
                        </div>
                      </label>
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="radio"
                          name="ipBillingParty"
                          checked={Boolean(form.ipBilledByPartner)}
                          onChange={() => set({ ipBilledByPartner: true })}
                          className="mt-0.5 text-[var(--teal)] focus:ring-[var(--teal)]"
                        />
                        <div>
                          <p className="font-medium text-[var(--ink)]">Hospital / partner bills inpatients</p>
                          <p className="text-xs text-[var(--muted)]">
                            Therapists only log sessions and rates; invoice and per-session collection options are hidden in IP.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div className="border-t border-[var(--border)] pt-3">
                    <p className="font-semibold text-[var(--ink)]">Preset wards & units</p>
                    <p className="mb-2 text-xs text-[var(--muted)]">
                      Wards and units staff can pick from when admitting an inpatient.
                    </p>
                    <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                      {activeWards.map((w) => (
                        <span
                          key={w}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
                        >
                          {w}
                          <button
                            type="button"
                            onClick={() => removeWard(w)}
                            aria-label={`Remove ward ${w}`}
                            className="hover:text-[var(--rust)]"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newWard}
                        onChange={(e) => setNewWard(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addWard(newWard);
                          }
                        }}
                        placeholder="Add ward or unit (e.g. ICU, Rehab Wing)…"
                        className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                      />
                      <button
                        type="button"
                        onClick={() => addWard(newWard)}
                        className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--paper)]"
                      >
                        Add
                      </button>
                    </div>

                    {missingPresets.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                        <span>Quick add:</span>
                        {missingPresets.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => addWard(preset)}
                            className="rounded border border-dashed border-[var(--border)] px-1.5 py-0.5 hover:border-[var(--teal)] hover:text-[var(--teal)]"
                          >
                            + {preset}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center justify-between gap-3 py-1 text-sm">
              <div>
                <p className="font-medium text-[var(--muted)]">{CARE_LOCATION_LABELS.ward}</p>
                <p className="text-xs text-[var(--muted)]">Admit patients, ward rounds, discharge bill.</p>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-xs text-[var(--muted)]">
                {PLAN_TIER_LABELS[minimumTierFor('inpatient')]} plan and above
              </span>
            </div>
          )}
        </div>
      </fieldset>
      {showSaveBar && (
        <SectionSaveBar dirty={dirty} saved={saved} busy={busy} onSave={() => void save()} onCancel={cancel} error={error} />
      )}
    </SectionCard>
  );
}

type PaymentsFields = Pick<Clinic, 'upiVpa' | 'upiPayeeName' | 'upiQrPath' | 'upiQrEnabled'>;

/**
 * How the clinic collects by UPI: show-QR switch, UPI ID, payee name, QR image. Log visit and Take payment show a Scan to
 * pay sheet from it, and Lite can collect by UPI, so it is on every plan. (There is no default payment method setting:
 * payment screens start from "Collected by {partner}" when the partner collects, else the method this device used last,
 * else UPI. Who collects is set in Payments & billing → Partner revenue share.)
 */
export function PaymentsSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { clinic, form, set, save, cancel, saveFieldNow, dirty, saved, busy, error, setError, showSaveBar } = useClinicSectionForm<PaymentsFields>(
    (c) => ({
      upiVpa: c.upiVpa ?? '',
      upiPayeeName: c.upiPayeeName ?? '',
      upiQrPath: c.upiQrPath ?? null,
      upiQrEnabled: c.upiQrEnabled ?? false,
    }),
    onDirtyChange
  );
  const qrPreviewUrl = publicLogoUrl(form.upiQrPath);

  async function uploadUpiQr(file: File) {
    setError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setError('QR upload needs a connection.');
      return;
    }
    const path = `${clinic.id}/upi-qr-${Date.now()}.${file.name.split('.').pop()}`;
    const { error: uploadError } = await supabase.storage.from('clinic-assets').upload(path, file);
    if (uploadError) {
      setError(`Upload failed: ${toFriendlyMessage(uploadError)}`);
      return;
    }
    await saveFieldNow({ upiQrPath: path } as Partial<PaymentsFields>);
  }

  async function savePayments() {
    const vpa = (form.upiVpa ?? '').trim();
    if (form.upiQrEnabled && vpa && !isValidUpiVpa(vpa)) {
      setError('Enter a valid UPI ID (e.g. clinic@okaxis) or turn UPI QR off.');
      return;
    }
    if (form.upiQrEnabled && !vpa && !form.upiQrPath) {
      setError('Add a UPI ID or upload a QR image before turning UPI QR on.');
      return;
    }
    await save();
  }

  return (
    <div>
      <SectionCard
        id="settings-card-payments"
        title="Payments"
      >
        <fieldset disabled={busy} className="contents">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SwitchRow
                label="Show UPI QR at collection"
                hint="When the method is UPI, staff can show a Scan to pay sheet. A UPI ID builds the QR with the visit amount; an uploaded image is the fallback."
                checked={form.upiQrEnabled ?? false}
                onChange={(v) => set({ upiQrEnabled: v })}
              />
            </div>
            {form.upiQrEnabled && (
              <>
                <Field label="UPI ID">
                  <input
                    className={inputCls}
                    placeholder="clinic@okaxis"
                    value={form.upiVpa ?? ''}
                    onChange={(e) => set({ upiVpa: e.target.value })}
                    autoComplete="off"
                  />
                </Field>
                <Field
                  label={
                    <>
                      Payee name
                      <InfoTip text="Shown in the patient's UPI app. Leave blank to use the clinic name." />
                    </>
                  }
                >
                  <input
                    className={inputCls}
                    placeholder={clinic.name}
                    value={form.upiPayeeName ?? ''}
                    onChange={(e) => set({ upiPayeeName: e.target.value })}
                  />
                </Field>
                <Field label="QR image (optional)">
                  <input
                    type="file"
                    accept="image/*"
                    className="block w-full text-sm text-[var(--muted)] file:mr-3 file:min-h-10 file:rounded-lg file:border file:border-[var(--border)] file:bg-[var(--paper)] file:px-3 file:text-sm file:font-semibold file:text-[var(--teal)]"
                    onChange={(e) => e.target.files?.[0] && void uploadUpiQr(e.target.files[0])}
                  />
                  {qrPreviewUrl && <img src={qrPreviewUrl} alt="Uploaded clinic UPI QR" className="mt-2 h-24 w-24 object-contain" />}
                </Field>
              </>
            )}
          </div>
        </fieldset>
        {showSaveBar && (
          <SectionSaveBar
            dirty={dirty}
            saved={saved}
            busy={busy}
            onSave={() => void savePayments()}
            onCancel={() => {
              cancel();
            }}
            error={error}
          />
        )}
      </SectionCard>
    </div>
  );
}
