import type { Clinic, DayShifts, ShiftTemplate, Therapist, TherapistShiftAssignment, WorkingHours } from '@/domain/types';
import { WEEKDAY_NUM_TO_STAFF_KEY, type StaffDayShift, type StaffShiftSchedule } from '@/domain/clinicStaff';
import { WEEKDAY_ORDER, clinicSessionsOn, formatCompactRange, formatDayRanges, sortWeekdays } from './shiftUtils';

/**
 * Someone's usual week as the Shifts screens show and change it: one value a weekday. Pure, so the rules that turn a
 * tapped week into what is saved are tested without a screen.
 *
 * A therapist is on shift types (a row per type with its days), on Custom (one row holding the whole week's times) or on
 * clinic hours (no row, `workingHours` null). The three rows do not mix, so a week that mixes shift types with Custom or
 * clinic hours is one custom row that also remembers which days are on which type (`dayShifts`): the server keeps those
 * days on the type's times. A custom row without it (saved earlier, or by an older copy of the app) is only times: its days
 * are named by them, and do not follow a type.
 * Support staff store a value per day, so theirs mix freely (a Custom day is one start and end, no break).
 */
export type Span = [number, number];
export type DayValue =
  | { kind: 'shift'; templateId: string }
  | { kind: 'custom'; spans: Span[] }
  | { kind: 'clinic' }
  | { kind: 'off' };
/** Weekday number (0 = Sunday) to its value. Every weekday is present. */
export type Week = Record<number, DayValue>;
/** Lunch start by shift type, where it was moved from the type's own (null = the type's own). */
export type Lunches = Record<string, number | null>;

type ClinicHours = Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays'> & Partial<Pick<Clinic, 'operatingHours'>>;

/** What everything here needs to know about the clinic. */
export interface WeekContext {
  templates: readonly ShiftTemplate[];
  clinic: ClinicHours;
}

export const OFF: DayValue = { kind: 'off' };
export const CLINIC: DayValue = { kind: 'clinic' };

const buildWeek = (at: (day: number) => DayValue): Week => Object.fromEntries(WEEKDAY_ORDER.map((d) => [d, at(d)]));

export const isClosed = (day: number, clinic: ClinicHours) => (clinic.closedWeekdays ?? []).includes(day);

/** The approved rows of one therapist that put them on a shift type. */
const shiftRows = (approved: readonly TherapistShiftAssignment[], therapistId: string) =>
  approved.filter((a) => a.therapistId === therapistId && a.status === 'approved' && a.shiftTemplateId);

export function weekOfTherapist(
  therapist: Pick<Therapist, 'id' | 'workingHours'>,
  approved: readonly TherapistShiftAssignment[],
  ctx: WeekContext
): Week {
  const { templates } = ctx;
  const rows = shiftRows(approved, therapist.id);
  const hours = therapist.workingHours as Record<string, Span[]> | null | undefined;
  if (hours && rows.length === 0) return namedWeek(hours, ctx, customRow(approved, therapist.id)?.dayShifts);
  return buildWeek((day) => {
    const row = rows.find((a) => a.weekdays?.includes(day) && templates.some((t) => t.id === a.shiftTemplateId));
    if (row) return { kind: 'shift', templateId: row.shiftTemplateId! };
    if (!hours) return rows.length > 0 ? OFF : CLINIC;
    const spans = hours[String(day)] ?? [];
    return spans.length > 0 ? { kind: 'custom', spans } : OFF;
  });
}

const customRow = (approved: readonly TherapistShiftAssignment[], therapistId: string) =>
  approved.find((a) => a.therapistId === therapistId && a.status === 'approved' && a.customHours);

/**
 * A week stored as times. The days on a shift type are the ones the row remembers; where it remembers none, each day is
 * named by what its times are: an active shift type's, else the clinic's own, else Custom.
 */
function namedWeek(hours: Record<string, Span[]>, ctx: WeekContext, dayShifts?: DayShifts | null): Week {
  const at = (day: number) => hours[String(day)] ?? [];
  const isClinic = (day: number) => at(day).length > 0 && sameSpans(at(day), clinicSessionsOn(ctx.clinic, day));
  // Every open day the same as the clinic's: said as Custom, or it would look like someone who follows the clinic.
  const allClinic = WEEKDAY_ORDER.every((d) => isClosed(d, ctx.clinic) || isClinic(d));
  return buildWeek((day) => {
    const spans = at(day);
    if (spans.length === 0) return OFF;
    const kept = dayShifts?.[String(day)]?.templateId;
    if (kept && ctx.templates.some((t) => t.id === kept)) return { kind: 'shift', templateId: kept };
    const type = !dayShifts && ctx.templates.find((t) => t.active && sameSpans(daySpans({ kind: 'shift', templateId: t.id }, day, ctx), spans));
    if (type) return { kind: 'shift', templateId: type.id };
    return isClinic(day) && !allClinic ? CLINIC : { kind: 'custom', spans };
  });
}

/** Only times are stored, so days that carry a shift type's name do not follow that type until the week is saved again (`follow`). */
export const onlyNamedByTimes = (therapistId: string, week: Week, approved: readonly TherapistShiftAssignment[]) =>
  shiftRows(approved, therapistId).length === 0 && !customRow(approved, therapistId)?.dayShifts && usesType(week);

/** The days of a week that are on a shift type, as a custom row remembers them. */
export function dayShiftsOf(week: Week, lunches: Lunches = {}): DayShifts {
  const out: DayShifts = {};
  for (const d of WEEKDAY_ORDER) {
    const v = week[d];
    if (v.kind === 'shift') out[String(d)] = { templateId: v.templateId, breakStartMinute: lunches[v.templateId] ?? null };
  }
  return out;
}

const lunchesIn = (dayShifts: DayShifts | null | undefined): Lunches =>
  Object.fromEntries(Object.values(dayShifts ?? {}).map((s) => [s.templateId, s.breakStartMinute ?? null]));

export function weekOfStaff(schedule: StaffShiftSchedule | null | undefined, { templates }: WeekContext): Week {
  return buildWeek((day) => {
    const entry = schedule?.[WEEKDAY_NUM_TO_STAFF_KEY[day]];
    if (!entry) return CLINIC;
    if (entry.kind === 'off') return OFF;
    if (entry.kind === 'custom') return { kind: 'custom', spans: [[entry.startMinute, entry.endMinute]] };
    // A type that was deleted falls back to clinic hours, as everywhere else that reads the schedule.
    return templates.some((t) => t.id === entry.templateId) ? { kind: 'shift', templateId: entry.templateId } : CLINIC;
  });
}

/** Moved lunches of the types a therapist is on. */
export function lunchesOf(therapistId: string, approved: readonly TherapistShiftAssignment[]): Lunches {
  const rows = shiftRows(approved, therapistId);
  if (rows.length === 0) return lunchesIn(customRow(approved, therapistId)?.dayShifts);
  return Object.fromEntries(rows.map((a) => [a.shiftTemplateId!, a.breakStartMinute ?? null]));
}

/** Is a lunch starting then inside the shift, with work before and after it? */
export const lunchFits = (t: Pick<ShiftTemplate, 'startMinute' | 'endMinute' | 'breakDurationMinutes'>, start: number) =>
  start > t.startMinute && start + t.breakDurationMinutes < t.endMinute;

/** The working times of a day, earliest first; empty for off and closed. */
export function daySpans(value: DayValue, day: number, ctx: WeekContext, lunches: Lunches = {}): Span[] {
  if (value.kind === 'off') return [];
  if (value.kind === 'clinic') return clinicSessionsOn(ctx.clinic, day);
  if (value.kind === 'custom') return value.spans;
  const t = ctx.templates.find((x) => x.id === value.templateId);
  if (!t) return [];
  const lunch = lunches[t.id] ?? t.defaultBreakStartMinute ?? null;
  return t.breakDurationMinutes > 0 && lunch !== null
    ? [[t.startMinute, lunch] as Span, [lunch + t.breakDurationMinutes, t.endMinute] as Span].filter(([a, b]) => b > a)
    : [[t.startMinute, t.endMinute]];
}

const minutes = (spans: readonly Span[]) => spans.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);

/** Working minutes of a day. A break with no set time still counts as a break. */
export function dayMinutes(value: DayValue, day: number, ctx: WeekContext): number {
  if (value.kind === 'shift') {
    const t = ctx.templates.find((x) => x.id === value.templateId);
    return t ? Math.max(0, t.endMinute - t.startMinute - t.breakDurationMinutes) : 0;
  }
  return minutes(daySpans(value, day, ctx));
}

/** Hours a week, to one decimal. A day the clinic is closed is not counted: nobody can be booked on it. */
export function weekHours(week: Week, ctx: WeekContext): number {
  const total = WEEKDAY_ORDER.reduce<number>((sum, d) => sum + (isClosed(d, ctx.clinic) ? 0 : dayMinutes(week[d], d, ctx)), 0);
  return Math.round(total / 6) / 10;
}

export const sameSpans = (a: readonly Span[], b: readonly Span[]) => JSON.stringify(a) === JSON.stringify(b);

export function sameValue(a: DayValue, b: DayValue): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'shift') return a.templateId === (b as typeof a).templateId;
  if (a.kind === 'custom') return sameSpans(a.spans, (b as typeof a).spans);
  return true;
}

export const sameWeek = (a: Week, b: Week) => WEEKDAY_ORDER.every((d) => sameValue(a[d], b[d]));

/** "9–1 & 2–5" */
export const spansText = (spans: readonly Span[]) => spans.map(([a, b]) => formatCompactRange(a, b)).join(' & ');

/** "Morning", "Custom", "Clinic hours", "Off", "Closed" */
export function valueName(value: DayValue, day: number, ctx: WeekContext): string {
  if (value.kind === 'shift') return ctx.templates.find((t) => t.id === value.templateId)?.name ?? 'Shift';
  if (value.kind === 'custom') return 'Custom';
  if (value.kind === 'clinic') return isClosed(day, ctx.clinic) ? 'Closed' : 'Clinic hours';
  return isClosed(day, ctx.clinic) ? 'Closed' : 'Off';
}

/** "Morning 9–1 & 2–5", or just "off" / "closed". */
export function valueText(value: DayValue, day: number, ctx: WeekContext, lunches: Lunches = {}): string {
  const spans = daySpans(value, day, ctx, lunches);
  const name = valueName(value, day, ctx);
  return spans.length > 0 ? `${name} ${spansText(spans)}` : name.toLowerCase();
}

/** What changes between two weeks, in words, days with the same change together: "Sat: Morning 9–1 & 2–5 to off". */
export function changeLines(
  before: { week: Week; lunches?: Lunches },
  after: { week: Week; lunches?: Lunches },
  ctx: WeekContext
): string[] {
  const groups = new Map<string, number[]>();
  for (const d of WEEKDAY_ORDER) {
    const was = daySpans(before.week[d], d, ctx, before.lunches);
    const then = daySpans(after.week[d], d, ctx, after.lunches);
    // The same times under another name change nothing for anyone booked.
    if (sameSpans(was, then) && (was.length === 0 || before.week[d].kind !== 'shift' || after.week[d].kind !== 'shift' || sameValue(before.week[d], after.week[d]))) continue;
    const text = `${valueText(before.week[d], d, ctx, before.lunches)} to ${valueText(after.week[d], d, ctx, after.lunches)}`;
    groups.set(text, [...(groups.get(text) ?? []), d]);
  }
  return [...groups].map(([text, days]) => `${formatDayRanges(days)}: ${text}`);
}

/** The hours a week comes to, as stored on the therapist: null when every open day follows the clinic. */
export function weekToHours(week: Week, ctx: WeekContext, lunches: Lunches = {}): WorkingHours | null {
  if (followsClinic(week, ctx)) return null;
  const hours: Record<string, Span[]> = {};
  for (const d of WEEKDAY_ORDER) {
    const spans = daySpans(week[d], d, ctx, lunches);
    if (spans.length > 0) hours[String(d)] = spans.map(([a, b]) => [a, b]);
  }
  return hours as WorkingHours;
}

/** Every open day on clinic hours (a closed day left as it is does not matter). */
export const followsClinic = (week: Week, { clinic }: WeekContext) =>
  WEEKDAY_ORDER.every((d) => week[d].kind === 'clinic' || (isClosed(d, clinic) && week[d].kind === 'off')) &&
  WEEKDAY_ORDER.some((d) => week[d].kind === 'clinic');

/** The days on each shift type, Monday first. */
function daysByType(week: Week): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const d of WEEKDAY_ORDER) {
    const v = week[d];
    if (v.kind === 'shift') out.set(v.templateId, [...(out.get(v.templateId) ?? []), d]);
  }
  return out;
}

/** A week of shift types and days off only: what shift rows can hold. */
const onlyShifts = (week: Week, ctx: WeekContext) =>
  WEEKDAY_ORDER.every((d) => week[d].kind === 'shift' || week[d].kind === 'off' || (week[d].kind === 'clinic' && isClosed(d, ctx.clinic)));

export interface ShiftCall {
  shiftTemplateId: string;
  weekdays: number[];
  breakStartMinute: number | null;
  replacesId: string | null;
}

export type TherapistPlan =
  | { kind: 'none' }
  | { kind: 'clinic' }
  | { kind: 'custom'; hours: WorkingHours; dayShifts: DayShifts }
  | { kind: 'shifts'; calls: ShiftCall[] };

const usesType = (week: Week) => WEEKDAY_ORDER.some((d) => week[d].kind === 'shift');

/**
 * How to save a therapist's week. Shift types go one call a type that changed (`assign_shift` replaces one row a call and
 * trims the others where days overlap), so a type nobody touched keeps its row. A row whose days are left out has to be
 * named as replaced, or the day would stay on; with more such rows than calls, the last call is repeated for each.
 */
export function planTherapistSave(input: {
  therapistId: string;
  before: Week;
  after: Week;
  lunches: Lunches;
  approved: readonly TherapistShiftAssignment[];
  ctx: WeekContext;
  /** Save it even as it is: a week named only by its times starts to follow its shift types. */
  follow?: boolean;
}): TherapistPlan {
  const { therapistId, before, after, lunches, approved, ctx, follow = false } = input;
  const rows = shiftRows(approved, therapistId);
  const lunchOf = (id: string) => lunches[id] ?? null;
  const wanted = daysByType(after);
  const rowsOf = (id: string) => rows.filter((a) => a.shiftTemplateId === id);
  const typeChanged = (id: string) => {
    const mine = rowsOf(id);
    const held = sortWeekdays([...new Set(mine.flatMap((a) => a.weekdays ?? []))]);
    return mine.length === 0 || held.join() !== wanted.get(id)!.join() || mine.some((a) => (a.breakStartMinute ?? null) !== lunchOf(id));
  };
  /** A type that only loses days to other types: saving those trims it, so it needs no call of its own. */
  const onlyTrimmed = (id: string) => {
    const mine = rowsOf(id);
    const held = new Set(mine.flatMap((a) => a.weekdays ?? []));
    return (
      mine.length > 0 &&
      wanted.get(id)!.every((d) => held.has(d)) &&
      [...held].every((d) => after[d].kind === 'shift') &&
      mine.every((a) => (a.breakStartMinute ?? null) === lunchOf(id)) &&
      ctx.templates.some((t) => t.id === id && t.active)
    );
  };
  const changed = [...wanted.keys()].filter((id) => typeChanged(id) && !onlyTrimmed(id));
  // A custom row's days on a type are not a change by themselves; a lunch moved here is.
  const heldLunches = lunchesOf(therapistId, approved);
  const asIs = rows.length > 0 ? changed.length === 0 : [...wanted.keys()].every((id) => lunchOf(id) === (heldLunches[id] ?? null));
  if (sameWeek(before, after) && asIs && !follow) return { kind: 'none' };
  if (followsClinic(after, ctx)) return { kind: 'clinic' };

  const custom = (): TherapistPlan => ({ kind: 'custom', hours: weekToHours(after, ctx, lunches) ?? {}, dayShifts: dayShiftsOf(after, lunches) });
  if (wanted.size === 0 || !onlyShifts(after, ctx)) return custom();

  const active = (id: string) => ctx.templates.some((t) => t.id === id && t.active);
  const gone = rows.filter((a) => !wanted.has(a.shiftTemplateId!));
  let targets = changed;
  if (targets.length === 0) {
    // Only a type went away. Saving another one again carries that; the server skips an inactive type.
    if (gone.length === 0) return { kind: 'none' };
    targets = [...wanted.keys()].filter(active).slice(0, 1);
  }
  if (targets.length === 0 || !targets.every(active)) return custom();

  const covered = new Set(targets.flatMap((id) => wanted.get(id)!));
  const leavesDays = (a: TherapistShiftAssignment) => (a.weekdays ?? []).some((d) => !covered.has(d));
  const old = [...rows.filter((a) => targets.includes(a.shiftTemplateId!)), ...gone];
  // Rows with a day left out must be named; one whose days are all taken again goes by itself.
  const must = old.filter(leavesDays);
  const take = (list: TherapistShiftAssignment[], at: number) => (at >= 0 ? list.splice(at, 1)[0].id : null);
  const calls: ShiftCall[] = targets.map((id) => ({ shiftTemplateId: id, weekdays: wanted.get(id)!, breakStartMinute: lunchOf(id), replacesId: take(must, must.findIndex((a) => a.shiftTemplateId === id)) }));
  for (const call of calls) call.replacesId ??= must.shift()?.id ?? rowsOf(call.shiftTemplateId)[0]?.id ?? gone[0]?.id ?? null;
  for (const row of must) calls.push({ ...calls[calls.length - 1], replacesId: row.id });
  return { kind: 'shifts', calls };
}

export type RequestPlan =
  | { kind: 'none' }
  | { kind: 'shift'; shiftTemplateId: string; weekdays: number[]; breakStartMinute: number | null }
  | { kind: 'hours'; hours: WorkingHours | null; dayShifts?: DayShifts };

/**
 * How a therapist asks for a week. A request holds one shift type and its days (approving it replaces that type and leaves
 * the others on their own days) or a whole week of times, so a change touching two types is sent as times.
 */
export function planRequest(input: { therapistId: string; before: Week; after: Week; lunches: Lunches; approved: readonly TherapistShiftAssignment[]; ctx: WeekContext }): RequestPlan {
  const { before, after, lunches, approved, therapistId, ctx } = input;
  if (sameWeek(before, after)) return { kind: 'none' };
  if (followsClinic(after, ctx)) return { kind: 'hours', hours: null };
  if (onlyShifts(after, ctx)) {
    for (const [id, weekdays] of daysByType(after)) {
      if (!ctx.templates.some((t) => t.id === id && t.active)) continue;
      if (sameWeek(weekAfterShift({ therapistId, before, approved, templateId: id, weekdays, ctx }), openDaysOnly(after, ctx))) {
        return { kind: 'shift', shiftTemplateId: id, weekdays, breakStartMinute: lunches[id] ?? null };
      }
    }
  }
  return { kind: 'hours', hours: weekToHours(after, ctx, lunches) ?? {}, dayShifts: dayShiftsOf(after, lunches) };
}

/** A closed day left on "clinic" reads the same as off once anything else is set. */
const openDaysOnly = (week: Week, ctx: WeekContext): Week =>
  buildWeek((d) => (week[d].kind === 'clinic' && isClosed(d, ctx.clinic) ? OFF : week[d]));

/** The week once one shift type is approved on some days: that type replaced, other types kept where they do not overlap. */
function weekAfterShift(input: { therapistId: string; before: Week; approved: readonly TherapistShiftAssignment[]; templateId: string; weekdays: readonly number[]; ctx: WeekContext }): Week {
  const { therapistId, before, approved, templateId, weekdays } = input;
  // Custom and clinic hours are replaced whole: the shift starts from nothing.
  const onShifts = shiftRows(approved, therapistId).length > 0;
  return buildWeek((d) => {
    if (weekdays.includes(d)) return { kind: 'shift', templateId };
    const v = before[d];
    return onShifts && v.kind === 'shift' && v.templateId !== templateId ? v : OFF;
  });
}

/**
 * The week a waiting request asks for. `timesOnly`: it was sent by an older copy of the app as times alone, so approving it
 * takes someone off their shift types; a day whose times do not change keeps the name it has now.
 */
export function weekOfRequest(
  request: TherapistShiftAssignment,
  before: Week,
  approved: readonly TherapistShiftAssignment[],
  ctx: WeekContext
): { week: Week; lunches: Lunches; timesOnly: boolean } | null {
  const held = lunchesOf(request.therapistId, approved);
  if (request.shiftTemplateId) {
    if (!ctx.templates.some((t) => t.id === request.shiftTemplateId)) return null;
    const week = weekAfterShift({ therapistId: request.therapistId, before, approved, templateId: request.shiftTemplateId, weekdays: request.weekdays ?? [], ctx });
    return { week, lunches: { ...held, [request.shiftTemplateId]: request.breakStartMinute ?? null }, timesOnly: false };
  }
  const hours = request.customHours as Record<string, Span[]> | null;
  if (!hours) return { week: buildWeek(() => CLINIC), lunches: {}, timesOnly: false };
  if (request.dayShifts) return { week: namedWeek(hours, ctx, request.dayShifts), lunches: lunchesIn(request.dayShifts), timesOnly: false };
  const named = namedWeek(hours, ctx);
  const week = buildWeek((d) => {
    const spans = hours[String(d)] ?? [];
    if (spans.length === 0 || named[d].kind !== 'custom') return named[d];
    return before[d].kind === 'shift' && sameSpans(daySpans(before[d], d, ctx, held), spans) ? before[d] : { kind: 'custom', spans };
  });
  return { week, lunches: held, timesOnly: usesType(week) };
}

/** Support staff: what is stored for each day. Clinic hours are stored as nothing. */
export function weekToStaffSchedule(week: Week): StaffShiftSchedule {
  const out: StaffShiftSchedule = {};
  for (const d of WEEKDAY_ORDER) {
    const v = week[d];
    const entry: StaffDayShift | null =
      v.kind === 'off'
        ? { kind: 'off' }
        : v.kind === 'shift'
          ? { kind: 'template', templateId: v.templateId }
          : v.kind === 'custom' && v.spans.length > 0
            ? { kind: 'custom', startMinute: v.spans[0][0], endMinute: v.spans[v.spans.length - 1][1] }
            : null;
    if (entry) out[WEEKDAY_NUM_TO_STAFF_KEY[d]] = entry;
  }
  return out;
}

/**
 * A short code for each shift type, for a seven-day strip: the first letter, or more of the name where two types share it
 * ("Half day AM" and "Half day PM" are HA and HP). The same on every screen, whatever order the list is in.
 */
export function templateCodes(templates: readonly Pick<ShiftTemplate, 'id' | 'name'>[]): (id: string) => string {
  const sorted = [...templates].sort((a, b) => (a.id < b.id ? -1 : 1));
  const choices = (name: string) => {
    const words = name.trim().toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (words.length === 0) return ['?'];
    const first = words[0];
    const last = words[words.length - 1];
    return [first[0], ...(words.length > 1 ? [first[0] + last[0]] : []), first.slice(0, 2), ...[...first.slice(1)].map((c) => first[0] + c)];
  };
  const codes = new Map<string, string>();
  const shared = (code: string, id: string) => sorted.some((t) => t.id !== id && choices(t.name)[0] === code);
  const taken = new Set<string>();
  for (const t of sorted) {
    const options = choices(t.name).filter((c, i) => !taken.has(c) && !(i === 0 && shared(c, t.id)));
    let code = options[0];
    for (let n = 1; !code; n++) if (!taken.has(`${choices(t.name)[0]}${n}`)) code = `${choices(t.name)[0]}${n}`;
    taken.add(code);
    codes.set(t.id, code);
  }
  return (id) => codes.get(id) ?? '?';
}

/** The parts of a clinic's open hours on a weekday when none of these people work, earliest first. */
export function uncoveredTimes(day: number, spans: readonly Span[], clinic: ClinicHours): Span[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  return clinicSessionsOn(clinic, day).flatMap(([start, end]) => {
    const out: Span[] = [];
    let at = start;
    for (const [a, b] of sorted) {
      if (b <= at || a >= end) continue;
      if (a > at) out.push([at, a]);
      at = Math.max(at, b);
    }
    if (at < end) out.push([at, end]);
    return out;
  });
}

