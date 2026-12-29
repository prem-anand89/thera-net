import { describe, expect, it } from 'vitest';
import {
  format12h,
  formatRange12h,
  formatShiftSummary,
  formatWeekdays,
  SHIFT_PALETTES,
  getTemplatePalette,
  templatePalettes,
  sortWeekdays,
  templateUsage,
  validateShiftTemplate,
  clampBufferHours,
  formatCompactTime,
  formatCompactRange,
  formatDayRanges,
  describeSchedule,
  hoursAfterTypeEdit,
} from './shiftUtils';
import type {
  Clinic,
  ShiftTemplate,
  TherapistShiftAssignment,
} from '@/domain/types';

describe('shiftUtils', () => {
  describe('clampBufferHours', () => {
    it('clamps to range 0 to 12 as an integer', () => {
      expect(clampBufferHours(-3)).toBe(0);
      expect(clampBufferHours(15)).toBe(12);
      expect(clampBufferHours(0)).toBe(0);
      expect(clampBufferHours(12)).toBe(12);
      expect(clampBufferHours(3)).toBe(3);
      expect(clampBufferHours(3.4)).toBe(3);
      expect(clampBufferHours(3.8)).toBe(4);
    });

    it('falls back to 3 on NaN or non-finite', () => {
      expect(clampBufferHours(Number.NaN)).toBe(3);
      expect(clampBufferHours(Infinity)).toBe(3);
    });
  });

  describe('formatting & sorting', () => {
    it('formats 12h time strings correctly', () => {
      expect(format12h(540)).toBe('9:00 AM');
      expect(format12h(720)).toBe('12:00 PM');
      expect(format12h(780)).toBe('1:00 PM');
      expect(format12h(1020)).toBe('5:00 PM');
      expect(format12h(0)).toBe('12:00 AM');
      expect(formatRange12h(540, 1020)).toBe('9:00 AM – 5:00 PM');
    });

    it('sorts weekdays starting from Monday [1, 2, 3, 4, 5, 6, 0]', () => {
      expect(sortWeekdays([0, 5, 1, 3])).toEqual([1, 3, 5, 0]);
      expect(formatWeekdays([0, 5, 1, 3])).toBe('Mon/Wed/Fri/Sun');
    });

    it('returns deterministic template palette', () => {
      const p1 = getTemplatePalette('temp-1');
      const p2 = getTemplatePalette('temp-1');
      expect(p1).toEqual(p2);
      expect(p1.bg).toBeDefined();
    });

    it('gives each shift type of a clinic its own colour, the same however the list is sorted', () => {
      // "e" and "m" fall on the same colour by themselves.
      expect(getTemplatePalette('e')).toBe(getTemplatePalette('m'));
      const list = ['m', 'e', 'temp-1'].map((id) => ({ id }));
      const of = templatePalettes(list);
      const again = templatePalettes([...list].reverse());
      expect(new Set(list.map((t) => of(t.id))).size).toBe(3);
      for (const t of list) expect(again(t.id)).toBe(of(t.id));
      // More types than colours: they repeat, and nothing hangs.
      const many = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}` }));
      expect(new Set(many.map((t) => templatePalettes(many)(t.id))).size).toBe(SHIFT_PALETTES.length);
    });
  });

  describe('formatShiftSummary & split shift recognition', () => {
    it('formats regular shift with break', () => {
      const template: ShiftTemplate = {
        id: 't1',
        clinicId: 'c1',
        name: 'General Shift',
        startMinute: 540,
        endMinute: 1020,
        breakDurationMinutes: 60,
        defaultBreakStartMinute: 780,
        active: true,
        updatedAt: '',
      };
      const res = formatShiftSummary(template);
      expect(res.isSplit).toBe(false);
      expect(res.summary).toBe('General Shift (9:00 AM – 5:00 PM, 1h break @ 1:00 PM)');
      expect(res.workingMinutes).toBe(420); // 8h - 1h = 7h
    });

    it('recognizes split shift when break is 120 minutes or longer', () => {
      const template: ShiftTemplate = {
        id: 't2',
        clinicId: 'c1',
        name: 'Split Shift',
        startMinute: 540, // 9:00 AM
        endMinute: 1200, // 8:00 PM
        breakDurationMinutes: 180, // 3h break
        defaultBreakStartMinute: 780, // 1:00 PM
        active: true,
        updatedAt: '',
      };
      const res = formatShiftSummary(template);
      expect(res.isSplit).toBe(true);
      expect(res.splitDetails).toContain('Morning: 9:00 AM – 1:00 PM & Evening: 4:00 PM – 8:00 PM (3h split)');
      expect(res.workingMinutes).toBe(480); // 11h - 3h = 8h
    });
  });

  describe('template validation', () => {
    it('validates empty name, reversed bounds, and excessive break', () => {
      expect(validateShiftTemplate('', 540, 1020, 60, null).valid).toBe(false);
      expect(validateShiftTemplate('Shift', 1020, 540, 60, null).valid).toBe(false);
      expect(validateShiftTemplate('Shift', 540, 600, 120, null).valid).toBe(false);
      expect(validateShiftTemplate('Shift', 540, 1020, 60, 500).valid).toBe(false); // break starts before shift
      expect(validateShiftTemplate('Shift', 540, 1020, 60, 1000).valid).toBe(false); // break ends after shift
      expect(validateShiftTemplate('Shift', 540, 1020, 60, 780).valid).toBe(true);
    });
  });

  it('templateUsage lists the therapists on a type', () => {
    expect(templateUsage('m', [{ id: 'a1', therapistId: 'th-1', shiftTemplateId: 'm', weekdays: [1], status: 'approved' } as TherapistShiftAssignment])).toEqual(['th-1']);
  });

  describe('compact formatting & day ranges', () => {
    it.each([
      [540, '9'],
      [510, '8:30'],
      [720, '12'],
      [780, '1'],
      [0, '12'],
    ])('formatCompactTime(%i) -> %s', (minute, expected) => {
      expect(formatCompactTime(minute)).toBe(expected);
    });

    it('formatCompactRange(start, end) formats with en dash', () => {
      expect(formatCompactRange(540, 1020)).toBe('9–5');
      expect(formatCompactRange(510, 810)).toBe('8:30–1:30');
    });

    it.each([
      [[1, 2, 3, 4, 5], 'Mon–Fri'],
      [[2, 6], 'Tue, Sat'],
      [[1, 2, 3, 5, 6], 'Mon–Wed, Fri–Sat'],
      [[1, 2], 'Mon, Tue'],
      [[0], 'Sun'],
      [[6, 0], 'Sat, Sun'],
    ])('formatDayRanges(%j) -> %s', (days, expected) => {
      expect(formatDayRanges(days)).toBe(expected);
    });
  });

  describe('describeSchedule', () => {
    const clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays'> = {
      bookingStartHour: 9,
      bookingEndHour: 17,
      closedWeekdays: [0], // Sunday closed
    };

    const generalShift: ShiftTemplate = {
      id: 'tmpl-general',
      clinicId: 'c1',
      name: 'General Shift',
      startMinute: 540, // 9:00 AM
      endMinute: 960,   // 4:00 PM
      breakDurationMinutes: 60,
      defaultBreakStartMinute: 810, // 1:30 PM - 2:30 PM
      active: true,
      updatedAt: '',
    };

    it('Kiran-like (template General Shift, Mon–Sat 9–1:30 & 2:30–4)', () => {
      // 9:00 AM - 1:30 PM (540, 810), 2:30 PM - 4:00 PM (870, 960)
      const kiranHours: Record<string, [number, number][]> = {
        '1': [[540, 810], [870, 960]],
        '2': [[540, 810], [870, 960]],
        '3': [[540, 810], [870, 960]],
        '4': [[540, 810], [870, 960]],
        '5': [[540, 810], [870, 960]],
        '6': [[540, 810], [870, 960]],
      };
      const assignments: TherapistShiftAssignment[] = [
        {
          id: 'a1',
          clinicId: 'c1',
          therapistId: 'th-kiran',
          shiftTemplateId: 'tmpl-general',
          customHours: null,
          weekdays: [1, 2, 3, 4, 5, 6],
          breakStartMinute: 810,
          status: 'approved',
          note: null,
          decisionNote: null,
          requestedBy: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ];

      const desc = describeSchedule(
        { workingHours: kiranHours },
        assignments,
        [generalShift],
        clinic
      );

      expect(desc.type).toBe('template');
      expect(desc.headline).toBe('General Shift (Mon–Sat)');
      expect(desc.groups).toEqual([
        { days: [1, 2, 3, 4, 5, 6], label: '9–1:30 & 2:30–4' },
      ]);
      expect(desc.summary).toBe('Mon–Sat 9–1:30 & 2:30–4');
    });

    it('custom Tue/Sat -> Tue, Sat 10–1', () => {
      // 10:00 AM - 1:00 PM (600, 780)
      const customHours: Record<string, [number, number][]> = {
        '2': [[600, 780]],
        '6': [[600, 780]],
      };

      const desc = describeSchedule(
        { workingHours: customHours },
        [],
        [],
        clinic
      );

      expect(desc.type).toBe('custom');
      expect(desc.headline).toBe('Custom hours');
      expect(desc.groups).toEqual([
        { days: [2, 6], label: '10–1' },
      ]);
      expect(desc.summary).toBe('Tue, Sat 10–1');
    });

    it('a week of times names the shift types in it', () => {
      const general: [number, number][] = [[540, 810], [870, 960]];
      const headline = (workingHours: Record<string, [number, number][]>) => describeSchedule({ workingHours }, [], [generalShift], clinic).headline;
      expect(headline({ '1': general, '6': [[600, 780]] })).toBe('General Shift + Custom');
      expect(headline({ '1': general })).toBe('General Shift');
    });

    it('three different groups -> summary ends +1 more', () => {
      const customHours: Record<string, [number, number][]> = {
        '1': [[540, 720]], // Mon 9-12
        '2': [[600, 780]], // Tue 10-1
        '3': [[720, 900]], // Wed 12-3
      };

      const desc = describeSchedule(
        { workingHours: customHours },
        [],
        [],
        clinic
      );

      expect(desc.type).toBe('custom');
      expect(desc.groups).toHaveLength(3);
      expect(desc.summary).toBe('Mon 9–12, Tue 10–1 +1 more');
    });

    it('null hours with Sunday closed -> clinic_default and groups Mon–Sat', () => {
      const desc = describeSchedule(
        { workingHours: null },
        [],
        [],
        clinic
      );

      expect(desc.type).toBe('clinic_default');
      expect(desc.headline).toBe('Clinic hours');
      expect(desc.groups).toEqual([
        { days: [1, 2, 3, 4, 5, 6], label: '9–5' },
      ]);
      expect(desc.summary).toBe('Mon–Sat 9–5');
    });

    it('empty {} hours -> off / No working days', () => {
      const desc = describeSchedule(
        { workingHours: {} },
        [],
        [],
        clinic
      );

      expect(desc.type).toBe('off');
      expect(desc.headline).toBe('No working days');
      expect(desc.groups).toEqual([]);
      expect(desc.summary).toBe('No working days');
    });

    it('declined/pending/superseded rows are ignored for template determination', () => {
      const assignments: TherapistShiftAssignment[] = [
        {
          id: 'a-declined',
          clinicId: 'c1',
          therapistId: 'th-1',
          shiftTemplateId: 'tmpl-general',
          customHours: null,
          weekdays: [1, 2, 3, 4, 5],
          breakStartMinute: null,
          status: 'declined',
          note: null,
          decisionNote: null,
          requestedBy: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'a-pending',
          clinicId: 'c1',
          therapistId: 'th-1',
          shiftTemplateId: 'tmpl-general',
          customHours: null,
          weekdays: [1, 2, 3, 4, 5],
          breakStartMinute: null,
          status: 'pending',
          note: null,
          decisionNote: null,
          requestedBy: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ];

      const desc = describeSchedule(
        { workingHours: null },
        assignments,
        [generalShift],
        clinic
      );

      expect(desc.type).toBe('clinic_default');
      expect(desc.headline).toBe('Clinic hours');
    });
  });
});


describe('describeSchedule for a clinic that closes at midday', () => {
  it('says "Clinic hours" and lists the clinic sessions, not one long block across the closure', () => {
    const therapist = { workingHours: null };
    const clinic = {
      bookingStartHour: 9,
      bookingEndHour: 20,
      closedWeekdays: [0],
      operatingHours: Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [String(d), [[540, 780], [960, 1200]]])) as never,
    };
    const plain = describeSchedule(therapist, [], [], { bookingStartHour: 9, bookingEndHour: 20, closedWeekdays: [0] });
    const split = describeSchedule(therapist, [], [], clinic);
    expect(split.headline).toBe('Clinic hours');
    expect(split.summary).not.toBe(plain.summary);
    expect(split.summary).toContain('&');
    expect(plain.summary).not.toContain('&');
  });
});

describe('hoursAfterTypeEdit', () => {
  const type = (id: string, startMinute: number, endMinute: number, lunch: number | null = null) =>
    ({ id, clinicId: 'c', name: id, startMinute, endMinute, breakDurationMinutes: lunch === null ? 0 : 60, defaultBreakStartMinute: lunch, active: true, updatedAt: '' }) as ShiftTemplate;
  const on = (id: string, shiftTemplateId: string, weekdays: number[], breakStartMinute: number | null = null) =>
    ({ id, clinicId: 'c', therapistId: 'th', shiftTemplateId, weekdays, breakStartMinute, status: 'approved', createdAt: id }) as TherapistShiftAssignment;

  it('changes only the days on that type, and drops a moved lunch that no longer fits', () => {
    const templates = [type('m', 540, 1020, 780), type('e', 780, 1200)];
    const approved = [on('1', 'm', [1, 2], 900), on('2', 'e', [3])];
    expect(hoursAfterTypeEdit({ therapistId: 'th', approved, templates, edited: type('m', 480, 1020, 720) })).toEqual({
      '1': [[480, 900], [960, 1020]], '2': [[480, 900], [960, 1020]], '3': [[780, 1200]],
    });
    expect(hoursAfterTypeEdit({ therapistId: 'th', approved, templates, edited: type('m', 480, 900, 720) })['1']).toEqual([[480, 720], [780, 900]]);
  });
});
