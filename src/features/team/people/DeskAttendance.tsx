import { useCallback, useEffect, useState } from 'react';
import { clinicTimezone } from '@/domain/clinicRegion';
import { shiftTimesToday } from '@/domain/shiftTimes';
import type { Clinic } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { getSupabase } from '@/lib/supabase';
import { attendanceService } from '@/services/attendanceService';
import { deskService, type DeskPerson, type DeskWho, type OpenSession } from '@/services/deskService';
import { selfClockService } from '@/services/selfClockService';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { ConfirmDialog, ErrorNote, pillSmAccent, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { Card, Fact } from './PersonCards';

const STILL_LOADING = 'Still loading their schedule. Try again in a moment.';

const dayMonth = (iso: string, zone: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: zone });
const clock = (iso: string, zone: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone });

/** The fact value for the Desk PIN row. */
export function pinFact(p: DeskPerson | null, zone: string, now: Date = new Date()): string {
  if (!p) return '…';
  if (p.codeExpiresAt && new Date(p.codeExpiresAt) > now) {
    return `Waiting for them to choose it (code valid until ${dayMonth(p.codeExpiresAt, zone)}, ${clock(p.codeExpiresAt, zone)})`;
  }
  if (p.hasPin) return p.pinSetAt ? `Set · ${dayMonth(p.pinSetAt, zone)}` : 'Set';
  return 'Not set';
}

/** Desk PIN for a person without a login, or a login person set to PIN at the desk only: set up (shows the one-time code), remove. Admins only (the caller decides). */
export function DeskPinCard({ clinic, who, kind, id, name }: { clinic: Clinic; who: DeskWho; kind: 'therapist' | 'staff'; id: string; name: string }) {
  const zone = clinicTimezone(clinic);
  const [person, setPerson] = useState<DeskPerson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The one-time code lives only while its dialog is open.
  const [code, setCode] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    try {
      const all = await deskService.people(clinic.id);
      setPerson(all.find((p) => p.kind === kind && p.id === id) ?? null);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id, kind, id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function setUp() {
    setBusy(true);
    setError(null);
    try {
      setCode(await deskService.startPin(clinic.id, who));
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setConfirmRemove(false);
    setBusy(true);
    setError(null);
    try {
      await deskService.removePin(clinic.id, who);
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const waiting = Boolean(person?.codeExpiresAt && new Date(person.codeExpiresAt) > new Date());
  const hasOne = Boolean(person?.hasPin) || waiting;
  return (
    <Card
      title="Desk PIN"
      action={
        <span className="flex flex-wrap gap-2">
          <button type="button" className={pillSmNeutral} disabled={busy || !person} onClick={() => void setUp()}>
            {hasOne ? 'Set a new PIN' : 'Set up PIN'}
          </button>
          {person?.hasPin && (
            <button type="button" className={pillSmDanger} disabled={busy} onClick={() => setConfirmRemove(true)}>
              Remove PIN
            </button>
          )}
        </span>
      }
    >
      <ErrorNote message={error} />
      <dl>
        <Fact label="Desk PIN">{pinFact(person, zone)}</Fact>
      </dl>
      <ConfirmDialog
        open={code !== null}
        title="PIN code"
        message={`Give ${name} this code: ${code ?? ''}. They enter it at the desk to choose their PIN. It works once, for 24 hours.`}
        confirmLabel="Done"
        onConfirm={() => setCode(null)}
        onCancel={() => setCode(null)}
      />
      <ConfirmDialog
        open={confirmRemove}
        title="Remove PIN?"
        message={`${name} will not be able to clock in at the desk until a new PIN is set.`}
        confirmLabel="Remove PIN"
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirmRemove(false)}
      />
    </Card>
  );
}

/** "In since 9:40 AM · how it started" and the Clock in / Clock out pill, for anyone on the team (with or without a login). */
export function ClockInOut({
  clinic,
  who,
  kind,
  id,
  leavePerson,
  hasLogin = false,
}: {
  clinic: Clinic;
  who: DeskWho;
  kind: 'therapist' | 'staff';
  id: string;
  leavePerson: LeavePerson | null;
  /** A person with their own login: the status line says how the session started (own login, desk PIN, or an admin). */
  hasLogin?: boolean;
}) {
  const zone = clinicTimezone(clinic);
  const [session, setSession] = useState<OpenSession | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const open = await deskService.openSessions(clinic.id);
      setSession(open.find((s) => s.kind === kind && s.personId === id) ?? null);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id, kind, id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      // Clocking in needs today's shift: never guess a day off when the schedule has not loaded, or the session is recorded as one.
      if (!session && !leavePerson) throw new Error(STILL_LOADING);
      const shift = !session && leavePerson ? shiftTimesToday(leavePerson, clinic, new Date()) : { start: null, end: null };
      await deskService.adminClock(clinic.id, who, session ? 'out' : 'in', shift);
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message === STILL_LOADING ? STILL_LOADING : toFriendlyMessage(e));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (session === undefined && !error) return null;
  let how = '';
  if (session) {
    if (hasLogin) {
      if (session.source === 'login') how = 'own login';
      else if (session.source === 'desk_pin') how = 'PIN at the desk';
      else if (session.source === 'admin') how = `clocked in by ${session.clockedByName ?? 'an admin'}`;
      else how = 'clocked in';
    } else {
      how = session.clockedByName ? `clocked in by ${session.clockedByName}` : 'PIN at the desk';
    }
  }
  const line = session ? `In since ${clock(session.startedAt, zone)} · ${how}` : 'Not in yet';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-[var(--ink)]">{line}</span>
        <button type="button" className={pillSmAccent} disabled={busy || session === undefined} onClick={() => void toggle()}>
          {session ? 'Clock out' : 'Clock in'}
        </button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

/** What an admin chose for a person with a login: clock in from their menu (false) or only with the PIN at the desk (true). */
export interface DeskPinOnlyState {
  /** null while it is loading (or the read failed). */
  pinOnly: boolean | null;
  error: string | null;
  busy: boolean;
  choose: (next: boolean) => Promise<void>;
}

/** Reads `desk_pin_only` for the person (only when `enabled`) and saves a change. Shared by the Clocking in and Desk PIN cards. */
export function useDeskPinOnly(clinic: Clinic, who: DeskWho, kind: 'therapist' | 'staff', id: string, enabled = true): DeskPinOnlyState {
  const [pinOnly, setPinOnly] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // A different person (or a person not shown): forget the last one's value.
    setPinOnly(null);
    setError(null);
    if (!enabled) return;
    let live = true;
    void (async () => {
      try {
        const supabase = getSupabase();
        if (!supabase) throw new Error('Supabase is not configured');
        const { data, error: e } = await supabase.from(kind === 'therapist' ? 'therapists' : 'clinic_staff').select('desk_pin_only').eq('id', id).single();
        if (e) throw e;
        if (live) setPinOnly(Boolean((data as { desk_pin_only?: boolean } | null)?.desk_pin_only));
      } catch (e) {
        if (live) setError(toFriendlyMessage(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [kind, id, enabled]);

  async function choose(next: boolean) {
    if (busy || pinOnly === null || next === pinOnly) return;
    const before = pinOnly;
    setPinOnly(next);
    setBusy(true);
    setError(null);
    try {
      await selfClockService.setDeskPinOnly(clinic.id, who, next);
    } catch (e) {
      setPinOnly(before);
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { pinOnly, error, busy, choose };
}

/** Admin choice for a person with their own login: clock in from their menu, or only with the PIN at the shared desk. */
export function ClockingInCard({ state }: { state: DeskPinOnlyState }) {
  const { pinOnly, error, busy, choose } = state;
  return (
    <Card title="Clocking in">
      <ErrorNote message={error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={pinOnly === false} className={pinOnly === false ? pillSmAccent : pillSmNeutral} disabled={busy || pinOnly === null} onClick={() => void choose(false)}>
          Their own login
        </button>
        <button type="button" aria-pressed={pinOnly === true} className={pinOnly === true ? pillSmAccent : pillSmNeutral} disabled={busy || pinOnly === null} onClick={() => void choose(true)}>
          PIN at the desk only
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]">
        Their own login lets them clock in from their menu. PIN at the desk only hides that and asks them to use the shared desk.
      </p>
      {pinOnly && <p className="mt-1 text-xs text-[var(--muted)]">They need a desk PIN to clock in. Set one up below.</p>}
    </Card>
  );
}

/**
 * Admin choice: does the clinic track this person's attendance? Off means no clock pill, never marked late or not in
 * yet (an admin can still clock them in). Admins are off by default, which the hint says while nobody has chosen.
 */
export function TrackAttendanceCard({ clinic, who, kind, id }: { clinic: Clinic; who: DeskWho; kind: 'therapist' | 'staff'; id: string }) {
  const [state, setState] = useState<{ tracked: boolean; explicit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setState(null);
    setError(null);
    attendanceService
      .tracking(clinic.id)
      .then((all) => {
        const mine = all.find((t) => t.kind === kind && t.personId === id);
        if (live) setState(mine ? { tracked: mine.tracked, explicit: mine.explicit } : { tracked: true, explicit: false });
      })
      .catch((e) => live && setError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [clinic.id, kind, id]);

  async function choose(on: boolean) {
    if (busy || state === null || state.tracked === on) return;
    const before = state;
    setState({ tracked: on, explicit: true });
    setBusy(true);
    setError(null);
    try {
      await attendanceService.setTrack(clinic.id, who, on);
    } catch (e) {
      setState(before);
      setError(e instanceof Error && e.message ? e.message : toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Track attendance">
      <ErrorNote message={error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={state?.tracked === true} className={state?.tracked === true ? pillSmAccent : pillSmNeutral} disabled={busy || state === null} onClick={() => void choose(true)}>
          On
        </button>
        <button type="button" aria-pressed={state?.tracked === false} className={state?.tracked === false ? pillSmAccent : pillSmNeutral} disabled={busy || state === null} onClick={() => void choose(false)}>
          Off
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]">Off: no clock pill, never marked late. You can still clock them in.</p>
      {state && !state.explicit && !state.tracked && <p className="mt-1 text-xs text-[var(--muted)]">Off by default for admins</p>}
    </Card>
  );
}
