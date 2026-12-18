import { useCallback, useEffect, useState } from 'react';
import { clinicTimezone } from '@/domain/clinicRegion';
import { shiftTimesToday } from '@/domain/shiftTimes';
import type { Clinic } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { deskService, type DeskPerson, type DeskWho, type OpenSession } from '@/services/deskService';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { ConfirmDialog, ErrorNote, pillSmAccent, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { Card, Fact } from './PersonCards';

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

/** Desk PIN for a person without a login: set up (shows the one-time code), remove. Admins only (the caller decides). */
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
        message={`${name} will not be able to sign in at the desk until a new PIN is set.`}
        confirmLabel="Remove PIN"
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirmRemove(false)}
      />
    </Card>
  );
}

/** "In since 9:40 AM · clocked in by Prem Anand" and the Clock in / Clock out pill, for a person without a login. */
export function ClockInOut({ clinic, who, kind, id, leavePerson }: { clinic: Clinic; who: DeskWho; kind: 'therapist' | 'staff'; id: string; leavePerson: LeavePerson | null }) {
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
      const shift = session ? { start: null, end: null } : leavePerson ? shiftTimesToday(leavePerson, clinic, new Date()) : { start: null, end: null };
      await deskService.adminClock(clinic.id, who, session ? 'out' : 'in', shift);
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (session === undefined && !error) return null;
  const line = session
    ? `In since ${clock(session.startedAt, zone)} · ${session.clockedByName ? `clocked in by ${session.clockedByName}` : 'PIN at the desk'}`
    : 'Not in yet';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-[var(--ink)]">{line}</span>
        <button type="button" className={pillSmAccent} disabled={busy || session === undefined || (!session && !leavePerson)} onClick={() => void toggle()}>
          {session ? 'Clock out' : 'Clock in'}
        </button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
