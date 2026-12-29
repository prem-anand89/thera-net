import type {
  Clinic,
  ShiftTemplate,
  Therapist,
  TherapistShiftAssignment,
  WorkingHours,
} from '@/domain/types';

/** Weekday order starting Monday, matching schedule calendar. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const WEEKDAY_META: Record<number, { short: string; full: string }> = {
  1: { short: 'Mon', full: 'Monday' },
  2: { short: 'Tue', full: 'Tuesday' },
  3: { short: 'Wed', full: 'Wednesday' },
  4: { short: 'Thu', full: 'Thursday' },
  5: { short: 'Fri', full: 'Friday' },
  6: { short: 'Sat', full: 'Saturday' },
  0: { short: 'Sun', full: 'Sunday' },
};

/** Deterministic palette for shift template chips */
// Written out in full (not built from a number) so Tailwind sees every class name.
export const SHIFT_PALETTES = [
  { bg: 'bg-[var(--shift-1-bg)]', text: 'text-[var(--shift-1-ink)]', border: 'border-[var(--shift-1-line)]' },
  { bg: 'bg-[var(--shift-2-bg)]', text: 'text-[var(--shift-2-ink)]', border: 'border-[var(--shift-2-line)]' },
  { bg: 'bg-[var(--shift-3-bg)]', text: 'text-[var(--shift-3-ink)]', border: 'border-[var(--shift-3-line)]' },
  { bg: 'bg-[var(--shift-4-bg)]', text: 'text-[var(--shift-4-ink)]', border: 'border-[var(--shift-4-line)]' },
  { bg: 'bg-[var(--shift-5-bg)]', text: 'text-[var(--shift-5-ink)]', border: 'border-[var(--shift-5-line)]' },
  { bg: 'bg-[var(--shift-6-bg)]', text: 'text-[var(--shift-6-ink)]', border: 'border-[var(--shift-6-line)]' },
  { bg: 'bg-[var(--shift-7-bg)]', text: 'text-[var(--shift-7-ink)]', border: 'border-[var(--shift-7-line)]' },
  { bg: 'bg-[var(--shift-8-bg)]', text: 'text-[var(--shift-8-ink)]', border: 'border-[var(--shift-8-line)]' },
];

export function getTemplatePalette(indexOrId: number | string) {
  let idx = 0;
  if (typeof indexOrId === 'number') {
    idx = Math.abs(indexOrId);
  } else {
    let hash = 0;
    for (let i = 0; i < indexOrId.length; i++) {
      hash = (hash << 5) - hash + indexOrId.charCodeAt(i);
      hash |= 0;
    }
    idx = Math.abs(hash);
  }
  return SHIFT_PALETTES[idx % SHIFT_PALETTES.length];
}

/** A colour for each of a clinic's shift types, by id: its own, or the next free one, so no two look alike (up to eight). */
export function templatePalettes(templates: readonly { id: string }[]): (id: string) => (typeof SHIFT_PALETTES)[number] {
  const byId = new Map<string, (typeof SHIFT_PALETTES)[number]>();
  const taken = new Set<number>();
  // In id order, so the answer is the same on every screen however its list is sorted.
  for (const { id } of [...templates].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    let i = SHIFT_PALETTES.indexOf(getTemplatePalette(id));
    if (taken.size < SHIFT_PALETTES.length) while (taken.has(i)) i = (i + 1) % SHIFT_PALETTES.length;
    taken.add(i);
    byId.set(id, SHIFT_PALETTES[i]);
  }
  return (id) => byId.get(id) ?? getTemplatePalette(id);
}

/** Formats minutes from midnight into 12-hour format: 540 -> '9:00 AM' */
export function format12h(minute: number): string {
  const h = Math.floor(minute / 60);
  const min = minute % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min.toString().padStart(2, '0')} ${period}`;
}

/** Formats a minute range into 12-hour: (540, 1020) -> '9:00 AM – 5:00 PM' */
export function formatRange12h(startMinute: number, endMinute: number): string {
  return `${format12h(startMinute)} – ${format12h(endMinute)}`;
}

/** Converts "HH:MM" 24h string to minutes from midnight */
export function timeInputToMinutes(t: string): number {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Converts minutes from midnight to "HH:MM" 24h string for input type="time" */
export function minutesToTimeInput(m: number): string {
  const h = Math.floor(m / 60).toString().padStart(2, '0');
  const min = (m % 60).toString().padStart(2, '0');
  return `${h}:${min}`;
}

/** Formats break duration e.g. 60 -> '1h break', 45 -> '45m break', 90 -> '1h 30m break' */
export function formatBreakDuration(minutes: number): string {
  if (minutes <= 0) return 'No break';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m break`;
  if (h > 0) return `${h}h break`;
  return `${m}m break`;
}

/** Formats break summary with start time if available: '1h break @ 1:00 PM' */
export function formatBreakSummary(
  breakDurationMinutes: number,
  breakStartMinute: number | null
): string {
  if (breakDurationMinutes <= 0) return 'No break';
  const dur = formatBreakDuration(breakDurationMinutes);
  if (breakStartMinute !== null) {
    return `${dur} @ ${format12h(breakStartMinute)}`;
  }
  return dur;
}

export type ShiftSummaryResult = {
  summary: string;
  isSplit: boolean;
  splitDetails?: string;
  workingMinutes: number;
};

/**
 * Formats template details. Recognizes Split Shifts when break duration >= 120 mins (2h).
 */
export function formatShiftSummary(template: ShiftTemplate): ShiftSummaryResult {
  const totalMinutes = template.endMinute - template.startMinute;
  const workingMinutes = Math.max(0, totalMinutes - template.breakDurationMinutes);
  const isSplit = template.breakDurationMinutes >= 120;

  if (isSplit && template.defaultBreakStartMinute !== null) {
    const breakStart = template.defaultBreakStartMinute;
    const breakEnd = breakStart + template.breakDurationMinutes;
    const splitDurHours = (template.breakDurationMinutes / 60).toFixed(
      template.breakDurationMinutes % 60 === 0 ? 0 : 1
    );
    const splitDetails = `Morning: ${formatRange12h(
      template.startMinute,
      breakStart
    )} & Evening: ${formatRange12h(breakEnd, template.endMinute)} (${splitDurHours}h split)`;
    return {
      summary: `${template.name} · ${splitDetails}`,
      isSplit: true,
      splitDetails,
      workingMinutes,
    };
  }

  const range = formatRange12h(template.startMinute, template.endMinute);
  const breakStr = formatBreakSummary(
    template.breakDurationMinutes,
    template.defaultBreakStartMinute
  );
  return {
    summary: `${template.name} (${range}, ${breakStr})`,
    isSplit: false,
    workingMinutes,
  };
}

/** Sorts weekday numbers according to Monday-first order [1, 2, 3, 4, 5, 6, 0] */
export function sortWeekdays(weekdays: number[]): number[] {
  const orderMap = new Map<number, number>(WEEKDAY_ORDER.map((d, i) => [d, i]));
  return [...weekdays].sort((a, b) => (orderMap.get(a) ?? 99) - (orderMap.get(b) ?? 99));
}

/** Formats a list of weekdays into sorted readable text: e.g. [3, 1] -> 'Mon/Wed' */
export function formatWeekdays(weekdays: number[]): string {
  return sortWeekdays(weekdays)
    .map((d) => WEEKDAY_META[d]?.short ?? String(d))
    .join('/');
}

/**
 * The clinic's open sessions on a weekday, as [start, end] minute pairs: that weekday's entry in
 * `operatingHours` (a clinic that closes at midday has two), else the one block `bookingStartHour`–`bookingEndHour`.
 * Empty on a closed weekday. The one place the Team screens read clinic hours, so 9–1 and 4–8 counts as 8 hours.
 */
export function clinicSessionsOn(
  clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays'> & Partial<Pick<Clinic, 'operatingHours'>>,
  weekday: number
): [number, number][] {
  if ((clinic.closedWeekdays ?? []).includes(weekday)) return [];
  const stored: unknown = (clinic.operatingHours as Record<string, unknown> | null | undefined)?.[String(weekday)];
  const sessions = Array.isArray(stored)
    ? stored
        .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
        .map(([a, b]) => [a, b] as [number, number])
        .sort((a, b) => a[0] - b[0])
    : [];
  if (sessions.length > 0) return sessions;
  return [[(clinic.bookingStartHour ?? 9) * 60, (clinic.bookingEndHour ?? 17) * 60]];
}

export type CoverageCell = {
  therapistId: string;
  weekday: number;
  type: 'template' | 'custom' | 'off' | 'clinic_default' | 'clinic_closed';
  templates: { template: ShiftTemplate; assignment: TherapistShiftAssignment }[];
  customIntervals: [number, number][] | null;
  label: string;
  tooltip: string;
  workingMinutes: number;
};

/**
 * Builds weekly coverage map for therapists across weekdays 1..6, 0.
 */
export function buildCoverage(
  therapists: Therapist[],
  assignments: TherapistShiftAssignment[],
  templates: ShiftTemplate[],
  clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays'> & Partial<Pick<Clinic, 'operatingHours'>>
): Map<string, Map<number, CoverageCell>> {
  const templateById = new Map<string, ShiftTemplate>(templates.map((t) => [t.id, t]));
  const approvedByTherapist = new Map<string, TherapistShiftAssignment[]>();

  for (const a of assignments) {
    if (a.status !== 'approved') continue;
    const list = approvedByTherapist.get(a.therapistId);
    if (list) list.push(a);
    else approvedByTherapist.set(a.therapistId, [a]);
  }

  const result = new Map<string, Map<number, CoverageCell>>();
  const closedDays = new Set(clinic.closedWeekdays ?? []);

  for (const therapist of therapists) {
    const dayMap = new Map<number, CoverageCell>();
    const therapistApproved = approvedByTherapist.get(therapist.id) ?? [];

    for (const weekday of WEEKDAY_ORDER) {
      // 1. Check for shift template assignments on this weekday
      const matchingAssignments = therapistApproved.filter(
        (a) => a.shiftTemplateId && a.weekdays?.includes(weekday)
      );

      if (matchingAssignments.length > 0) {
        const assignedList = matchingAssignments.map((a) => ({
          template: templateById.get(a.shiftTemplateId!)!,
          assignment: a,
        })).filter((x) => Boolean(x.template));

        const totalMins = assignedList.reduce((sum, item) => {
          const shiftMins = item.template.endMinute - item.template.startMinute;
          return sum + Math.max(0, shiftMins - item.template.breakDurationMinutes);
        }, 0);

        const label = assignedList.map((x) => x.template.name).join(' + ');
        const tooltip = assignedList
          .map((x) => {
            const shift = formatShiftSummary(x.template);
            return shift.isSplit && shift.splitDetails ? shift.splitDetails : shift.summary;
          })
          .join('\n');

        dayMap.set(weekday, {
          therapistId: therapist.id,
          weekday,
          type: 'template',
          templates: assignedList,
          customIntervals: null,
          label,
          tooltip,
          workingMinutes: totalMins,
        });
        continue;
      }

      // 2. Check for therapist custom working hours
      const wh = therapist.workingHours;
      const dayKey = String(weekday) as keyof WorkingHours;
      if (wh && dayKey in wh) {
        const intervals = wh[dayKey] ?? [];
        if (intervals.length === 0) {
          dayMap.set(weekday, {
            therapistId: therapist.id,
            weekday,
            type: 'off',
            templates: [],
            customIntervals: [],
            label: 'Off',
            tooltip: `${WEEKDAY_META[weekday]?.full}: Scheduled Off`,
            workingMinutes: 0,
          });
        } else {
          const mins = intervals.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
          const formatted = intervals
            .map(([s, e]) => formatRange12h(s, e))
            .join(' & ');
          const firstInterval = intervals[0];
          const lastInterval = intervals[intervals.length - 1];
          const spanLabel = formatCompactRange(firstInterval[0], lastInterval[1]);
          dayMap.set(weekday, {
            therapistId: therapist.id,
            weekday,
            type: 'custom',
            templates: [],
            customIntervals: intervals,
            label: spanLabel,
            tooltip: `Own hours: ${formatted}`,
            workingMinutes: mins,
          });
        }
        continue;
      }

      // 3. A therapist with any stored hours works only the listed days — the
      //    schedule treats a missing weekday as a day off, so the grid must too.
      if (wh && typeof wh === 'object') {
        dayMap.set(weekday, {
          therapistId: therapist.id,
          weekday,
          type: 'off',
          templates: [],
          customIntervals: [],
          label: 'Off',
          tooltip: `${WEEKDAY_META[weekday]?.full}: Not scheduled`,
          workingMinutes: 0,
        });
        continue;
      }

      // 4. No stored hours at all: clinic hours
      if (closedDays.has(weekday)) {
        dayMap.set(weekday, {
          therapistId: therapist.id,
          weekday,
          type: 'clinic_closed',
          templates: [],
          customIntervals: null,
          label: 'Closed',
          tooltip: `Clinic closed on ${WEEKDAY_META[weekday]?.full}`,
          workingMinutes: 0,
        });
      } else {
        const sessions = clinicSessionsOn(clinic, weekday);
        dayMap.set(weekday, {
          therapistId: therapist.id,
          weekday,
          type: 'clinic_default',
          templates: [],
          customIntervals: sessions,
          label: sessions.map(([a, b]) => formatCompactRange(a, b)).join(' & '),
          tooltip: `Clinic hours: ${sessions.map(([a, b]) => formatRange12h(a, b)).join(' & ')}`,
          workingMinutes: sessions.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0),
        });
      }
    }

    result.set(therapist.id, dayMap);
  }

  return result;
}

/**
 * Calculates weekly total hours and active shift days for a therapist.
 */
export function calculateWeeklyTotal(
  therapistId: string,
  coverageMap: Map<string, Map<number, CoverageCell>>
): {
  totalMinutes: number;
  totalHours: number;
  shiftsCount: number;
  isAllDefault: boolean;
  label: string;
} {
  const dayMap = coverageMap.get(therapistId);
  if (!dayMap) {
    return { totalMinutes: 0, totalHours: 0, shiftsCount: 0, isAllDefault: true, label: '0h' };
  }

  let totalMinutes = 0;
  let shiftsCount = 0;
  let defaultCount = 0;

  for (const weekday of WEEKDAY_ORDER) {
    const cell = dayMap.get(weekday);
    if (!cell) continue;
    if (cell.workingMinutes > 0) {
      totalMinutes += cell.workingMinutes;
      shiftsCount++;
    }
    if (cell.type === 'clinic_default' || cell.type === 'clinic_closed') {
      defaultCount++;
    }
  }

  const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
  const isAllDefault = defaultCount === 7;

  let label = `${totalHours}h (${shiftsCount} shift${shiftsCount === 1 ? '' : 's'})`;
  if (isAllDefault) {
    label = `Clinic default (${totalHours}h)`;
  }

  return { totalMinutes, totalHours, shiftsCount, isAllDefault, label };
}

/**
 * Calculates daily clinic coverage for a weekday across all therapists.
 */
export function calculateDailyCoverage(
  weekday: number,
  coverageMap: Map<string, Map<number, CoverageCell>>,
  isClosed: boolean
): {
  staffCount: number;
  capacityHours: number;
  label: string;
} {
  if (isClosed) {
    return { staffCount: 0, capacityHours: 0, label: 'Clinic closed' };
  }

  let staffCount = 0;
  let capacityMinutes = 0;

  for (const dayMap of coverageMap.values()) {
    const cell = dayMap.get(weekday);
    if (cell && cell.workingMinutes > 0) {
      staffCount++;
      capacityMinutes += cell.workingMinutes;
    }
  }

  const capacityHours = Math.round((capacityMinutes / 60) * 10) / 10;
  const label = `${staffCount} on duty · ${capacityHours}h capacity`;

  return { staffCount, capacityHours, label };
}

/**
 * Returns list of therapist IDs that currently have approved assignments using this template.
 */
export function templateUsage(
  templateId: string,
  assignments: TherapistShiftAssignment[]
): string[] {
  const set = new Set<string>();
  for (const a of assignments) {
    if (a.shiftTemplateId === templateId && a.status === 'approved') {
      set.add(a.therapistId);
    }
  }
  return Array.from(set);
}

/**
 * Validates template inputs client-side
 */
export function validateShiftTemplate(
  name: string,
  startMinute: number,
  endMinute: number,
  breakDurationMinutes: number,
  defaultBreakStartMinute: number | null
): { valid: boolean; error: string | null } {
  if (!name.trim()) {
    return { valid: false, error: 'Shift name is required.' };
  }
  if (endMinute <= startMinute) {
    return { valid: false, error: 'Shift end time must be after start time.' };
  }
  if (breakDurationMinutes < 0) {
    return { valid: false, error: 'Break duration cannot be negative.' };
  }
  const shiftLength = endMinute - startMinute;
  if (breakDurationMinutes > shiftLength) {
    return { valid: false, error: 'Break duration cannot exceed shift duration.' };
  }
  if (defaultBreakStartMinute !== null && breakDurationMinutes > 0) {
    if (defaultBreakStartMinute < startMinute) {
      return { valid: false, error: 'Break cannot start before the shift starts.' };
    }
    if (defaultBreakStartMinute + breakDurationMinutes > endMinute) {
      return { valid: false, error: 'Break must finish before the shift ends.' };
    }
  }
  return { valid: true, error: null };
}

/**
 * Clamps staff booking buffer hours to an integer between 0 and 12.
 */
export function clampBufferHours(value: number): number {
  if (Number.isNaN(value) || !Number.isFinite(value)) return 3;
  return Math.max(0, Math.min(12, Math.round(value)));
}

/** Formats minute from midnight to 12-hour compact time: 540->'9', 510->'8:30', 720->'12', 780->'1', 0->'12' */
export function formatCompactTime(minute: number): string {
  const h24 = Math.floor(minute / 60) % 24;
  const min = minute % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return min === 0 ? String(h12) : `${h12}:${min.toString().padStart(2, '0')}`;
}

/** Formats minute range to compact string with en dash: (540, 1020)->'9–5' */
export function formatCompactRange(start: number, end: number): string {
  return `${formatCompactTime(start)}–${formatCompactTime(end)}`;
}

/** Formats weekdays Monday-first; runs of consecutive days collapse */
export function formatDayRanges(days: number[]): string {
  if (days.length === 0) return '';
  const sortedDays = sortWeekdays(Array.from(new Set(days)));
  if (sortedDays.length <= 2) {
    return sortedDays.map((d) => WEEKDAY_META[d]?.short ?? String(d)).join(', ');
  }

  const orderMap = new Map<number, number>(WEEKDAY_ORDER.map((d, i) => [d, i]));
  const runs: number[][] = [];
  let currentRun: number[] = [sortedDays[0]];

  for (let i = 1; i < sortedDays.length; i++) {
    const prevIdx = orderMap.get(sortedDays[i - 1]) ?? -1;
    const currIdx = orderMap.get(sortedDays[i]) ?? -1;
    if (currIdx === prevIdx + 1) {
      currentRun.push(sortedDays[i]);
    } else {
      runs.push(currentRun);
      currentRun = [sortedDays[i]];
    }
  }
  runs.push(currentRun);

  return runs
    .map((run) => {
      if (run.length >= 2) {
        const startShort = WEEKDAY_META[run[0]]?.short ?? String(run[0]);
        const endShort = WEEKDAY_META[run[run.length - 1]]?.short ?? String(run[run.length - 1]);
        return `${startShort}–${endShort}`;
      }
      return WEEKDAY_META[run[0]]?.short ?? String(run[0]);
    })
    .join(', ');
}

export type ScheduleDescription = {
  type: 'template' | 'custom' | 'clinic_default' | 'off';
  headline: string; // 'General Shift (Mon–Fri)' | 'Own hours' | 'Clinic hours' | 'No working days'
  groups: { days: number[]; label: string }[]; // days Monday-first; label like '9–5' or '9–1 & 2–5'
  summary: string; // one line: first two groups as `${formatDayRanges(days)} ${label}` joined ', ', then ' +N more' if more groups
};

export function describeSchedule(
  therapist: Pick<Therapist, 'workingHours'>,
  assignments: TherapistShiftAssignment[],
  templates: ShiftTemplate[],
  clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays'> & Partial<Pick<Clinic, 'operatingHours'>>
): ScheduleDescription {
  const hasCustomWh =
    therapist.workingHours !== null &&
    therapist.workingHours !== undefined &&
    typeof therapist.workingHours === 'object';
  const wh = hasCustomWh ? (therapist.workingHours as Record<string, [number, number][]>) : null;

  const groups: { days: number[]; label: string }[] = [];

  for (const d of WEEKDAY_ORDER) {
    let intervals: [number, number][] = [];
    if (wh) {
      intervals = wh[String(d)] ?? [];
    } else {
      // The clinic's own sessions that weekday (a clinic that closes at midday has two), else its one block.
      intervals = clinicSessionsOn(clinic, d);
    }

    if (intervals.length === 0) continue;

    const label = intervals
      .map(([start, end]) => formatCompactRange(start, end))
      .join(' & ');

    const existing = groups.find((g) => g.label === label);
    if (existing) {
      existing.days.push(d);
    } else {
      groups.push({ days: [d], label });
    }
  }

  // Type & headline
  const approvedTemplateAssignments = assignments.filter(
    (a) => a.status === 'approved' && Boolean(a.shiftTemplateId)
  );

  let type: ScheduleDescription['type'];
  let headline: string;

  if (approvedTemplateAssignments.length > 0) {
    type = 'template';
    const sortedByCreated = [...approvedTemplateAssignments].sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );
    const uniqueNames: string[] = [];
    for (const a of sortedByCreated) {
      const tmpl = templates.find((t) => t.id === a.shiftTemplateId);
      const name = tmpl?.name ?? 'Assigned Shift';
      if (!uniqueNames.includes(name)) {
        uniqueNames.push(name);
      }
    }
    const templateNamesJoined = uniqueNames.join(' + ');
    const allWeekdays = sortWeekdays(
      Array.from(new Set(approvedTemplateAssignments.flatMap((a) => a.weekdays ?? [])))
    );
    headline = `${templateNamesJoined} (${formatDayRanges(allWeekdays)})`;
  } else if (hasCustomWh) {
    if (groups.length === 0) {
      type = 'off';
      headline = 'No working days';
    } else {
      type = 'custom';
      headline = 'Own hours';
    }
  } else {
    type = 'clinic_default';
    headline = 'Clinic hours';
  }

  // Summary
  let summary: string;
  if (type === 'off' || groups.length === 0) {
    summary = 'No working days';
  } else {
    const firstTwo = groups
      .slice(0, 2)
      .map((g) => `${formatDayRanges(g.days)} ${g.label}`)
      .join(', ');
    if (groups.length > 2) {
      summary = `${firstTwo} +${groups.length - 2} more`;
    } else {
      summary = firstTwo;
    }
  }

  return { type, headline, groups, summary };
}



/** One shift's intervals on a day: start–end, split around the break when it has one (the server's `derive_working_hours`). */
function shiftIntervals(start: number, end: number, breakStart: number | null, breakMinutes: number): [number, number][] {
  return breakMinutes > 0 && breakStart !== null ? [[start, breakStart], [breakStart + breakMinutes, end]] : [[start, end]];
}

/**
 * The therapist's working hours after `assign_shift` saves, worked out on the device so the admin can be warned about
 * appointments that would fall outside them before saving. Mirrors the server (`apply_shift_hours`): an approved
 * custom-hours row is dropped and the shift starts from nothing; otherwise the other approved shift rows are kept,
 * minus the days the new shift takes and minus `replacesIds`, the rows being edited.
 */
export function hoursAfterShiftAssign(input: {
  therapistId: string;
  approved: TherapistShiftAssignment[];
  templates: ShiftTemplate[];
  template: Pick<ShiftTemplate, 'startMinute' | 'endMinute' | 'breakDurationMinutes' | 'defaultBreakStartMinute'>;
  weekdays: number[];
  breakStartMinute: number | null;
  replacesIds?: readonly string[];
}): WorkingHours {
  const { therapistId, approved, templates, template, weekdays, breakStartMinute, replacesIds = [] } = input;
  const mine = approved.filter((a) => a.therapistId === therapistId && a.status === 'approved');
  const hours: Record<string, [number, number][]> = {};
  const taken = new Set(weekdays);
  // An own-hours row is dropped whole, so nothing is kept from it.
  if (!mine.some((a) => !a.shiftTemplateId)) {
    const byId = new Map(templates.map((t) => [t.id, t]));
    const rows = mine
      .filter((a) => a.shiftTemplateId && !replacesIds.includes(a.id))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
    for (const row of rows) {
      const t = byId.get(row.shiftTemplateId!);
      if (!t) continue;
      const intervals = shiftIntervals(t.startMinute, t.endMinute, row.breakStartMinute ?? t.defaultBreakStartMinute ?? null, t.breakDurationMinutes);
      for (const day of row.weekdays ?? []) if (!taken.has(day)) hours[String(day)] = intervals;
    }
  }
  const intervals = shiftIntervals(
    template.startMinute,
    template.endMinute,
    breakStartMinute ?? template.defaultBreakStartMinute ?? null,
    template.breakDurationMinutes
  );
  for (const day of weekdays) hours[String(day)] = intervals;
  return hours as WorkingHours;
}

/** The approved rows a new assignment or request of this type replaces: the same type on whatever days (the server's `approve_shift_assignment`). */
export function sameTypeRows(approved: readonly TherapistShiftAssignment[], therapistId: string, templateId: string | null): TherapistShiftAssignment[] {
  return templateId ? approved.filter((a) => a.therapistId === therapistId && a.status === 'approved' && a.shiftTemplateId === templateId) : [];
}

/** The days someone stays on ANOTHER shift type once `templateId` is given on `weekdays`: only the overlap is taken from those. */
export function keptShiftDays(input: {
  therapistId: string;
  approved: readonly TherapistShiftAssignment[];
  templates: readonly ShiftTemplate[];
  templateId: string;
  weekdays: readonly number[];
}): { name: string; days: number[] }[] {
  const byType = new Map<string, Set<number>>();
  for (const a of input.approved) {
    if (a.therapistId !== input.therapistId || a.status !== 'approved' || !a.shiftTemplateId || a.shiftTemplateId === input.templateId) continue;
    const kept = (a.weekdays ?? []).filter((d) => !input.weekdays.includes(d));
    if (kept.length === 0) continue;
    const set = byType.get(a.shiftTemplateId) ?? new Set<number>();
    kept.forEach((d) => set.add(d));
    byType.set(a.shiftTemplateId, set);
  }
  return [...byType].map(([id, days]) => ({ name: input.templates.find((t) => t.id === id)?.name ?? 'another shift', days: sortWeekdays([...days]) }));
}

/** "Morning on Sat, Evening on Mon–Wed" */
export function keptShiftText(kept: readonly { name: string; days: number[] }[]): string {
  return kept.map((k) => `${k.name} on ${formatDayRanges(k.days)}`).join(', ');
}

/** The therapist's hours once a waiting request is approved (null = clinic hours), so Approvals can say what it changes first. */
export function hoursAfterRequest(input: {
  request: TherapistShiftAssignment;
  approved: TherapistShiftAssignment[];
  templates: ShiftTemplate[];
}): { known: boolean; hours: WorkingHours | null } {
  const { request, approved, templates } = input;
  if (!request.shiftTemplateId) return { known: true, hours: request.customHours };
  const template = templates.find((t) => t.id === request.shiftTemplateId);
  if (!template) return { known: false, hours: null };
  return {
    known: true,
    hours: hoursAfterShiftAssign({
      therapistId: request.therapistId,
      approved,
      templates,
      template,
      weekdays: request.weekdays ?? [],
      breakStartMinute: request.breakStartMinute ?? null,
      replacesIds: sameTypeRows(approved, request.therapistId, request.shiftTemplateId).map((a) => a.id),
    }),
  };
}

/** The weekdays someone works, from their stored hours or the clinic's when they have none. */
export function workingWeekdays(hours: WorkingHours | null | undefined, clinic: Parameters<typeof clinicSessionsOn>[0]): number[] {
  return WEEKDAY_ORDER.filter((d) => (hours ? (hours[String(d) as keyof WorkingHours] ?? []).length > 0 : clinicSessionsOn(clinic, d).length > 0));
}

/**
 * A therapist's hours once a shift type they are on gets new times, mirroring the server's `update_shift_template`: a lunch
 * they moved is kept while it still fits the new times, else it goes back to the type's own.
 */
export function hoursAfterTypeEdit(input: {
  therapistId: string;
  approved: readonly TherapistShiftAssignment[];
  templates: readonly ShiftTemplate[];
  edited: Pick<ShiftTemplate, 'id' | 'startMinute' | 'endMinute' | 'breakDurationMinutes' | 'defaultBreakStartMinute'>;
}): WorkingHours {
  const { therapistId, approved, templates, edited } = input;
  const hours: Record<string, [number, number][]> = {};
  const rows = approved
    .filter((a) => a.therapistId === therapistId && a.status === 'approved' && a.shiftTemplateId)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
  for (const row of rows) {
    const t = row.shiftTemplateId === edited.id ? edited : templates.find((x) => x.id === row.shiftTemplateId);
    if (!t) continue;
    const moved = row.breakStartMinute ?? null;
    const fits = moved !== null && moved >= t.startMinute && moved + t.breakDurationMinutes <= t.endMinute;
    const intervals = shiftIntervals(t.startMinute, t.endMinute, fits ? moved : t.defaultBreakStartMinute ?? null, t.breakDurationMinutes);
    for (const day of row.weekdays ?? []) hours[String(day)] = intervals;
  }
  return hours as WorkingHours;
}

/** A cell's working intervals on its day, as [start, end] minute pairs (empty for off / closed). */
function cellIntervals(cell: CoverageCell): [number, number][] {
  if (cell.type === 'template') {
    return cell.templates.flatMap(({ template, assignment }) =>
      shiftIntervals(
        template.startMinute,
        template.endMinute,
        assignment.breakStartMinute ?? template.defaultBreakStartMinute ?? null,
        template.breakDurationMinutes
      )
    );
  }
  if (cell.type === 'custom' || cell.type === 'clinic_default') return (cell.customIntervals ?? []) as [number, number][];
  return [];
}

/**
 * For a clinic that opens in two sessions on a weekday (9–1 and 4–8): which sessions no one on shift covers, by name
 * ("Morning" for the first, "Evening" for the last). Empty for a one-session day, a closed day, or full cover.
 */
export function uncoveredSessions(
  weekday: number,
  coverageMap: Map<string, Map<number, CoverageCell>>,
  clinic: Parameters<typeof clinicSessionsOn>[0]
): ('Morning' | 'Evening')[] {
  const sessions = clinicSessionsOn(clinic, weekday);
  if (sessions.length < 2) return [];
  const worked: [number, number][] = [];
  for (const dayMap of coverageMap.values()) {
    const cell = dayMap.get(weekday);
    if (cell) worked.push(...cellIntervals(cell));
  }
  const names: ('Morning' | 'Evening')[] = [];
  sessions.forEach(([start, end], i) => {
    const covered = worked.some(([a, b]) => Math.min(b, end) - Math.max(a, start) > 0);
    if (!covered) names.push(i === 0 ? 'Morning' : 'Evening');
  });
  return names;
}
