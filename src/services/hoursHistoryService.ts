import type { HoursKind, PastHoursEntry } from '@/domain/hoursHistory';
import type { UUID } from '@/domain/types';
import { call, needOnline } from './deskService';

/** Sent after a start date was moved: the hours themselves did not change, only the past days they apply to. */
export const HOURS_START_CHANGED_EVENT = 'theranet:hours-start-changed';

export interface HoursStart {
  kind: Exclude<HoursKind, 'clinic'>;
  id: UUID;
}

/** Hours as they were, and the date new hours count from. Server-only, online only. */
export const hoursHistoryService = {
  async list(clinicId: UUID): Promise<PastHoursEntry[]> {
    needOnline('This needs a connection.');
    const rows = await call('work_hours_history_read', { p_clinic: clinicId });
    if (!Array.isArray(rows)) throw new Error('Could not read past hours.');
    return rows as PastHoursEntry[];
  },

  /**
   * The hours these people (or this shift type) have now count from `from` (a clinic day, today or earlier). False when none
   * of them has earlier hours kept, so there was no start to move.
   */
  async setStart(clinicId: UUID, items: readonly HoursStart[], from: string): Promise<boolean> {
    needOnline('This needs a connection.');
    let moved = false;
    for (const i of items) if ((await call('set_hours_start', { p_clinic: clinicId, p_kind: i.kind, p_subject: i.id, p_from: from })) !== false) moved = true;
    window.dispatchEvent(new Event(HOURS_START_CHANGED_EVENT));
    return moved;
  },
};
