import type { DayClose, DayClosePlace } from '@/domain/dayClose';
import type { UUID } from '@/domain/types';
import { call, needOnline } from './deskService';

/** Closing the day (cash counted against cash expected). Online only: a count nobody else can see is no use. */
export const dayCloseService = {
  async get(clinicId: UUID, day: string, place: DayClosePlace): Promise<DayClose | null> {
    needOnline('Closing the day needs a connection.');
    return ((await call('day_close', { p_clinic: clinicId, p_day: day, p_place: place })) as DayClose | null) ?? null;
  },
  async close(clinicId: UUID, day: string, place: DayClosePlace, count: { expectedPaise: number; countedPaise: number; note: string }): Promise<DayClose> {
    needOnline('Closing the day needs a connection.');
    return (await call('close_day', {
      p_clinic: clinicId,
      p_day: day,
      p_place: place,
      p_expected: count.expectedPaise,
      p_counted: count.countedPaise,
      p_note: count.note,
    })) as DayClose;
  },
};
