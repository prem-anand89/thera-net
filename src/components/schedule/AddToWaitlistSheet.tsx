import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, filterChip, inputCls, segOption, segTrack } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { toFriendlyMessage } from '@/lib/errors';
import { bookingService } from '@/services';
import type { Appointment, AppointmentRequest, EnquiryKind, EnquiryTopic, ReferringSourceItem, UUID } from '@/domain/types';
import { KIND_LABEL, TOPICS } from '@/domain/enquiry';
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

/**
 * "New enquiry": someone who called in or walked in. Either an appointment request (wants a slot and there is none yet)
 * or a general enquiry (a question: no day, time or therapist). A staff entry in the same `appointment_requests` table
 * as the public page's, so it shows in the same Enquiries list and an appointment request is matched the same way when
 * a time opens. The name box doubles as a patient search: choosing an existing patient fills in their phone.
 * "Source" is the clinic's Referral source (not the online/staff origin). Online only (written by a server call).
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
}) {
  const { patients } = usePatientDirectory(clinicId);
  // A second tap before the first save returns must not add a second enquiry.
  const saving = useRef(false);
  const [kind, setKind] = useState<EnquiryKind>('appointment');
  const [sourceId, setSourceId] = useState('');
  const [topic, setTopic] = useState<EnquiryTopic | null>(null);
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
    setKind('appointment');
    setSourceId('');
    setTopic(null);
    setName('');
    setPhone('');
    setPicked(false);
    setPreferredTherapistId('');
    setPreferredDate('');
    setPreferredTimeOfDay('any');
    setNotes('');
    setError(null);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on open only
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
    if (!name.trim()) return setError('Enter their name.');
    if (!phone.trim()) return setError('A phone number is needed, so you can reach them. Without one they can’t be added.');
    if (phoneProblem(phone, countryCode) === 'short') return setError('This phone number is too short. Check it with them.');
    if (kind === 'general' && !topic) return setError('Choose what they asked about.');
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    const general = kind === 'general';
    try {
      await bookingService.addEnquiry({
        clinicId,
        kind,
        name: name.trim(),
        phone: phone.trim(),
        email: null,
        preferredTherapistId: general ? null : preferredTherapistId || null,
        notes: notes.trim() || null,
        preferredDate: general ? null : preferredDate || null,
        preferredTimeOfDay: general ? null : preferredTimeOfDay,
        referringSourceId: sourceId || null,
        topic: general ? topic : null,
      });
      onAdded?.();
      onClose();
    } catch (saveError) {
      setError(toFriendlyMessage(saveError));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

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
            {busy ? 'Adding…' : 'Add enquiry'}
          </button>
        </>
      }
    >
      <div className={`${segTrack} mb-3`} role="group" aria-label="Enquiry type">
        {(['appointment', 'general'] as const).map((k) => (
          <button key={k} type="button" className={`${segOption(kind === k)} pointer-coarse:min-h-9`} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="text-sm text-[var(--muted)]">
        {kind === 'general'
          ? 'They asked a question and do not want a time yet. '
          : 'They want an appointment but no time is fixed yet. '}
        They stay on the Enquiries list until you book or close them. Needs a connection.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              autoFocus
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
        <Field label="Phone" htmlFor="waitlist-phone">
          <PhoneField id="waitlist-phone" value={phone} onChange={setPhone} />
        </Field>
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
      {kind === 'appointment' && (
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Preferred day (empty = any day)" htmlFor="awaiting-day">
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
      {kind === 'general' && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-medium text-[var(--ink)]">Topic *</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Topic">
            {TOPICS.map((t) => (
              <button key={t.value} type="button" className={`${filterChip(topic === t.value)} pointer-coarse:min-h-10 pointer-coarse:px-3`} aria-pressed={topic === t.value} onClick={() => setTopic(topic === t.value ? null : t.value)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {kind === 'appointment' && therapists.length > 0 && (
        <div className="mt-3">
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
        </div>
      )}
      {sources.length > 0 && (
        <div className="mt-3">
          <Field label="Source" htmlFor="awaiting-source">
            <select id="awaiting-source" className={inputCls} value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
              <option value="">Not recorded</option>
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <div className="mt-3">
        <Field label="Notes (optional)" htmlFor="awaiting-notes">
          <textarea id="awaiting-notes" rows={2} className={`${inputCls} h-auto py-2`} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}
