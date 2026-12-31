import { describe, expect, it } from 'vitest';
import { hoursHistory, NO_HOURS_HISTORY, type PastHoursEntry } from '@/domain/hoursHistory';
import type { Clinic, WorkingHours } from '@/domain/types';
import { loadUtilisationDays, type UtilisationPerson } from './utilisationDays';

const week = (start: number, end: number): WorkingHours => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [[start * 60, end * 60]]])) as WorkingHours;
const clinic = { id: 'c1', closedWeekdays: [0], bookingStartHour: 8, bookingEndHour: 20 } as unknown as Clinic;
const person = (over: Partial<UtilisationPerson> = {}): UtilisationPerson => ({ id: 't1', workingHours: week(9, 17), active: true, joinedDate: '2026-10-01', ...over });

/** Minutes the person was there on a date. */
async function minutes(opts: {
  who?: UtilisationPerson;
  visits?: { id?: string; therapistId?: string; visitDate: string }[];
  items?: { visitId: string; assistingTherapistId: string }[];
  leave?: { leaveDate: string; halfDay: string }[];
  closed?: { closedDate: string; departments?: string[] }[];
  history?: PastHoursEntry[];
}) {
  const repos = {
    visits: { list: async () => (opts.visits ?? []).map((v, i) => ({ id: `v${i}`, therapistId: 't1', ...v })) },
    visitItems: { listByClinic: async () => (opts.items ?? []).map((i) => ({ ...i, deleted: false })) },
    therapistLeaveDays: { listByClinic: async () => (opts.leave ?? []).map((l) => ({ therapistId: 't1', ...l })) },
    clinicClosedDates: { listByClinic: async () => opts.closed ?? [] },
  } as never;
  const days = await loadUtilisationDays(clinic, [opts.who ?? person()], opts.history ? hoursHistory(opts.history) : NO_HOURS_HISTORY, repos);
  return (date: string) => days.get('t1')!(date).reduce((sum, w) => sum + w.end - w.start, 0);
}

// 2026-10-12 is a Monday.
describe('loadUtilisationDays', () => {
  it('gives the shift hours on an open day, and nothing on a closed weekday or holiday', async () => {
    const on = await minutes({ closed: [{ closedDate: '2026-10-13' }, { closedDate: '2026-10-14', departments: ['ward'] }] });
    expect([on('2026-10-12'), on('2026-10-11'), on('2026-10-13'), on('2026-10-14')]).toEqual([480, 0, 0, 480]);
  });

  it('takes out approved leave, a half day too', async () => {
    const on = await minutes({ leave: [{ leaveDate: '2026-10-12', halfDay: 'full' }, { leaveDate: '2026-10-13', halfDay: 'am' }] });
    expect(on('2026-10-12')).toBe(0);
    expect(on('2026-10-13')).toBeGreaterThan(0);
    expect(on('2026-10-13')).toBeLessThan(480);
  });

  it('starts on the joining date, else on the first visit they gave or helped with', async () => {
    const joined = await minutes({ who: person({ joinedDate: '2026-10-13' }), visits: [{ visitDate: '2026-10-20' }] });
    expect([joined('2026-10-12'), joined('2026-10-13')]).toEqual([0, 480]);
    const first = await minutes({ who: person({ joinedDate: null }), visits: [{ visitDate: '2026-10-20' }, { id: 'x', visitDate: '2026-10-15', therapistId: 't9' }], items: [{ visitId: 'x', assistingTherapistId: 't1' }] });
    expect([first('2026-10-14'), first('2026-10-15')]).toEqual([0, 480]);
    const never = await minutes({ who: person({ joinedDate: null }) });
    expect(never('2026-10-12')).toBe(0);
  });

  it('ends with the last visit of someone who has left', async () => {
    const on = await minutes({ who: person({ active: false }), visits: [{ visitDate: '2026-10-13' }] });
    expect([on('2026-10-13'), on('2026-10-14')]).toEqual([480, 0]);
  });

  it('goes by the hours of that day, not by a later change', async () => {
    const old = { kind: 'therapist', subjectId: 't1', before: '2026-10-13', value: { workingHours: week(9, 13), careLocations: null } } as PastHoursEntry;
    const on = await minutes({ history: [old] });
    expect([on('2026-10-12'), on('2026-10-13')]).toEqual([240, 480]);
    const firstSet = await minutes({ history: [{ ...old, value: { workingHours: null, careLocations: null } } as PastHoursEntry] });
    expect(firstSet('2026-10-12')).toBe(480);
  });

  it('has nothing for someone without shift hours', async () => {
    const on = await minutes({ who: person({ workingHours: null }) });
    expect(on('2026-10-12')).toBe(0);
  });
});
