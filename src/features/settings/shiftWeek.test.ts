import { describe, expect, it } from 'vitest';
import type { Clinic, DayShifts, ShiftTemplate, Therapist, TherapistShiftAssignment, WorkingHours } from '@/domain/types';
import { hoursAfterTypeEdit } from './shiftUtils';
import {
  CLINIC,
  OFF,
  changeLines,
  daySpans,
  lunchesOf,
  onlyNamedByTimes,
  planRequest,
  planTherapistSave,
  templateCodes,
  uncoveredTimes,
  weekHours,
  weekOfRequest,
  weekOfStaff,
  weekOfTherapist,
  weekToHours,
  weekToStaffSchedule,
  type DayValue,
  type Span,
  type Week,
} from './shiftWeek';

const type = (id: string, name: string, startMinute: number, endMinute: number, lunch: [number, number] | null = null, active = true) =>
  ({ id, clinicId: 'c1', name, startMinute, endMinute, breakDurationMinutes: lunch?.[1] ?? 0, defaultBreakStartMinute: lunch?.[0] ?? null, active, updatedAt: '' }) as ShiftTemplate;
const M = type('m', 'Morning', 540, 1020, [780, 60]);
const E = type('e', 'Evening', 750, 1260, [1020, 30]);
const S = type('s', 'Split', 510, 1230, [780, 210]);
const OLD = type('old', 'Night', 600, 900, null, false);
const clinic = { bookingStartHour: 9, bookingEndHour: 21, closedWeekdays: [0] } as Clinic;
const ctx = { templates: [M, E, S, OLD], clinic };
const on = (templateId: string): DayValue => ({ kind: 'shift', templateId });
const custom = (...spans: Span[]): DayValue => ({ kind: 'custom', spans });

let n = 0;
const row = (templateId: string, weekdays: number[], breakStartMinute: number | null = null) =>
  ({ id: `r${++n}`, clinicId: 'c1', therapistId: 'a', shiftTemplateId: templateId, customHours: null, weekdays, breakStartMinute, status: 'approved', createdAt: String(n), updatedAt: '' }) as TherapistShiftAssignment;

/** What the server's `assign_shift` / `assign_custom_hours` do, in the few lines that matter here. */
class Server {
  hours: Record<string, Span[]> | null = null;
  constructor(public rows: TherapistShiftAssignment[]) {
    if (rows.length > 0) this.rebuild();
  }
  private put(hours: Record<string, Span[]>, r: TherapistShiftAssignment) {
    for (const d of r.weekdays!) hours[String(d)] = daySpans(on(r.shiftTemplateId!), d, ctx, { [r.shiftTemplateId!]: r.breakStartMinute ?? null });
  }
  private rebuild() {
    const hours: Record<string, Span[]> = {};
    for (const r of this.rows) if (r.shiftTemplateId) this.put(hours, r);
    this.hours = hours;
  }
  assignShift(c: { shiftTemplateId: string; weekdays: number[]; breakStartMinute: number | null; replacesId: string | null }) {
    if (!ctx.templates.find((t) => t.id === c.shiftTemplateId)?.active) throw new Error('Shift template not found.');
    if (c.weekdays.length === 0) throw new Error('At least one weekday is required.');
    this.rows = this.rows
      .filter((r) => r.shiftTemplateId && r.id !== c.replacesId)
      .map((r) => ({ ...r, weekdays: r.weekdays!.filter((d) => !c.weekdays.includes(d)) }))
      .filter((r) => r.weekdays.length > 0);
    this.rows.push(row(c.shiftTemplateId, c.weekdays, c.breakStartMinute));
    this.rebuild();
  }
  custom(hours: WorkingHours | null, dayShifts: DayShifts | null = null) {
    this.rows = hours ? [{ ...row('x', []), shiftTemplateId: null, weekdays: null, customHours: hours, dayShifts } as TherapistShiftAssignment] : [];
    this.hours = hours as Record<string, Span[]> | null;
  }
  get person() {
    return { id: 'a', workingHours: this.hours as WorkingHours | null } as Therapist;
  }
  week = () => weekOfTherapist(this.person, this.rows, ctx);
}

function save(server: Server, picked: Partial<Record<number, DayValue>>, lunches = {}) {
  const before = server.week();
  const after = { ...before, ...picked } as Week;
  const all = { ...lunchesOf('a', server.rows), ...lunches };
  const plan = planTherapistSave({ therapistId: 'a', before, after, lunches: all, approved: server.rows, ctx });
  if (plan.kind === 'clinic') server.custom(null);
  if (plan.kind === 'custom') server.custom(plan.hours, plan.dayShifts);
  if (plan.kind === 'shifts') plan.calls.forEach((c) => server.assignShift(c));
  return { plan, after, wanted: weekToHours(after, ctx, all) };
}

describe('planTherapistSave', () => {
  it('a day taken off is one call that replaces the row, and the day goes off', () => {
    const server = new Server([row('m', [1, 2, 3, 4, 5, 6])]);
    const held = server.rows[0].id;
    const { plan } = save(server, { 6: OFF });
    expect(plan).toEqual({ kind: 'shifts', calls: [{ shiftTemplateId: 'm', weekdays: [1, 2, 3, 4, 5], breakStartMinute: null, replacesId: held }] });
    expect(server.week()[6]).toEqual(OFF);
  });

  it('leaves a type nobody touched alone', () => {
    const server = new Server([row('m', [1, 2, 3]), row('e', [4, 5])]);
    const { plan } = save(server, { 5: OFF });
    expect(plan).toMatchObject({ kind: 'shifts', calls: [{ shiftTemplateId: 'e', weekdays: [4] }] });
    expect(server.week()).toMatchObject({ 1: on('m'), 4: on('e'), 5: OFF });
  });

  it('days that move from one type to another are one call: the server trims the first', () => {
    const server = new Server([row('m', [1, 2, 3, 6])]);
    const { plan } = save(server, { 1: on('e'), 2: on('e'), 3: on('e') });
    expect(plan).toMatchObject({ kind: 'shifts', calls: [{ shiftTemplateId: 'e', weekdays: [1, 2, 3] }] });
    expect(server.week()).toMatchObject({ 3: on('e'), 6: on('m') });
  });

  it('a type that goes away whole is replaced through one that stays, the lunch they moved kept', () => {
    const server = new Server([row('m', [1, 2], 750), row('e', [4, 5])]);
    const evening = server.rows[1].id;
    const { plan } = save(server, { 4: OFF, 5: OFF });
    expect(plan).toEqual({ kind: 'shifts', calls: [{ shiftTemplateId: 'm', weekdays: [1, 2], breakStartMinute: 750, replacesId: evening }] });
    expect(server.hours).toEqual({ '1': [[540, 750], [810, 1020]], '2': [[540, 750], [810, 1020]] });
  });

  it('nothing changed saves nothing', () => {
    expect(save(new Server([row('m', [1, 2])]), {}).plan).toEqual({ kind: 'none' });
    expect(save(new Server([]), {}).plan).toEqual({ kind: 'none' });
  });

  it('moving a lunch alone is a change', () => {
    const { plan } = save(new Server([row('m', [1])]), {}, { m: 750 });
    expect(plan).toMatchObject({ kind: 'shifts', calls: [{ breakStartMinute: 750 }] });
  });

  it('clinic hours on every open day clears the week; a closed day does not stand in the way', () => {
    const server = new Server([row('m', [1, 2, 3, 4, 5, 6])]);
    const { plan } = save(server, { 1: CLINIC, 2: CLINIC, 3: CLINIC, 4: CLINIC, 5: CLINIC, 6: CLINIC });
    expect(plan).toEqual({ kind: 'clinic' });
  });

  it('someone on clinic hours given a shift on every open day stays on the shift, not Custom', () => {
    const server = new Server([]);
    const days = Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [d, on('m')]));
    expect(save(server, days).plan).toMatchObject({ kind: 'shifts', calls: [{ shiftTemplateId: 'm', replacesId: null }] });
  });

  it('a shift mixed with Custom or clinic hours is one custom row that remembers the shift days', () => {
    const server = new Server([row('m', [1, 2])]);
    const { plan } = save(server, { 6: custom([600, 780]) });
    expect(plan).toEqual({
      kind: 'custom',
      hours: { '1': [[540, 780], [840, 1020]], '2': [[540, 780], [840, 1020]], '6': [[600, 780]] },
      dayShifts: { '1': { templateId: 'm', breakStartMinute: null }, '2': { templateId: 'm', breakStartMinute: null } },
    });
  });

  it('Custom alone keeps every break and has no shift days; a week off is no working days, not clinic hours', () => {
    const own = custom([540, 660], [675, 780], [840, 1020]);
    expect(save(new Server([]), { 1: own, 2: OFF, 3: OFF, 4: OFF, 5: OFF, 6: OFF }).plan).toEqual({ kind: 'custom', dayShifts: {}, hours: { '1': own.kind === 'custom' ? own.spans : [] } });
    expect(save(new Server([row('m', [1])]), { 1: OFF }).plan).toEqual({ kind: 'custom', dayShifts: {}, hours: {} });
  });

  it('an inactive type is left alone when untouched, and its other days stay on it when one of them changes', () => {
    expect(save(new Server([row('old', [1, 2]), row('m', [3])]), { 4: on('m') }).plan).toMatchObject({ kind: 'shifts', calls: [{ shiftTemplateId: 'm' }] });
    expect(save(new Server([row('old', [1, 2])]), { 2: OFF }).plan).toMatchObject({ kind: 'custom', hours: { '1': [[600, 900]] }, dayShifts: { '1': { templateId: 'old' } } });
  });

  it('whatever is tapped is what comes out, over many weeks', () => {
    let seed = 7;
    const rnd = (k: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % k;
    };
    const values: DayValue[] = [on('m'), on('e'), on('s'), OFF, OFF, custom([600, 780]), CLINIC];
    for (let i = 0; i < 4000; i++) {
      const byType = new Map<string, number[]>();
      for (const d of [0, 1, 2, 3, 4, 5, 6]) {
        const t = ['m', 'e', 's', 'old', null][rnd(5)];
        if (t) byType.set(t + (rnd(6) === 0 ? '2' : ''), [...(byType.get(t) ?? []), d]);
      }
      const rows = [...byType].map(([t, d]) => row(t.replace('2', ''), d, t === 'm' && rnd(3) === 0 ? 750 : null));
      const server = new Server(rnd(8) === 0 ? [] : rows);
      const picks = rnd(4) === 0 ? values : values.slice(0, 5);
      const picked = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].filter(() => rnd(2) === 0).map((d) => [d, picks[rnd(picks.length)]]));
      const before = server.week();
      const { plan, wanted } = save(server, picked);
      if (plan.kind === 'none') expect(before).toEqual({ ...before, ...picked });
      const drop = (h: unknown) => (h ? Object.fromEntries(Object.entries(h as Record<string, Span[]>).filter(([, v]) => v.length > 0)) : null);
      expect(drop(server.hours), JSON.stringify({ before, picked, plan })).toEqual(wanted === null ? null : drop(wanted));
    }
  });
});

describe('a mixed week', () => {
  const mixed = (hours: WorkingHours, dayShifts: DayShifts | null) => {
    const server = new Server([]);
    server.custom(hours, dayShifts);
    return server;
  };
  it('its shift days follow the type, lunch included; a Custom day with the same times as a type stays Custom', () => {
    const server = mixed({ '1': [[540, 720], [780, 1020]], '2': [[540, 780], [840, 1020]] } as WorkingHours, { '1': { templateId: 'm', breakStartMinute: 720 } });
    expect(server.week()).toMatchObject({ 1: on('m'), 2: custom([540, 780], [840, 1020]) });
    expect(lunchesOf('a', server.rows)).toEqual({ m: 720 });
    expect(onlyNamedByTimes('a', server.week(), server.rows)).toBe(false);
    const edited = { ...M, startMinute: 480, endMinute: 960 };
    expect(hoursAfterTypeEdit({ therapistId: 'a', approved: server.rows, templates: ctx.templates, edited })).toEqual({ '1': [[480, 720], [780, 960]], '2': [[540, 780], [840, 1020]] });
  });

  it('a lunch that would now start or end the shift goes back to the type\'s own', () => {
    const server = mixed({ '1': [[540, 720], [780, 1020]] } as WorkingHours, { '1': { templateId: 'm', breakStartMinute: 720 } });
    expect(hoursAfterTypeEdit({ therapistId: 'a', approved: server.rows, templates: ctx.templates, edited: { ...M, startMinute: 720 } })).toEqual({ '1': [[720, 780], [840, 1020]] });
  });

  it('one saved as times alone is named by its times, says it does not follow, and follows from its next save', () => {
    const server = mixed({ '1': [[540, 780], [840, 1020]], '6': [[600, 780]] } as WorkingHours, null);
    expect(server.week()).toMatchObject({ 1: on('m'), 6: custom([600, 780]) });
    expect(onlyNamedByTimes('a', server.week(), server.rows)).toBe(true);
    expect(save(server, { 5: custom([600, 780]) }).plan).toMatchObject({ dayShifts: { '1': { templateId: 'm' } } });
    expect(onlyNamedByTimes('a', server.week(), server.rows)).toBe(false);
  });

  it('a request keeps its shift days, whatever the times it was sent with', () => {
    const asked = weekOfRequest({ ...row('x', []), shiftTemplateId: null, weekdays: null, customHours: { '1': [[1, 2]], '3': [[600, 780]] } as WorkingHours, dayShifts: { '1': { templateId: 'e', breakStartMinute: null } }, status: 'pending' }, new Server([]).week(), [], ctx)!;
    expect(asked).toMatchObject({ timesOnly: false, week: { 1: on('e'), 2: OFF, 3: custom([600, 780]) } });
  });

  it('reads back exactly as it was set: shift, Custom, clinic hours and off', () => {
    const server = new Server([row('m', [1, 2, 3])]);
    save(server, { 3: on('e'), 4: custom([600, 780]), 5: CLINIC });
    expect(server.rows[0].shiftTemplateId).toBeNull();
    expect(server.week()).toMatchObject({ 1: on('m'), 2: on('m'), 3: on('e'), 4: custom([600, 780]), 5: CLINIC, 6: OFF });
    // Opening it and changing nothing saves nothing; one more day changes only that day.
    expect(save(server, {}).plan).toEqual({ kind: 'none' });
    save(server, { 6: custom([900, 1000]) });
    expect(server.week()).toMatchObject({ 1: on('m'), 3: on('e'), 4: custom([600, 780]), 5: CLINIC, 6: custom([900, 1000]) });
  });

  it('goes back to real shift rows once only shift types and days off are left', () => {
    const server = new Server([row('m', [1, 2])]);
    save(server, { 6: custom([600, 780]) });
    expect(save(server, { 6: OFF }).plan).toMatchObject({ kind: 'shifts', calls: [{ shiftTemplateId: 'm', weekdays: [1, 2] }] });
  });

  it('a week of the clinic\'s own times typed by hand stays Custom, as it does not follow the clinic', () => {
    const week = weekOfTherapist({ id: 'a', workingHours: Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [d, [[540, 1260]]])) as WorkingHours }, [], ctx);
    expect(week[1]).toEqual(custom([540, 1260]));
  });

  it('clinic hours with one day off still says clinic hours on the others', () => {
    const server = new Server([]);
    save(server, { 6: OFF });
    expect(server.week()).toMatchObject({ 1: CLINIC, 5: CLINIC, 6: OFF });
  });
});

describe('requests', () => {
  const ask = (rows: TherapistShiftAssignment[], picked: Partial<Record<number, DayValue>>) => {
    const server = new Server(rows);
    const before = server.week();
    return { before, server, plan: planRequest({ therapistId: 'a', before, after: { ...before, ...picked } as Week, lunches: lunchesOf('a', rows), approved: rows, ctx }) };
  };

  it('a day off is asked as the same shift on the other days, with the lunch they moved', () => {
    expect(ask([row('m', [1, 2, 6], 750)], { 6: OFF }).plan).toEqual({ kind: 'shift', shiftTemplateId: 'm', weekdays: [1, 2], breakStartMinute: 750 });
  });

  it('a second shift on new days leaves the first as it is', () => {
    expect(ask([row('m', [1, 2])], { 5: on('e') }).plan).toMatchObject({ kind: 'shift', shiftTemplateId: 'e', weekdays: [5] });
  });

  it('a change touching two shifts goes as a week that names its shift days, and clinic hours as none', () => {
    expect(ask([row('m', [1, 2]), row('e', [4, 5])], { 1: OFF, 4: OFF }).plan).toMatchObject({ kind: 'hours', dayShifts: { '2': { templateId: 'm' }, '5': { templateId: 'e' } }, hours: { '2': [[540, 780], [840, 1020]], '5': [[750, 1020], [1050, 1260]] } });
    expect(ask([row('m', [1])], { 1: CLINIC, 2: CLINIC, 3: CLINIC, 4: CLINIC, 5: CLINIC, 6: CLINIC }).plan).toEqual({ kind: 'hours', hours: null });
    expect(ask([row('m', [1])], {}).plan).toEqual({ kind: 'none' });
  });

  it('Approvals reads the week back: a shift request, and times that keep the name of a day that does not change', () => {
    const rows = [row('m', [1, 2, 6]), row('e', [4])];
    const { before } = ask(rows, {});
    const asked = weekOfRequest({ ...row('m', [1, 2]), status: 'pending' } as TherapistShiftAssignment, before, rows, ctx)!;
    expect(asked.timesOnly).toBe(false);
    expect(asked.week).toMatchObject({ 1: on('m'), 4: on('e'), 6: OFF });
    expect(changeLines({ week: before }, asked, ctx)).toEqual(['Sat: Morning 9–1 & 2–5 to off']);

    const hours = { '1': [[540, 780], [840, 1020]], '2': [[600, 780]] } as WorkingHours;
    const times = weekOfRequest({ ...row('m', []), shiftTemplateId: null, weekdays: null, customHours: hours, status: 'pending' } as TherapistShiftAssignment, before, rows, ctx)!;
    expect(times.timesOnly).toBe(true);
    expect(times.week).toMatchObject({ 1: on('m'), 2: custom([600, 780]), 4: OFF, 6: OFF });
    expect(weekOfRequest({ ...row('gone', [1]), status: 'pending' } as TherapistShiftAssignment, before, rows, ctx)).toBeNull();
  });
});

describe('support staff', () => {
  it('reads and writes a value a day; clinic hours are stored as nothing', () => {
    const schedule = { mon: { kind: 'template', templateId: 'm' }, tue: { kind: 'custom', startMinute: 420, endMinute: 600 }, sat: { kind: 'off' } } as const;
    const week = weekOfStaff(schedule, ctx);
    expect(week).toMatchObject({ 1: on('m'), 2: custom([420, 600]), 3: CLINIC, 6: OFF });
    expect(weekToStaffSchedule(week)).toEqual(schedule);
  });
  it('a deleted type falls back to clinic hours, and Custom with a break is kept as start to end', () => {
    expect(weekOfStaff({ mon: { kind: 'template', templateId: 'gone' } }, ctx)[1]).toEqual(CLINIC);
    expect(weekToStaffSchedule({ ...weekOfStaff({}, ctx), 1: custom([540, 780], [840, 1020]) })).toEqual({ mon: { kind: 'custom', startMinute: 540, endMinute: 1020 } });
  });
});

describe('words and codes', () => {
  it('days with the same change are said together, and the same times under another name are not a change', () => {
    const before = weekOfTherapist({ id: 'a', workingHours: {} as WorkingHours }, [row('m', [1, 2, 3])], ctx);
    expect(changeLines({ week: before }, { week: { ...before, 1: on('e'), 2: on('e'), 5: on('m') } }, ctx)).toEqual(['Mon, Tue: Morning 9–1 & 2–5 to Evening 12:30–5 & 5:30–9', 'Fri: off to Morning 9–1 & 2–5']);
    expect(changeLines({ week: before }, { week: { ...before, 1: custom([540, 780], [840, 1020]) } }, ctx)).toEqual([]);
  });

  it('gives each shift type its own short code, the same in any order', () => {
    const names = ['Morning', 'Evening', 'Half day AM', 'Half day PM', 'Mid', '夜'].map((name, i) => ({ id: String(i), name }));
    const code = templateCodes(names);
    const codes = names.map((t) => code(t.id));
    expect(new Set(codes).size).toBe(names.length);
    expect(codes[1]).toBe('E');
    expect(codes.slice(2, 4)).toEqual(['HA', 'HP']);
    expect(names.map((t) => templateCodes([...names].reverse())(t.id))).toEqual(codes);
    const same = Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, name: 'A' }));
    expect(new Set(same.map((t) => templateCodes(same)(t.id))).size).toBe(12);
  });

  it('does not count hours on a day the clinic is closed', () => {
    const week = weekOfTherapist({ id: 'a', workingHours: {} as WorkingHours }, [row('m', [1, 0])], ctx);
    expect(weekHours(week, ctx)).toBe(7);
  });

  it('finds the part of the clinic day nobody covers', () => {
    const lunchClinic = { ...clinic, operatingHours: { '1': [[540, 780], [960, 1200]] } } as unknown as Clinic;
    expect(uncoveredTimes(1, [[750, 1260]], lunchClinic)).toEqual([[540, 750]]);
    expect(uncoveredTimes(1, [[540, 700], [600, 1000]], lunchClinic)).toEqual([[1000, 1200]]);
    expect(uncoveredTimes(1, [], lunchClinic)).toEqual([[540, 780], [960, 1200]]);
    expect(uncoveredTimes(0, [], lunchClinic)).toEqual([]);
  });
});
