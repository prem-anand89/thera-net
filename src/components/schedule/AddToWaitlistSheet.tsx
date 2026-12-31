import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, filterChip, inputCls, linkChip } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { toFriendlyMessage } from '@/lib/errors';
import { bookingService } from '@/services';
import type { Appointment, AppointmentRequest, EnquiryKind, EnquiryMode, EnquiryTopic, ReferringSourceItem, UUID } from '@/domain/types';
import { MODES, shortDay, type EnquiryNextStep } from '@/domain/enquiry';
import { addDays } from '@/domain/schedule';
import { phoneProblem } from '@/domain/countryCodes';
import { phoneKey } from '@/domain/phoneDigits';
import { awaitingDuplicateNotes } from '@/domain/awaiting';
import type { TimeOfDay } from '@/domain/waitlistMatch';

const TIME_OF_DAY_OPTIONS: { value: TimeOfDay | 'any'; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
];

const MAX_SUGGESTIONS = 4;

type Reason = 'appointment' | EnquiryTopic;
const REASONS: { value: Reason; label: string }[] = [
  { value: 'appointment', label: 'Appointment' },
  { value: 'fees', label: 'Fees' },
  { value: 'condition_or_service', label: 'Condition or service' },
  { value: 'availability', label: 'Availability' },
  { value: 'other', label: 'Other' },
];

const STEPS: { value: EnquiryNextStep; label: string; hint: string; save: string }[] = [
  { value: 'book', label: 'Book appointment', hint: 'Opens the calendar', save: 'Save and book' },
  { value: 'check_in', label: 'Check in', hint: 'Patient is at the clinic', save: 'Save and check in' },
  { value: 'follow_up', label: 'Schedule follow-up', hint: 'Set a date to call', save: 'Save follow-up' },
  { value: 'close', label: 'Close enquiry', hint: 'Information provided', save: 'Save and close' },
];

/**
 * "New enquiry": someone who called, wrote or walked in. Phone and name, why they asked, how they got in touch and
 * where they heard of the clinic, and always a next step: book, check in, a follow-up date, or closed. Preferences and
 * notes stay folded. A staff entry in the same `appointment_requests` table as the public page's. The name box doubles
 * as a patient search. "Referral source" is the clinic's own list (not the online/staff origin). Online only.
 */
export function AddToWaitlistSheet({
  open,
  clinicId,
  today,
  zone,
  countryCode,
  therapists,
  pending = [],
  appointments = [],
  sources = [],
  onClose,
  onAdded,
  onNext,
}: {
  open: boolean;
  clinicId: UUID;
  /** Today in the clinic's zone: the earliest day that can be picked. */
  today: string;
  /** The clinic's time zone, for the dates in the duplicate notes. */
  zone?: string;
  /** The clinic's phone country code, to match this number against open enquiries and appointments. */
  countryCode?: string;
  therapists: { id: UUID; name: string }[];
  /** Who is already awaiting and who is booked: a quiet note if this number is among them. It never blocks. */
  pending?: AppointmentRequest[];
  appointments?: Appointment[];
  /** The clinic's active Referral sources (Settings → General), for the Source dropdown. */
  sources?: ReferringSourceItem[];
  onClose: () => void;
  onAdded?: () => void;
  /** Saved, and the next step is the booking screen or Check in, with these details filled in. */
  onNext?: (enquiry: AppointmentRequest, step: 'book' | 'check_in') => void;
}) {
  const { patients } = usePatientDirectory(clinicId);
  // A second tap before the first save returns must not add a second enquiry.
  const saving = useRef(false);
  const [reason, setReason] = useState<Reason>('appointment');
  const [mode, setMode] = useState<EnquiryMode | null>(null);
  const [step, setStep] = useState<EnquiryNextStep>('book');
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const kind: EnquiryKind = reason === 'appointment' ? 'appointment' : 'general';
  const topic: EnquiryTopic | null = reason === 'appointment' ? null : reason;
  const [sourceId, setSourceId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState(false);
  const [preferredTherapistId, setPreferredTherapistId] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTimeOfDay, setPreferredTimeOfDay] = useState<TimeOfDay | 'any'>('any');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('appointment');
    setMode(null);
    setStep('book');
    setFollowUp(null);
    setMore(false);
    setSourceId('');
    setName('');
    setPhone('');
    setPicked(false);
    setPreferredTherapistId('');
    setPreferredDate('');
    setPreferredTimeOfDay('any');
    setNotes('');
    setError(null);
    setBusy(false);
  }, [open]);

  const duplicateNotes = useMemo(() => awaitingDuplicateNotes(phone, pending, appointments, new Date(), zone, countryCode), [phone, pending, appointments, zone, countryCode]);

  // A number that already belongs to a patient: say so, and let staff attach the enquiry to them in one tap.
  const phonePatient = useMemo(() => {
    const key = phoneKey(phone, countryCode);
    if (picked || key.length < 7) return null;
    return patients.find((p) => !p.deletedAt && phoneKey(p.phone, countryCode) === key) ?? null;
  }, [patients, phone, picked, countryCode]);

  const suggestions = useMemo(() => {
    const needle = name.trim().toLowerCase();
    if (picked || needle.length < 2) return [];
    return patients
      .filter((p) => !p.deletedAt)
      .filter((p) => p.name.toLowerCase().includes(needle) || (p.phone ?? '').includes(needle) || p.mrno.toLowerCase().includes(needle))
      .slice(0, MAX_SUGGESTIONS);
  }, [patients, name, picked]);

  async function save() {
    if (!name.trim()) return setError('Enter a name.');
    if (!phone.trim()) return setError('Enter a phone number.');
    if (phoneProblem(phone, countryCode) === 'short') return setError('This phone number is too short. Check it with them.');
    if (step === 'follow_up' && !followUp) return setError('Select a follow-up date.');
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    const general = kind === 'general';
    try {
      const details = {
        clinicId,
        name: name.trim(),
        phone: phone.trim(),
        contactMode: mode,
        notes: notes.trim() || null,
        preferredTherapistId: general ? null : preferredTherapistId || null,
        preferredDate: general ? null : preferredDate || null,
        preferredTimeOfDay: general ? null : preferredTimeOfDay,
        referringSourceId: sourceId || null,
        topic,
      };
      const id = await bookingService.recordEnquiry({ ...details, kind, next: step, followUpOn: followUp });
      onAdded?.();
      onClose();
      if (step === 'book' || step === 'check_in') {
        // Not on this device yet (it comes back with the next sync), so the next screen gets what was typed.
        const at = new Date().toISOString();
        onNext?.({ ...details, id, kind: 'appointment', email: null, preferredTimeText: null, source: 'staff', status: 'pending', appointmentId: null, createdAt: at, updatedAt: at }, step);
      }
    } catch (saveError) {
      setError(toFriendlyMessage(saveError));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const chips = <T extends string>(id: string, label: string, options: { value: T; label: string }[], value: T | null, pick: (v: T) => void) => (
    <div className="mt-4">
      <p id={id} className="mb-1.5 text-xs font-medium text-[var(--muted)]">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o.value} type="button" className={`${filterChip(value === o.value)} pointer-coarse:min-h-9 pointer-coarse:px-3`} aria-pressed={value === o.value} onClick={() => pick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
  const followUps = [
    { value: addDays(today, 1), label: 'Tomorrow' },
    { value: addDays(today, 3), label: `In 3 days, ${shortDay(addDays(today, 3))}` },
    { value: addDays(today, 7), label: `In 1 week, ${shortDay(addDays(today, 7))}` },
  ];
  const chosen = STEPS.find((o) => o.value === step)!;

  return (
    <SheetDialog
      open={open}
      title="New enquiry"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : chosen.save}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Phone" htmlFor="waitlist-phone">
          <PhoneField id="waitlist-phone" value={phone} onChange={setPhone} autoFocus />
        </Field>
        <div>
          <Field label="Name" htmlFor="awaiting-name">
            <input
              id="awaiting-name"
              className={inputCls}
              value={name}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                // Editing a chosen patient's name means someone else: don't keep their number.
                if (picked) setPhone('');
                setPicked(false);
              }}
            />
          </Field>
          {suggestions.length > 0 && (
            <ul aria-label="Matching patients" className="mt-1 overflow-clip rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              {suggestions.map((p) => (
                <li key={p.id} className="border-t border-[var(--border)] first:border-t-0">
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-[var(--paper)]"
                    onClick={() => {
                      setName(p.name);
                      setPhone(p.phone ?? '');
                      setPicked(true);
                    }}
                  >
                    <span className="truncate font-medium text-[var(--ink)]">{p.name}</span>
                    <span className="shrink-0 text-xs text-[var(--muted)]">{p.mrno}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {phoneProblem(phone, countryCode) === 'check' && (
        <p role="note" className="mt-2 text-xs text-[var(--amber-strong)]">Indian numbers usually have 10 digits. Check this one.</p>
      )}
      {phonePatient && (
        <div role="note" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--teal-light)] px-3 py-2 text-xs text-[var(--ink)]">
          <span>This number belongs to {phonePatient.name}, an existing patient.</span>
          <button
            type="button"
            className={filterChip(false)}
            onClick={() => {
              setName(phonePatient.name);
              setPicked(true);
            }}
          >
            Use this patient
          </button>
        </div>
      )}
      {duplicateNotes.length > 0 && (
        <div role="note" className="mt-3 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--ink)]">
          {duplicateNotes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          <p className="text-[var(--muted)]">You can still add them.</p>
        </div>
      )}
      {chips('enquiry-reason', 'Reason for enquiry', REASONS, reason, (v) => {
        setReason(v);
        setError(null);
        setStep(v === 'appointment' ? 'book' : 'follow_up');
      })}
      {chips('enquiry-mode', 'Mode of enquiry', MODES, mode, setMode)}
      {sources.length > 0 && chips('enquiry-source', 'Referral source', sources.map((s) => ({ value: s.id, label: s.name })), sourceId || null, (v) => setSourceId(v === sourceId ? '' : v))}

      <div className="mt-4">
        <p id="enquiry-next" className="mb-1.5 text-xs font-medium text-[var(--muted)]">Next step</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="enquiry-next">
          {STEPS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-label={o.label}
              aria-pressed={step === o.value}
              className={`flex min-h-13 flex-col items-start justify-center rounded-lg border px-3 py-1.5 text-left ${
                step === o.value ? 'border-[var(--teal)] bg-[var(--teal-light)] ring-1 ring-[var(--teal)]' : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--paper)]'
              }`}
              onClick={() => {
                setStep(o.value);
                setError(null);
              }}
            >
              <span className={`text-sm font-semibold ${step === o.value ? 'text-[var(--teal-strong)]' : 'text-[var(--ink)]'}`}>{o.label}</span>
              <span className="text-xs text-[var(--muted)]">{o.hint}</span>
            </button>
          ))}
        </div>
      </div>
      {step === 'follow_up' && (
        <>
          {chips('enquiry-follow-up', 'Follow-up date', followUps, followUp, (v) => {
            setFollowUp(v);
            setError(null);
          })}
          <input type="date" aria-label="Other follow-up date" min={today} className={`${inputCls} mt-2 sm:w-48`} value={followUp ?? ''} onChange={(event) => setFollowUp(event.target.value || null)} />
        </>
      )}

      <div className="mt-4">
        <button type="button" className={linkChip} aria-expanded={more} onClick={() => setMore((v) => !v)}>
          {more ? 'Hide preferences and notes' : '+ Preferences and notes'}
        </button>
      </div>
      {more && (
        <div className="mt-3 space-y-3">
          {kind === 'appointment' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Preferred day" htmlFor="awaiting-day">
          <input id="awaiting-day" type="date" min={today} className={inputCls} value={preferredDate} onChange={(event) => setPreferredDate(event.target.value)} />
        </Field>
        <Field label="Time of day" htmlFor="awaiting-time">
          <select id="awaiting-time" className={inputCls} value={preferredTimeOfDay} onChange={(event) => setPreferredTimeOfDay(event.target.value as TimeOfDay | 'any')}>
            {TIME_OF_DAY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
            </div>
          )}
          {kind === 'appointment' && therapists.length > 0 && (
          <Field label="Preferred therapist" htmlFor="awaiting-therapist">
            <select id="awaiting-therapist" className={inputCls} value={preferredTherapistId} onChange={(event) => setPreferredTherapistId(event.target.value)}>
              <option value="">Any</option>
              {therapists.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          )}
        <Field label="Notes (optional)" htmlFor="awaiting-notes">
          <textarea id="awaiting-notes" rows={2} className={`${inputCls} h-auto py-2`} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
        </div>
      )}
    </SheetDialog>
  );
}
