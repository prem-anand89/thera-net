import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { selfClockService, type SelfAttendanceStatus, type SelfLastToday, type SelfOpenSession } from '@/services/selfClockService';
import { DeskError } from '@/services/deskService';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { shiftTimesToday } from '@/domain/shiftTimes';
import { clinicToday } from '@/domain/clinicRegion';
import { toFriendlyMessage } from '@/lib/errors';
import { useClinic } from './clinicContext';
import { useSession } from './useSession';
import { usePermissions } from './usePermissions';

interface SelfAttendanceValue {
  /** True only for someone with their own login whose attendance the server lets them clock themselves. */
  eligible: boolean;
  /** An admin has set this person to clock in at the desk with their PIN only. */
  deskPinOnly: boolean;
  open: SelfOpenSession | null;
  /** No shift today (off, closed day or holiday) once the schedule has loaded; false while unknown. */
  dayOff: boolean;
  /** Today's scheduled shift as ISO instants, or null on a day off or while the schedule is unknown. */
  shiftToday: { start: string; end: string } | null;
  lastToday: SelfLastToday | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  clockIn: () => Promise<void>;
  clockOut: (at?: 'now' | 'scheduled_end') => Promise<void>;
  stillHere: () => Promise<void>;
  refresh: () => Promise<void>;
}

const noop = async () => {};
const inert: SelfAttendanceValue = {
  eligible: false,
  deskPinOnly: false,
  open: null,
  dayOff: false,
  shiftToday: null,
  lastToday: null,
  loading: false,
  busy: false,
  error: null,
  clockIn: noop,
  clockOut: noop,
  stillHere: noop,
  refresh: noop,
};
const SelfAttendanceContext = createContext<SelfAttendanceValue>(inert);

export const SELF_ATTENDANCE_REFRESH_MS = 60_000;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Fetches only for a person with their own login and HR on (never the shared desk); elsewhere nothing is called. */
export function SelfAttendanceProvider({ children }: { children: ReactNode }) {
  const clinic = useClinic();
  const { session } = useSession();
  const { hrOn, isSharedDesk } = usePermissions();
  const people = useLeavePeople(clinic, false, { includeOwnStaff: hrOn && !isSharedDesk });
  const userId = session?.user?.id;
  const active = hrOn && !isSharedDesk && Boolean(userId);
  const [status, setStatus] = useState<SelfAttendanceStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The clinic's calendar day, re-read on the refresh tick and on focus so the day-off flag rolls over at midnight.
  const [dayKey, setDayKey] = useState(() => clinicToday(clinic, new Date()));
  const aliveRef = useRef(true);
  const reqRef = useRef(0);
  const inFlightRef = useRef(false);
  const peopleRef = useRef(people);
  peopleRef.current = people;

  const refresh = useCallback(async () => {
    if (!active) return;
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const next = await selfClockService.status(clinic.id);
      if (!aliveRef.current || req !== reqRef.current) return;
      setStatus((prev) => (same(prev, next) ? prev : next));
    } catch {
      // Offline or a failed call: keep what we last knew.
    } finally {
      if (aliveRef.current && req === reqRef.current) setLoading(false);
    }
  }, [active, clinic.id]);

  // A different clinic: drop the last clinic's state so nothing of it shows while the new status loads.
  useEffect(() => {
    setStatus(null);
    setError(null);
    setBusy(false);
    setLoading(false);
    inFlightRef.current = false;
  }, [clinic.id]);

  useEffect(() => {
    aliveRef.current = true;
    reqRef.current++;
    if (!active) {
      setStatus(null);
      setError(null);
      return () => {
        aliveRef.current = false;
      };
    }
    void refresh();
    const timer = window.setInterval(() => {
      setDayKey(clinicToday(clinic, new Date()));
      void refresh();
    }, SELF_ATTENDANCE_REFRESH_MS);
    const onFocus = () => {
      setDayKey(clinicToday(clinic, new Date()));
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [active, refresh, clinic]);

  const act = useCallback(
    async (run: () => Promise<void>) => {
      if (!active || !status?.eligible || inFlightRef.current) return;
      inFlightRef.current = true;
      setBusy(true);
      setError(null);
      try {
        await run();
      } catch (e) {
        if (aliveRef.current) setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
      } finally {
        inFlightRef.current = false;
        if (aliveRef.current) setBusy(false);
      }
      await refresh();
    },
    [active, status?.eligible, refresh]
  );

  const clockIn = useCallback(
    () =>
      act(async () => {
        const me = userId ? peopleRef.current?.find((p) => p.userId === userId) : undefined;
        // Not loaded yet (or no row for this login): never guess a day off, or the session would be recorded as one.
        if (!me) throw new DeskError('Still loading your schedule. Try again in a moment.');
        const shift = shiftTimesToday(me, clinic, new Date());
        await selfClockService.clockIn(clinic.id, shift);
      }),
    [act, userId, clinic]
  );
  const clockOut = useCallback((at: 'now' | 'scheduled_end' = 'now') => act(() => selfClockService.clockOut(clinic.id, at)), [act, clinic.id]);
  const stillHere = useCallback(() => act(() => selfClockService.stillHere(clinic.id)), [act, clinic.id]);

  const shiftToday = useMemo(() => {
    const me = userId ? people?.find((p) => p.userId === userId) : undefined;
    if (!me) return { dayOff: false, shift: null };
    const t = shiftTimesToday(me, clinic, new Date());
    return { dayOff: t.start === null, shift: t.start && t.end ? { start: t.start, end: t.end } : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey is the time-based trigger
  }, [people, userId, clinic, dayKey]);
  const dayOff = shiftToday.dayOff;

  const value = useMemo<SelfAttendanceValue>(
    () =>
      active
        ? {
            eligible: status?.eligible ?? false,
            deskPinOnly: status?.deskPinOnly ?? false,
            open: status?.open ?? null,
            dayOff,
            shiftToday: shiftToday.shift,
            lastToday: status?.lastToday ?? null,
            loading,
            busy,
            error,
            clockIn,
            clockOut,
            stillHere,
            refresh,
          }
        : inert,
    [active, status, dayOff, shiftToday.shift, loading, busy, error, clockIn, clockOut, stillHere, refresh]
  );
  return <SelfAttendanceContext.Provider value={value}>{children}</SelfAttendanceContext.Provider>;
}

export function useSelfAttendance(): SelfAttendanceValue {
  return useContext(SelfAttendanceContext);
}
