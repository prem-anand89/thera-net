import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { type Clinic, type UUID } from '@/domain/types';
import { ConfirmDialog, Field, inputCls, SectionCard, InfoTip, pillSmAccent } from '@/components/ui';
import { getSupabase } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { LockedCard, useClinicSectionForm, SectionSaveBar, SwitchRow } from './settingsShared';

type PatientCommsFields = Pick<Clinic, 'bookingSlug' | 'onlineBookingEnabled'>;

// Lowercase alphanumeric + hyphens, no leading/trailing/doubled hyphen —
// the DB only enforces uniqueness, so this is the one place the "clean
// URL segment" shape is actually checked.
const BOOKING_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function suggestBookingSlug(name: string): string | null {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || null;
}

/**
 * The public booking page: its own on/off switch and the booking link (slug) patients use to request an appointment,
 * plus the optional WhatsApp Business sub-block. Switching off keeps the link, so switching back on restores it. The feedback switch and Google review link now live in General → After a visit.
 */
export function PatientCommsSection({
  onDirtyChange: _onDirtyChange,
  clinicName,
  allowed = true,
}: {
  onDirtyChange: (dirty: boolean) => void;
  /** The plan includes online booking. Without it the card says which plan has it; the server refuses the page too. */
  allowed?: boolean;
  /** Optional live clinic name when edited alongside this section; defaults to the saved clinic name. */
  clinicName?: string;
}) {
  const clinic = useClinic();
  const { form, set, save, cancel, dirty, saved, busy, error, showSaveBar } =
    useClinicSectionForm<PatientCommsFields>(
      (c) => ({
        bookingSlug: c.bookingSlug ?? null,
        onlineBookingEnabled: c.onlineBookingEnabled ?? false,
      }),
      _onDirtyChange
    );
  const [slugCopied, setSlugCopied] = useState(false);
  // Changing or clearing a link that already exists breaks the old one for anyone who has it, so it asks first.
  // Setting a link for the first time just saves.
  const [confirmingLink, setConfirmingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const bookingOn = form.onlineBookingEnabled ?? false;
  const turningOff = Boolean(clinic.onlineBookingEnabled) && !bookingOn;
  const linkChanges = bookingOn && Boolean(clinic.bookingSlug) && (form.bookingSlug ?? null) !== clinic.bookingSlug;
  const bookingUrl = form.bookingSlug ? `${window.location.origin}/book/${form.bookingSlug}` : '';
  const slugInvalid = bookingOn && !!form.bookingSlug && !BOOKING_SLUG_PATTERN.test(form.bookingSlug as string);
  const slugMissing = bookingOn && !form.bookingSlug;

  /**
   * A new link goes to the server first, because only the server knows whether another clinic has it. "Saved" never
   * shows for a link that was refused, so nobody shares a page that opens someone else's clinic.
   */
  async function saveLink() {
    setLinkError(null);
    const link = form.bookingSlug ?? null;
    if (link && link !== clinic.bookingSlug) {
      if (!navigator.onLine) {
        setLinkError('Saving a new booking link needs a connection.');
        return;
      }
      setChecking(true);
      try {
        const supabase = getSupabase();
        if (!supabase) throw new Error('No Supabase connection');
        const { error: refused } = await supabase.from('clinics').update({ booking_slug: link }).eq('id', clinic.id);
        if (refused) {
          setLinkError(
            refused.code === '23505'
              ? `That booking link is already taken by another clinic. Try another link (for example, ${link}-2).`
              : toFriendlyMessage(refused)
          );
          return;
        }
      } catch (e) {
        setLinkError(toFriendlyMessage(e));
        return;
      } finally {
        setChecking(false);
      }
    }
    await save();
  }

  async function copyBookingUrl() {
    if (!bookingUrl) return;
    try {
      await navigator.clipboard.writeText(bookingUrl);
      setSlugCopied(true);
      setTimeout(() => setSlugCopied(false), 1500);
    } catch {
      setSlugCopied(false);
    }
  }

  if (!allowed) {
    return (
      <>
        <LockedCard id="settings-card-booking-online" title="Online booking page" feature="booking" />
        <WhatsAppBusinessSubsection clinicId={clinic.id} />
      </>
    );
  }

  return (
    <>
      <SectionCard
        id="settings-card-booking-online"
        title="Online booking page"
      >
        <fieldset disabled={busy || checking} className="contents">
          <SwitchRow
            label="Let patients book online"
            hint="Patients can request an appointment from your booking link. You confirm each request."
            checked={bookingOn}
            onChange={(v) =>
              set({
                onlineBookingEnabled: v,
                ...(v && !form.bookingSlug ? { bookingSlug: suggestBookingSlug(clinicName ?? clinic.name) } : {}),
              })
            }
          />
          {bookingOn && (
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label={
                <>
                  Booking link
                  <InfoTip text="A short web address patients use to request an appointment — safe to put on Google, your website, or social media. Front desk confirms each request into a scheduled appointment; there's no live slot picker yet." />
                </>
              }
            >
              <input
                type="text"
                className={inputCls}
                placeholder="my-clinic-name"
                value={form.bookingSlug ?? ''}
                onChange={(e) => {
                  setLinkError(null);
                  set({ bookingSlug: e.target.value.toLowerCase().trim() || null });
                }}
              />
              {slugInvalid && (
                <p className="mt-1 text-xs text-[var(--rust)]">
                  Lowercase letters, numbers, and hyphens only — no spaces.
                </p>
              )}
            </Field>
            {bookingUrl && !slugInvalid && (
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-[var(--muted)]">
                  Your booking link
                </span>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--paper)] px-3 py-2.5">
                  <span className="min-w-0 break-all font-mono text-xs text-[var(--ink)]">{bookingUrl}</span>
                  <button
                    type="button"
                    className={pillSmAccent}
                    onClick={() => void copyBookingUrl()}
                  >
                    {slugCopied ? 'Copied!' : 'Copy link'}
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
        </fieldset>
        {showSaveBar && (
          <SectionSaveBar
            dirty={dirty}
            saved={saved}
            busy={busy || checking}
            onSave={() => (linkChanges || turningOff ? setConfirmingLink(true) : void saveLink())}
            onCancel={() => {
              setLinkError(null);
              cancel();
            }}
            error={
              slugInvalid
                ? 'Fix the booking link before saving.'
                : slugMissing
                  ? 'Add a booking link, or turn online booking off.'
                  : (linkError ?? error)
            }
            saveDisabled={slugInvalid || slugMissing}
          />
        )}
        <ConfirmDialog
          open={confirmingLink}
          title={turningOff ? 'Turn off online booking?' : 'Change the booking link?'}
          message={
            turningOff
              ? 'Anyone using your link will see that the page is not available. Requests you already have stay on Workspace.'
              : 'Anyone using the old link will no longer reach your booking page.'
          }
          confirmLabel={turningOff ? 'Turn off' : 'Change link'}
          onCancel={() => setConfirmingLink(false)}
          onConfirm={() => {
            setConfirmingLink(false);
            void saveLink();
          }}
        />
      </SectionCard>
      <WhatsAppBusinessSubsection clinicId={clinic.id} />
    </>
  );
}

/**
 * Patient Communications, Phase 9 — Meta credentials for automated sends.
 * Patient-facing sends (feedback, booking, reminders) always use wa.me
 * today. Credentials are stored here for a future automated Business API
 * path and are not called from feedback or booking actions.
 *
 * A standalone mini-form, not part of `PatientCommsFields`/
 * `useClinicSectionForm` — `clinic_whatsapp_config` is a separate table
 * with write-only semantics (the access token never round-trips back to
 * the client), so it doesn't fit the "read the clinic row, diff, save"
 * shape that hook is built for.
 */
function WhatsAppBusinessSubsection({ clinicId: _clinicId }: { clinicId: UUID }) {
  // HIDDEN: The Meta API integration is currently too complex for average users to setup (requires Meta Business Verification). 
  // We are hiding this UI to prevent confusion and sticking to wa.me deep links.
  return null;
}
