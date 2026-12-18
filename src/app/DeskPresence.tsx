import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deskService, type DeskSession, type OpenSession } from '@/services/deskService';
import { useClinic } from './clinicContext';
import { usePermissions } from './usePermissions';

/** The staff id of the person at the shared desk now; the repository reads it to stamp who did a write. */
let currentDeskStaffId: string | null = null;

export function getCurrentDeskStaffId(): string | null {
  return currentDeskStaffId;
}

interface DeskPresenceValue {
  /** The front desk person signed in at the desk, or null (also null on any device that is not the shared desk). */
  session: DeskSession | null;
  /** Everyone clocked in now (for "also in"). */
  openSessions: OpenSession[];
  refresh: () => Promise<void>;
  loading: boolean;
}

const inert: DeskPresenceValue = { session: null, openSessions: [], refresh: async () => {}, loading: false };
const DeskPresenceContext = createContext<DeskPresenceValue>(inert);

export const DESK_REFRESH_MS = 60_000;

/** Fetches only on the shared desk login with HR on; elsewhere it does nothing and `session` stays null. */
export function DeskPresenceProvider({ children }: { children: ReactNode }) {
  const clinic = useClinic();
  const { isSharedDesk, hrOn } = usePermissions();
  const active = isSharedDesk && hrOn;
  const [session, setSession] = useState<DeskSession | null>(null);
  const [openSessions, setOpenSessions] = useState<OpenSession[]>([]);
  const [loading, setLoading] = useState(false);
  const aliveRef = useRef(true);
  const reqRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!active) return;
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const [s, open] = await Promise.all([deskService.current(clinic.id), deskService.openSessions(clinic.id)]);
      if (!aliveRef.current || req !== reqRef.current) return;
      setSession((prev) => (JSON.stringify(prev) === JSON.stringify(s) ? prev : s));
      setOpenSessions((prev) => (JSON.stringify(prev) === JSON.stringify(open) ? prev : open));
    } catch {
      // Offline or a failed call: keep what we last knew rather than signing the desk person out of view.
    } finally {
      if (aliveRef.current && req === reqRef.current) setLoading(false);
    }
  }, [active, clinic.id]);

  useEffect(() => {
    aliveRef.current = true;
    reqRef.current++;
    if (!active) {
      setSession(null);
      setOpenSessions([]);
      return () => {
        aliveRef.current = false;
      };
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), DESK_REFRESH_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [active, refresh]);

  const staffId = active ? (session?.staffId ?? null) : null;
  useEffect(() => {
    currentDeskStaffId = staffId;
  }, [staffId]);
  useEffect(
    () => () => {
      currentDeskStaffId = null;
    },
    []
  );

  const value = useMemo(() => ({ session: active ? session : null, openSessions: active ? openSessions : [], refresh, loading }), [active, session, openSessions, refresh, loading]);
  return <DeskPresenceContext.Provider value={value}>{children}</DeskPresenceContext.Provider>;
}

export function useDeskPresence(): DeskPresenceValue {
  return useContext(DeskPresenceContext);
}
