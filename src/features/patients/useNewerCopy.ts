import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConsultationNote } from '@/domain/types';
import { notify } from '@/lib/notify';

type NoteContent = Pick<ConsultationNote, 'assessmentPayload' | 'status' | 'therapistId'>;

/**
 * What a note says, in one comparable form. The time of the last save cannot tell two copies apart: the server stamps
 * its own time on every note it receives, so this device's own save comes back "newer". Keys are sorted because the
 * server hands them back in its own order.
 */
export function noteContentKey(n: NoteContent): string {
  return JSON.stringify([n.status, n.therapistId, n.assessmentPayload ?? null], (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value
  );
}

/** Copies of this editor's own that may still come back from the server. */
const KEEP_OWN = 8;

export const NEWER_COPY_TOAST = 'A newer copy of this note has arrived. Choose which one to keep at the top of the note.';

/** Thrown inside a save to stop it: the stored note holds something this editor has never seen. */
export class NewerCopyError extends Error {}

export interface NewerCopy {
  /** Set while the stored note holds changes made elsewhere (another device or tab) that this editor has not loaded. */
  newer: ConsultationNote | null;
  /** This editor loaded or is about to write this content. */
  markOwn: (n: NoteContent) => void;
  /** Starts over for another note. */
  forget: () => void;
  /** Call right before a write, with the note as it is stored now. Throws when it is not the one this editor knows. */
  guard: (stored: ConsultationNote | undefined) => void;
  /** The therapist keeps what is on this screen: the next save replaces the newer copy. */
  keepMine: () => void;
}

/**
 * Notes are saved whole, so two devices with the same note open used to overwrite each other: the last save won and the
 * other's words were gone without a sign. It sees the other copy once that copy has synced to this device; two devices
 * that are both offline still meet only when they sync.
 */
export function useNewerCopy(stored: ConsultationNote | undefined, active: boolean): NewerCopy {
  const ownRef = useRef<string[]>([]);
  const [newer, setNewer] = useState<ConsultationNote | null>(null);

  const markOwn = useCallback((n: NoteContent) => {
    const key = noteContentKey(n);
    ownRef.current = [...ownRef.current.filter((k) => k !== key), key].slice(-KEEP_OWN);
  }, []);
  const forget = useCallback(() => {
    ownRef.current = [];
    setNewer(null);
  }, []);
  const isForeign = useCallback(
    (n: ConsultationNote | undefined): n is ConsultationNote =>
      Boolean(n) && ownRef.current.length > 0 && !ownRef.current.includes(noteContentKey(n!)),
    []
  );
  const guard = useCallback(
    (n: ConsultationNote | undefined) => {
      if (!isForeign(n)) return;
      setNewer(n);
      throw new NewerCopyError();
    },
    [isForeign]
  );

  // As soon as it arrives, not only at the next save.
  useEffect(() => {
    if (active && isForeign(stored)) setNewer(stored);
  }, [stored, active, isForeign]);

  // The top of the note can be off screen while someone types further down.
  const announced = newer !== null;
  useEffect(() => {
    if (announced) notify.info(NEWER_COPY_TOAST);
  }, [announced]);

  const keepMine = useCallback(() => {
    if (newer) markOwn(newer);
    setNewer(null);
  }, [newer, markOwn]);

  return { newer, markOwn, forget, guard, keepMine };
}
