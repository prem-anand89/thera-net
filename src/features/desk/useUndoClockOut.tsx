import { useCallback, useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSelfAttendance } from '@/app/SelfAttendance';
import { clinicTimezone } from '@/domain/clinicRegion';
import { pillSmAccent } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';
import { DeskError } from '@/services/deskService';
import { myAttendanceService } from '@/services/myAttendanceService';
import { formatClinicTime } from './deskTime';

/** The server lets a clock out be undone for two minutes. */
export const UNDO_WINDOW_MS = 2 * 60_000;

/** A short line with one Undo pill. Used by the own-login note and by the shared desk. */
export function UndoNote({
  message,
  busy,
  error,
  onUndo,
}: {
  message: string;
  busy: boolean;
  error: string | null;
  onUndo: () => void;
}) {
  return (
    <div role="status" className="border-b border-[var(--teal)] bg-[var(--teal-light)]" data-testid="undo-clock-out">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm text-[var(--ink)]">
        <div className="min-w-0 flex-1">
          <p>{message}</p>
          {error && <p className="text-xs text-[var(--rust)]">{error}</p>}
        </div>
        <button type="button" className={`${pillSmAccent} min-h-[44px] desktop:min-h-0`} disabled={busy} onClick={onUndo}>
          Undo
        </button>
      </div>
    </div>
  );
}

/**
 * The undo offer after the person's own plain clock out (chip, menu pill or banner), for two minutes. The offer itself
 * lives in the self-attendance provider; this hook runs the undo and keeps its own busy/error. A server refusal
 * ("Too late to undo. Clock in again.") is shown as it came.
 */
export function useUndoClockOut(): {
  message: string | null;
  busy: boolean;
  error: string | null;
  undo: () => Promise<void>;
} {
  const clinic = useClinic();
  const sa = useSelfAttendance();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endedAt = sa.undo?.endedAt ?? null;
  const { refresh, clearUndo } = sa;

  useEffect(() => {
    setError(null);
  }, [endedAt]);

  const undo = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await myAttendanceService.undoClockOut(clinic.id);
      clearUndo();
      await refresh();
    } catch (e) {
      setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }, [clinic.id, clearUndo, refresh]);

  return {
    message: endedAt ? `Clocked out at ${formatClinicTime(endedAt, clinicTimezone(clinic))}.` : null,
    busy,
    error,
    undo,
  };
}

/** Mounted once under the header: shows the undo note after the person's own plain clock out. */
export function SelfUndoNote() {
  const { message, busy, error, undo } = useUndoClockOut();
  if (!message) return null;
  return <UndoNote message={message} busy={busy} error={error} onUndo={() => void undo()} />;
}

/** The shared desk's offer: "<name> clocked out. Undo" for two minutes, calling the desk undo for that session. */
export function DeskUndoNote({
  offer,
  onGone,
  onUndone,
}: {
  offer: { sessionId: string; name: string } | null;
  onGone: () => void;
  /** Called after a successful undo, so the desk bar shows the person back at once. */
  onUndone?: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = offer?.sessionId ?? null;

  useEffect(() => {
    setError(null);
    if (!id) return;
    const t = window.setTimeout(onGone, UNDO_WINDOW_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new offer restarts the two minutes
  }, [id]);

  if (!offer) return null;
  async function undo() {
    if (!offer) return;
    setBusy(true);
    setError(null);
    try {
      await myAttendanceService.deskUndoClockOut(offer.sessionId);
      onGone();
      await onUndone?.();
    } catch (e) {
      setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return <UndoNote message={`${offer.name} clocked out.`} busy={busy} error={error} onUndo={() => void undo()} />;
}
