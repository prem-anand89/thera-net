import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { setActiveClinic } from '@/app/useActiveClinic';
import { requestChosenPlan } from '@/features/auth/chosenPlan';
import { planPaymentService } from '@/services/planPaymentService';
import { signOutSafely } from '@/app/signOut';
import { catalogService, repos } from '@/services';
import { Field, inputCls, btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { nextUnusedColor } from '@/components/schedule/scheduleColors';
import { ServiceCatalogTemplateEditor } from '@/features/onboarding/ServiceCatalogTemplateEditor';
import { formatClinicAddress, type StructuredClinicAddress } from '@/domain/clinicAddress';
import { cleanClinicCode, clinicCode, isValidClinicCode } from '@/domain/clinicCode';
import { browserTimezone, countryCodeForTimezone } from '@/domain/clinicRegion';
import { firstDuplicateName } from '@/domain/nameCheck';
import {
  type CatalogTemplateDraft,
  catalogItemsFromDrafts,
  createDefaultStarterCatalogDrafts,
  restoreStarterDefaultPrices,
  servicesReadyToStart,
} from '@/domain/onboardingCatalogTemplates';
import type { CareLocation, Clinic } from '@/domain/types';
import { homeCareAvailableForClinic } from '@/domain/careLocations';
import { rowToDomain } from '@/repositories/rowMapping';
import { syncEngine } from '@/sync/engine';
import { getSupabase } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { notify } from '@/lib/notify';

interface CreateClinicFormProps {
  onSuccess: () => void;
  /** `'page'` (default) is the zero-clinic-account screen: heading and a Sign out fallback, since there is nowhere
   *  else to go yet. `'dialog'` is the same two screens, bare, to slot inside a modal shell (`AddClinicDialog`)
   *  that supplies its own heading and a Cancel affordance. */
  variant?: 'page' | 'dialog';
}

/**
 * Clinic setup in two short screens on one page: Your practice, then Your services. Both screens are client state
 * only; nothing is created until the final Start tap, so there is never a clinic without services.
 *
 * Creation is a one-time, online-only operation, so it goes through the create_clinic_with_admin() RPC (one
 * synchronous, authoritative round trip; its AFTER INSERT trigger adds the creator as admin in the same transaction)
 * rather than the local-first outbox. The RPC also marks onboarding complete. The owner's therapist row and the
 * priced services are then written through the normal local-first repos, so they are on this device at once.
 */
/**
 * The clinic an earlier try made without its answer arriving (a dropped connection): this person's own, with that name,
 * and not one they already had. Looking it up is what keeps "Start" pressed twice from making two clinics.
 */
async function findCreated(supabase: NonNullable<ReturnType<typeof getSupabase>>, userId: string, asked: { name: string; known: string[] }) {
  const { data, error } = await supabase.from('clinics').select('*').eq('created_by', userId).eq('name', asked.name).order('updated_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).find((r) => !asked.known.includes(String(r.id))) ?? null;
}

export function CreateClinicForm({ onSuccess, variant = 'page' }: CreateClinicFormProps) {
  const navigate = useNavigate();
  const [step, setStep] = useState<'practice' | 'services' | 'address'>('practice');
  const [name, setName] = useState('');
  const [yourName, setYourName] = useState('');
  const [iTreat, setITreat] = useState(true);
  const [atClinic, setAtClinic] = useState(true);
  const [atHome, setAtHome] = useState(false);
  /** null = use the code made from the name; a string = the user edited it. */
  const [codeEdit, setCodeEdit] = useState<string | null>(null);
  const [chargesPatients, setChargesPatients] = useState(true);
  const detectedCountryCode = useMemo(() => countryCodeForTimezone(browserTimezone()), []);
  const hasSuggestedDefaults = detectedCountryCode === '+91';
  const [drafts, setDrafts] = useState<CatalogTemplateDraft[]>(() => createDefaultStarterCatalogDrafts(detectedCountryCode));
  /** What was asked for on a try that may have got no answer (see `findCreated`). */
  const askedFor = useRef<{ name: string; known: string[] } | null>(null);
  const [otherClinics, setOtherClinics] = useState<{ id: string; name: string; invoicePrefix?: string | null; walkInMrnoPrefix?: string | null }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set once the clinic exists on the server but a later local write failed: Start becomes Continue. */
  const [created, setCreated] = useState(false);
  /** Clinic created on screen 2, held until screen 3 finishes or skips so Shell does not unmount us early. */
  const [pendingClinic, setPendingClinic] = useState<Clinic | null>(null);
  const [addrDraft, setAddrDraft] = useState<StructuredClinicAddress>({
    street: '',
    city: '',
    state: '',
    postalCode: '',
  });
  const [clinicPhone, setClinicPhone] = useState('');

  // Pre-fill "Your name" from the account, never over something already typed.
  useEffect(() => {
    let live = true;
    void getSupabase()
      ?.auth.getUser()
      .then(({ data }) => {
        const meta = data.user?.user_metadata as { full_name?: string; name?: string } | undefined;
        const known = (meta?.full_name || meta?.name || '').trim();
        if (live && known) setYourName((cur) => cur || known);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void repos.clinics
      .list()
      .then((rows) => {
        if (live) setOtherClinics(rows as typeof otherClinics);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const derivedCode = clinicCode(name);
  const code = codeEdit ?? derivedCode;
  const codeOk = codeEdit === null || isValidClinicCode(codeEdit);
  const homeOk = homeCareAvailableForClinic({ name });
  const locations: CareLocation[] = [...(atClinic ? (['clinic'] as const) : []), ...(atHome && homeOk ? (['home'] as const) : [])];
  const practiceOk = name.trim() !== '' && yourName.trim() !== '' && codeOk && locations.length > 0;
  const sameCodeClinic = code ? otherClinics.find((c) => [c.invoicePrefix, c.walkInMrnoPrefix].some((p) => p?.toUpperCase() === code)) : undefined;

  const savedNames = useMemo(() => catalogItemsFromDrafts('', drafts, '', chargesPatients).map((i) => i.name), [drafts, chargesPatients]);
  const twice = firstDuplicateName(savedNames);
  const canStart = servicesReadyToStart(drafts, chargesPatients) && !twice;

  function chooseCharges(next: boolean) {
    setChargesPatients(next);
    // Switching back to Yes restores the +91 suggested defaults (or blanks outside +91) while keeping edited names.
    if (next !== chargesPatients) {
      setDrafts((d) => (next ? restoreStarterDefaultPrices(d, detectedCountryCode) : d.map((r) => ({ ...r, basePricePaise: null, suggestedPrice: false }))));
    }
  }

  /** The plan picked on the website, once it is asked for and its price is certain. */
  const planToPay = useRef<Promise<string | null>>(Promise.resolve(null));
  /** Asked before the clinic is opened, because opening it takes this form away. Not worth more than a short wait. */
  const paymentFirst = () => Promise.race([planToPay.current, new Promise<null>((done) => setTimeout(() => done(null), 4_000))]);

  function finish(requestId: string | null = null) {
    onSuccess();
    if (variant !== 'page') return;
    if (requestId) void navigate({ to: '/pay/$requestId', params: { requestId } });
    else void navigate({ to: '/workspace' });
  }

  async function openPendingClinic(skipSave: boolean) {
    if (!pendingClinic) {
      finish();
      return;
    }
    setBusy(true);
    const formattedAddress = skipSave ? null : formatClinicAddress(addrDraft);
    const cleanedPhone = skipSave ? null : clinicPhone.trim() || null;
    const hasDetails = Boolean(formattedAddress || cleanedPhone);
    const payFirst = await paymentFirst();
    try {
      if (hasDetails) {
        const updated: Clinic = {
          ...pendingClinic,
          ...(formattedAddress ? { address: formattedAddress } : {}),
          ...(cleanedPhone ? { phone: cleanedPhone } : {}),
          updatedAt: new Date().toISOString(),
        };
        await repos.clinics.put(updated);
      } else {
        await repos.clinics.putLocal(pendingClinic);
      }
      await setActiveClinic(pendingClinic.id);
      void syncEngine.schedule(0);
    } catch (err) {
      console.error('Could not save clinic address during onboarding:', err);
      notify.info("Couldn't save the address. You can add it in Settings → General.");
      try {
        await repos.clinics.putLocal(pendingClinic);
        await setActiveClinic(pendingClinic.id);
        void syncEngine.schedule(0);
      } catch (openErr) {
        console.error('Could not open the new clinic:', openErr);
      }
    } finally {
      setBusy(false);
    }
    finish(payFirst);
  }

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    if (step === 'practice') {
      // Enter in a field on screen 1 does what the Next button does.
      if (practiceOk) setStep('services');
      return;
    }
    if (step === 'address') {
      await openPendingClinic(false);
      return;
    }
    if (created) {
      finish();
      return;
    }
    if (!practiceOk || !canStart) return;

    setBusy(true);
    setError(null);

    let clinic: Clinic | null = null;
    try {
      const supabase = getSupabase();
      if (!supabase) {
        setError('Supabase not configured');
        setBusy(false);
        return;
      }

      // create_clinic_with_admin raises 'not signed in' server-side when auth.uid() is null, which happens when the
      // session never got picked up (confirming a signup's email in a different browser or tab). Checking with a
      // round trip first gives a specific, actionable message instead of the RPC's generic failure.
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setError(
          "You're not signed in — this can happen right after confirming your email in a different browser or tab. Sign out and sign back in, then try again."
        );
        setBusy(false);
        return;
      }
      const userId = userData.user.id;
      const account = userData.user.user_metadata;
      const ownerName = yourName.trim();
      // The account's own name: the emails to TheraNet's support inbox say who is writing from it. A clinic added later
      // does not rename an account that has one. Never holds up the clinic.
      const nameSaved =
        variant === 'page' || !account?.display_name
          ? Promise.race([
              supabase.auth.updateUser({ data: { display_name: ownerName } }).catch(() => undefined),
              new Promise((done) => setTimeout(done, 5_000)),
            ])
          : Promise.resolve();

      const zone = browserTimezone();
      // The last try got no answer: the clinic may exist already. Use it instead of making a second one.
      const already = askedFor.current ? await findCreated(supabase, userId, askedFor.current) : null;
      askedFor.current = { name: name.trim(), known: otherClinics.map((c) => c.id) };
      const { data, error: rpcError } = already ? { data: already, error: null } : await supabase.rpc('create_clinic_with_admin', {
        p_name: name.trim(),
        p_invoice_prefix: code || 'INV',
        p_walk_in_mrno_prefix: code || null,
        p_timezone: zone,
        p_default_country_code: countryCodeForTimezone(zone),
        p_care_locations: locations,
        p_complete_onboarding: true,
        p_charges_patients: chargesPatients,
      });
      if (rpcError) {
        // A refusal from the server made nothing. Without an answer there is no code, so the next try looks first.
        if (rpcError.code) askedFor.current = null;
        setError(toFriendlyMessage(rpcError));
        setBusy(false);
        return;
      }

      const mapped = rowToDomain<Clinic>(data as Record<string, unknown>);
      clinic = { ...mapped, starterCurator: mapped.starterCurator === true };
      // The plan picked on the website belongs to the first clinic only, not to one added later.
      // After the name, because the request's email goes out within seconds.
      const newClinic = clinic;
      if (variant === 'page') planToPay.current = nameSaved.then(() => requestChosenPlan(newClinic, account)).then((id) => planPaymentService.payable(id));
      const now = new Date().toISOString();
      if (iTreat) {
        await repos.therapists.put({
          id: crypto.randomUUID(),
          clinicId: clinic.id,
          name: ownerName,
          userId,
          active: true,
          registrationNo: null,
          phone: null,
          // Confirmed here, so the first visit to Workspace is not intercepted by the "How you appear on bills" page.
          profileConfirmedAt: now,
          color: nextUnusedColor([]),
          updatedAt: now,
        });
      } else {
        // No therapist entry to carry it, so the name goes on their login in this clinic.
        void supabase
          .from('clinic_members')
          .update({ display_name: ownerName })
          .eq('clinic_id', clinic.id)
          .eq('user_id', userId)
          .then(({ error: nameError }) => {
            if (nameError) console.error('Could not save the owner name:', nameError);
          });
      }
      await catalogService.addServices(catalogItemsFromDrafts(clinic.id, drafts, now, chargesPatients));
      if (chargesPatients) {
        // Hold putLocal + setActiveClinic until screen 3 finishes/skips so Shell does not unmount this form early.
        setPendingClinic(clinic);
        setBusy(false);
        setStep('address');
        return;
      }
      const payFirst = await paymentFirst();
      // The server already confirmed this row (and added us as admin): cache it without queuing a push of our own.
      await repos.clinics.putLocal(clinic);
      await setActiveClinic(clinic.id);
      void syncEngine.schedule(0);
      setBusy(false);
      finish(payFirst);
    } catch (err) {
      console.error('Clinic creation error:', err);
      setError(err instanceof Error ? toFriendlyMessage(err) : 'Failed to create clinic');
      setBusy(false);
      if (clinic) {
        // The clinic exists: use it. The setup guide shows whatever is missing (therapist, prices).
        setCreated(true);
        try {
          await repos.clinics.putLocal(clinic);
          await setActiveClinic(clinic.id);
          void syncEngine.schedule(0);
        } catch (activateErr) {
          console.error('Could not open the new clinic:', activateErr);
        }
      }
    }
  }

  const practiceScreen = (
    <div className="space-y-4">
      <Field label="Practice or clinic name">
        <input
          type="text"
          className={inputCls}
          placeholder="e.g. Apex Physio"
          autoComplete="organization"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {codeEdit === null ? (
        derivedCode ? (
          <p className="-mt-2 text-xs text-[var(--muted)]">
            Bills and patient IDs start with {derivedCode} ·{' '}
            <button type="button" className="font-semibold text-[var(--teal)] hover:underline" onClick={() => setCodeEdit(derivedCode)}>
              Edit
            </button>
          </p>
        ) : null
      ) : (
        <Field label="Clinic code" hint={codeOk ? 'Bills and patient IDs start with this.' : '2 to 6 letters or numbers'}>
          <input
            type="text"
            aria-label="Clinic code"
            className={`${inputCls} font-mono uppercase`}
            value={codeEdit}
            maxLength={6}
            autoCapitalize="characters"
            onChange={(e) => setCodeEdit(cleanClinicCode(e.target.value))}
          />
        </Field>
      )}
      {sameCodeClinic ? (
        <p className="-mt-2 text-xs text-[var(--amber-strong)]">
          Your other clinic {sameCodeClinic.name} also uses {code}.
        </p>
      ) : null}
      <Field label="Your name">
        <input
          type="text"
          className={inputCls}
          autoComplete="name"
          value={yourName}
          onChange={(e) => setYourName(e.target.value)}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-[var(--ink)]">
        <input type="checkbox" className="h-5 w-5 accent-[var(--teal)]" checked={iTreat} onChange={(e) => setITreat(e.target.checked)} />
        I treat patients myself
      </label>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-label font-medium text-[var(--muted)]">Where do you see patients?</legend>
        <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
          <input type="checkbox" className="h-5 w-5 accent-[var(--teal)]" checked={atClinic} onChange={(e) => setAtClinic(e.target.checked)} />
          At a clinic or hospital
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
          <input type="checkbox" className="h-5 w-5 accent-[var(--teal)]" checked={atHome && homeOk} disabled={!homeOk} onChange={(e) => setAtHome(e.target.checked)} />
          Home visits{homeOk ? '' : ' (coming soon)'}
        </label>
        {locations.length === 0 ? <p className="text-xs text-[var(--rust)]">Choose at least one place</p> : null}
      </fieldset>
      <button type="button" disabled={!practiceOk} className={`${btnPrimary} w-full`} onClick={() => setStep('services')}>
        Next: your services
      </button>
      {variant === 'page' && (
        <button type="button" className={`${btnSecondary} w-full`} onClick={() => void signOutSafely()}>
          Sign out
        </button>
      )}
    </div>
  );

  const servicesScreen = (
    <div className="space-y-4">
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-semibold text-[var(--ink)]">Do your patients pay you?</legend>
        <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
          <input type="radio" name="charges-patients" className="h-5 w-5 accent-[var(--teal)]" checked={chargesPatients} onChange={() => chooseCharges(true)} />
          Yes, I charge patients
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
          <input type="radio" name="charges-patients" className="h-5 w-5 accent-[var(--teal)]" checked={!chargesPatients} onChange={() => chooseCharges(false)} />
          No: I don't bill, or the hospital bills
        </label>
      </fieldset>
      {chargesPatients && hasSuggestedDefaults && (
        <p className="text-xs text-[var(--muted)]">
          Prices are suggestions. Anything you don&apos;t change is saved as shown. Change them any time in Settings → Services.
        </p>
      )}
      <ServiceCatalogTemplateEditor
        drafts={drafts}
        onChange={setDrafts}
        showPrices={chargesPatients}
        rowNotes={false}
        hint={
          chargesPatients
            ? hasSuggestedDefaults
              ? "Uncheck anything you don't offer, or clear a price to leave it out."
              : "Price at least one service to start logging visits. Unpriced ones aren't added; you can add more in Settings."
            : 'Name the services you give. No prices needed.'
        }
      />
      {twice ? <p role="alert" className="text-sm text-[var(--rust)]">&quot;{twice}&quot; is listed twice. Give each service its own name.</p> : null}
      <ErrorNote message={error} />
      <div className="sticky bottom-0 -mx-1 flex gap-2 bg-[var(--surface)] px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {!created && (
          <button type="button" disabled={busy} className={btnSecondary} onClick={() => setStep('practice')}>
            Back
          </button>
        )}
        <button type="submit" disabled={busy || (!created && !canStart)} className={`${btnPrimary} flex-1`}>
          {busy
            ? 'Setting up your practice…'
            : created || chargesPatients
              ? 'Continue'
              : 'Start using TheraNet'}
        </button>
      </div>
    </div>
  );

  const isIndia = detectedCountryCode === '+91';
  const addressScreen = (
    <div className="space-y-4">
      {variant === 'dialog' && (
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Your clinic&apos;s address</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Printed at the top of your bills and notes. You can change it any time.
          </p>
        </div>
      )}
      <Field label="Street / Building" htmlFor="onboarding-address-street">
        <input
          id="onboarding-address-street"
          type="text"
          className={inputCls}
          autoComplete="street-address"
          placeholder={isIndia ? 'e.g. 12 Gandhi Road, Near Bus Stand' : 'e.g. 12 High Street, Suite 4'}
          value={addrDraft.street}
          onChange={(e) => setAddrDraft((cur) => ({ ...cur, street: e.target.value }))}
          disabled={busy}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="City" htmlFor="onboarding-address-city">
          <input
            id="onboarding-address-city"
            type="text"
            className={inputCls}
            autoComplete="address-level2"
            placeholder={isIndia ? 'e.g. Chennai' : 'City'}
            value={addrDraft.city}
            onChange={(e) => setAddrDraft((cur) => ({ ...cur, city: e.target.value }))}
            disabled={busy}
          />
        </Field>
        <Field label={isIndia ? 'State' : 'State / Region'} htmlFor="onboarding-address-state">
          <input
            id="onboarding-address-state"
            type="text"
            className={inputCls}
            autoComplete="address-level1"
            placeholder={isIndia ? 'e.g. Tamil Nadu' : 'Region'}
            value={addrDraft.state}
            onChange={(e) => setAddrDraft((cur) => ({ ...cur, state: e.target.value }))}
            disabled={busy}
          />
        </Field>
        <Field label={isIndia ? 'PIN' : 'Postal code'} htmlFor="onboarding-address-postal">
          <input
            id="onboarding-address-postal"
            type="text"
            className={inputCls}
            autoComplete="postal-code"
            placeholder={isIndia ? 'e.g. 638001' : 'Postal code'}
            value={addrDraft.postalCode}
            onChange={(e) => setAddrDraft((cur) => ({ ...cur, postalCode: e.target.value }))}
            disabled={busy}
          />
        </Field>
      </div>
      <Field label="Clinic phone" htmlFor="onboarding-clinic-phone">
        <PhoneField
          id="onboarding-clinic-phone"
          value={clinicPhone}
          onChange={setClinicPhone}
          defaultCode={detectedCountryCode ?? undefined}
          disabled={busy}
          placeholder="Optional"
        />
      </Field>
      <div className="sticky bottom-0 -mx-1 flex flex-col gap-2 bg-[var(--surface)] px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
          {busy ? 'Opening your practice…' : 'Start using TheraNet'}
        </button>
        <button
          type="button"
          disabled={busy}
          className={`${btnSecondary} w-full`}
          onClick={() => void openPendingClinic(true)}
        >
          Skip for now
        </button>
      </div>
    </div>
  );

  const formEl = (
    <form onSubmit={handleStart} className="space-y-4">
      {step === 'practice' ? practiceScreen : step === 'services' ? servicesScreen : addressScreen}
    </form>
  );

  if (variant === 'dialog') return formEl;

  return (
    <div className="mx-auto max-w-md px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-10">
      <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <h1 className="font-display text-2xl font-semibold leading-tight text-[var(--ink)]">
          {step === 'practice'
            ? 'Your practice'
            : step === 'services'
              ? 'Your services'
              : "Your clinic's address"}
        </h1>
        <p className="mb-6 mt-2 text-sm text-[var(--muted)]">
          {step === 'practice'
            ? 'A few short steps and you can log your first visit.'
            : step === 'services'
              ? 'These appear when you log a visit.'
              : 'Printed at the top of your bills and notes. You can change it any time.'}
        </p>
        {formEl}
      </div>
    </div>
  );
}
