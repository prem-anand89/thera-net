import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useDeskPresence } from '@/app/DeskPresence';
import { usePermissions } from '@/app/usePermissions';
import { clinicTimezone } from '@/domain/clinicRegion';
import { pillSmAccent, pillSmAttention, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';
import { DeskError, deskService } from '@/services/deskService';
import { endOfShiftState } from './endOfShift';
import { firstName, formatClinicTime, initials } from './deskTime';
import { PinSheet } from './PinSheet';
import { DeskUndoNote } from './useUndoClockOut';

const TICK_MS = 30_000;

/** The strip under the header on the shared front desk login: who is at the desk, and the end-of-shift question. */
export function DeskBar() {
  const { isSharedDesk, hrOn } = usePermissions();
  const [offer, setOffer] = useState<{ sessionId: string; name: string } | null>(null);
  const { refresh } = useDeskPresence();
  if (!isSharedDesk || !hrOn) return null;
  return (
    <>
      <DeskBarInner onClockedOut={setOffer} />
      <DeskUndoNote offer={offer} onGone={() => setOffer(null)} onUndone={refresh} />
    </>
  );
}

function DeskBarInner({ onClockedOut }: { onClockedOut: (offer: { sessionId: string; name: string } | null) => void }) {
  const clinic = useClinic();
  const { session, openSessions, refresh } = useDeskPresence();
  const zone = clinicTimezone(clinic);
  const [now, setNow] = useState(() => new Date());
  const [sheet, setSheet] = useState<null | 'front' | 'anyone'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(t);
  }, []);

  async function act(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await run();
      await refresh();
    } catch (e) {
      setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const sheetEl = <PinSheet open={sheet !== null} frontDeskOnly={sheet === 'front'} onClose={() => setSheet(null)} />;

  if (!session) {
    return (
      <div className="border-b border-[var(--amber)] bg-[var(--amber-light)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm text-[var(--amber-strong)]">
          <span className="font-semibold">Front desk</span>
          <span>·</span>
          <span className="min-w-0 flex-1">Nobody has clocked in yet</span>
          <button type="button" className={pillSmPrimary} onClick={() => setSheet('front')}>
            Clock in with PIN
          </button>
        </div>
        {sheetEl}
      </div>
    );
  }

  const name = firstName(session.name);
  // Only a plain clock out (now) can be undone; "Clock out at <scheduled end>" is a deliberate answer.
  const clockOutNow = () =>
    void act(async () => {
      await deskService.clockOut(session.sessionId, 'now');
      onClockedOut({ sessionId: session.sessionId, name });
    });
  const ask = endOfShiftState(session, now, clinic.attendanceBufferMin ?? 30) === 'ask';
  const endLabel = session.scheduledEndAt ? formatClinicTime(session.scheduledEndAt, zone) : '';
  const others = openSessions.filter((o) => o.sessionId !== session.sessionId && o.personId !== session.staffId).map((o) => firstName(o.name));
  const since = `since ${formatClinicTime(session.startedAt, zone)}${others.length ? ` · also in: ${others.join(', ')}` : ''}`;

  return (
    <div className={`border-b ${ask ? 'border-[var(--amber)] bg-[var(--amber-light)]' : 'border-[var(--teal)] bg-[var(--teal-light)]'}`}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm text-[var(--ink)]">
        <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--teal)] text-xs font-semibold text-white">
          {initials(session.name)}
        </span>
        <div className="min-w-0 flex-1">
          {ask ? (
            <p className="font-semibold">{`${name}, your shift ended at ${endLabel}`}</p>
          ) : (
            <>
              <p className="font-semibold">{`${name} at the desk`}</p>
              <p className="text-xs text-[var(--muted)]">{since}</p>
            </>
          )}
          {error && <p className="text-xs text-[var(--rust)]">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ask ? (
            <>
              <button type="button" className={pillSmPrimary} disabled={busy} onClick={() => void act(() => deskService.stillHere(session.sessionId))}>
                Still here
              </button>
              <button type="button" className={pillSmAccent} disabled={busy} onClick={() => void act(() => deskService.clockOut(session.sessionId, 'scheduled_end'))}>
                {`Clock out at ${endLabel}`}
              </button>
              <button type="button" className={pillSmAttention} disabled={busy} onClick={clockOutNow}>
                Clock out now
              </button>
            </>
          ) : (
            <>
              <button type="button" className={pillSmNeutral} onClick={() => setSheet('front')}>
                Switch
              </button>
              <button type="button" className={pillSmAccent} onClick={() => setSheet('anyone')}>
                Clock in / out
              </button>
              <button type="button" className={pillSmAttention} disabled={busy} onClick={clockOutNow}>
                Clock out
              </button>
            </>
          )}
        </div>
      </div>
      {sheetEl}
    </div>
  );
}
