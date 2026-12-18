import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useDeskPresence } from '@/app/DeskPresence';
import { SheetDialog, btnSecondary, pillSmAccent, pillSmNeutral } from '@/components/ui';
import { clinicTimezone } from '@/domain/clinicRegion';
import { departmentHours } from '@/domain/departmentHours';
import { closedForPerson, staffWorkingOn } from '@/domain/leave';
import { shiftTimesToday } from '@/domain/shiftTimes';
import type { StaffShiftSchedule } from '@/domain/clinicStaff';
import { useLeavePeople, type LeavePerson } from '@/features/leave/useLeavePeople';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { DeskError, deskService, type DeskPerson, type DeskShift, type DeskWho } from '@/services/deskService';
import { firstName, formatClinicTime } from './deskTime';

type Step = 'pick' | 'pin' | 'code' | 'newPin' | 'confirmPin';

const PIN_LENGTH = 4;
const CODE_LENGTH = 6;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'] as const;

const whoOf = (p: DeskPerson): DeskWho => (p.kind === 'therapist' ? { therapistId: p.id } : { staffId: p.id });

function Keypad({ length, value, onChange, onComplete, disabled }: { length: number; value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled: boolean }) {
  function press(key: (typeof KEYS)[number]) {
    if (disabled) return;
    if (key === 'back') return onChange(value.slice(0, -1));
    if (key === 'ok') return value.length === length ? onComplete(value) : undefined;
    if (value.length >= length) return;
    const next = value + key;
    onChange(next);
    if (next.length === length) onComplete(next);
  }
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-3" aria-label={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <span key={i} aria-hidden className={`h-3.5 w-3.5 rounded-full border border-[var(--teal)] ${i < value.length ? 'bg-[var(--teal)]' : 'bg-transparent'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            disabled={disabled}
            aria-label={k === 'back' ? 'Delete' : k === 'ok' ? 'Confirm' : k}
            onClick={() => press(k)}
            className="h-[52px] w-[52px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-lg font-semibold text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
          >
            {k === 'back' ? '⌫' : k === 'ok' ? '✓' : k}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The desk's PIN sheet: pick a name, enter the PIN (clocks in or out), or set up a first PIN with the 6-digit code. */
export function PinSheet({ open, frontDeskOnly, onClose }: { open: boolean; frontDeskOnly: boolean; onClose: () => void }) {
  const clinic = useClinic();
  const zone = clinicTimezone(clinic);
  const { openSessions, refresh } = useDeskPresence();
  const therapistPeople = useLeavePeople(clinic, false);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id), [clinic.id]);
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);

  const [people, setPeople] = useState<DeskPerson[] | null>(null);
  const [step, setStep] = useState<Step>('pick');
  const [who, setWho] = useState<DeskPerson | null>(null);
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  function clearSecrets() {
    setDigits('');
    setCode('');
    setNewPin('');
  }

  useEffect(() => {
    if (!open) {
      setDigits('');
      setCode('');
      setNewPin('');
      return;
    }
    setStep('pick');
    setWho(null);
    setDigits('');
    setCode('');
    setNewPin('');
    setError(null);
    let cancelled = false;
    deskService
      .people(clinic.id)
      .then((rows) => {
        if (!cancelled) setPeople(rows);
      })
      .catch((e) => {
        if (!cancelled) {
          setPeople([]);
          setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, clinic.id]);

  const shown = useMemo(
    () => (people ?? []).filter((p) => !frontDeskOnly || p.isFrontDesk).sort((a, b) => Number(b.isFrontDesk) - Number(a.isFrontDesk) || a.name.localeCompare(b.name)),
    [people, frontDeskOnly]
  );

  /** Today's shift for the person, from the same hours the leave screens use (staff shifts, or a therapist's own hours). */
  function shiftFor(p: DeskPerson): DeskShift {
    let lp: LeavePerson | undefined;
    if (p.kind === 'therapist') {
      lp = therapistPeople?.find((x) => x.therapistId === p.id);
    } else if (templates && closedDates) {
      const opHours = departmentHours(clinic, 'clinic').clinicHours;
      lp = {
        key: `s:${p.id}`,
        label: p.name,
        staffId: p.id,
        userId: null,
        workingOn: (date) => staffWorkingOn(p.shiftSchedule as StaffShiftSchedule | null, templates, date, opHours),
        closedOn: (date) => closedForPerson(clinic, ['clinic'], date, closedDates),
      };
    }
    return lp ? shiftTimesToday(lp, clinic, new Date()) : { start: null, end: null };
  }

  const openFor = (p: DeskPerson) => openSessions.find((o) => o.kind === p.kind && o.personId === p.id);

  function pick(p: DeskPerson) {
    setWho(p);
    setDigits('');
    setCode('');
    setNewPin('');
    setError(null);
    setStep(p.hasPin ? 'pin' : 'code');
  }

  function back() {
    setStep('pick');
    setWho(null);
    setDigits('');
    setError(null);
  }

  function cancel() {
    clearSecrets();
    onClose();
  }

  /** One submit at a time: the flag is set synchronously, so the ✓ key and the 4th-digit auto-submit cannot both fire. */
  async function run(work: () => Promise<void>, onFail?: () => void | Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      clearSecrets();
      await refresh();
      onClose();
    } catch (e) {
      setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
      await onFail?.();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submitPin(pin: string) {
    if (!who || busy) return;
    const session = openFor(who);
    void run(
      async () => {
        if (session) await deskService.clockOut(session.sessionId, 'now', pin);
        else await deskService.signIn(clinic.id, whoOf(who), pin, shiftFor(who));
      },
      () => setDigits('')
    );
  }

  function submitCode(c: string) {
    setCode(c);
    setDigits('');
    setStep('newPin');
  }

  function submitNew(pin: string) {
    setNewPin(pin);
    setDigits('');
    setStep('confirmPin');
  }

  function submitConfirm(pin: string) {
    if (!who || busy) return;
    if (pin !== newPin) {
      setError('The two PINs did not match. Choose your PIN again.');
      setDigits('');
      setNewPin('');
      setStep('newPin');
      return;
    }
    let pinSet = false;
    void run(
      async () => {
        await deskService.setPin(clinic.id, whoOf(who), code, pin);
        pinSet = true;
        if (!openFor(who)) await deskService.signIn(clinic.id, whoOf(who), pin, shiftFor(who));
      },
      async () => {
        clearSecrets();
        if (!pinSet) {
          setStep('code');
          return;
        }
        // The code is used up and the PIN exists: reload the people and let them sign in with the PIN.
        try {
          const rows = await deskService.people(clinic.id);
          setPeople(rows);
          setWho(rows.find((r) => r.kind === who.kind && r.id === who.id) ?? { ...who, hasPin: true });
        } catch {
          setWho({ ...who, hasPin: true });
        }
        setStep('pin');
      }
    );
  }

  const session = who ? openFor(who) : undefined;
  const name = who ? firstName(who.name) : '';
  const title = step === 'pick' ? 'Who is this?' : step === 'pin' ? `${name}, enter your PIN` : `${name}, set up your PIN`;
  const prompt =
    step === 'code' ? 'Enter the 6-digit code from your admin.' : step === 'newPin' ? 'Choose a 4-digit PIN.' : step === 'confirmPin' ? 'Enter the same PIN again.' : '';

  return (
    <SheetDialog
      open={open}
      title={title}
      onClose={cancel}
      busy={busy}
      error={error}
      footer={
        <>
          {step !== 'pick' && (
            <button type="button" className={btnSecondary} onClick={back} disabled={busy}>
              Back
            </button>
          )}
          <button type="button" className={btnSecondary} onClick={cancel} disabled={busy}>
            Cancel
          </button>
        </>
      }
    >
      {step === 'pick' && (
        <div className="flex flex-wrap gap-2">
          {people === null && <p className="text-sm text-[var(--muted)]">Loading…</p>}
          {people !== null && shown.length === 0 && <p className="text-sm text-[var(--muted)]">No one to show yet.</p>}
          {shown.map((p) => (
            <button key={`${p.kind}:${p.id}`} type="button" className={openFor(p) ? pillSmAccent : pillSmNeutral} onClick={() => pick(p)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      {step !== 'pick' && who && (
        <div className="flex flex-col items-center gap-3 py-2">
          {step === 'pin' && session && <p className="text-sm text-[var(--muted)]">{`Clocked in since ${formatClinicTime(session.startedAt, zone)}`}</p>}
          {step === 'pin' && session && <p className="text-xs text-[var(--muted)]">Your PIN clocks you out.</p>}
          {prompt && <p className="text-sm text-[var(--muted)]">{prompt}</p>}
          {step === 'pin' && <Keypad length={PIN_LENGTH} value={digits} onChange={setDigits} onComplete={submitPin} disabled={busy} />}
          {step === 'code' && <Keypad length={CODE_LENGTH} value={digits} onChange={setDigits} onComplete={submitCode} disabled={busy} />}
          {step === 'newPin' && <Keypad length={PIN_LENGTH} value={digits} onChange={setDigits} onComplete={submitNew} disabled={busy} />}
          {step === 'confirmPin' && <Keypad length={PIN_LENGTH} value={digits} onChange={setDigits} onComplete={submitConfirm} disabled={busy} />}
        </div>
      )}
    </SheetDialog>
  );
}
