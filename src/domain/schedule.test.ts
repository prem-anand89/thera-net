import { upcomingBookings } from './schedule';
import { describe, expect, it } from 'vitest';
import { addWeeks, bookableWindow, dayLoad, lengthLabel, dragTarget, dropAllowed, edgeScrollSpeed, resizeTarget, snapMinutes, seriesDates, seriesProblem, slotHoursStatus, displayHoursFor, withinWorking, workingHoursProblem, workingIntervals, firstAvailableSlot, nextAppointmentFor, patientAttendance, attendanceLevel, summariseAttendance, appointmentsOverlap, assignLanes, belongsToColumn, blockGeometry, clinicGaps, clinicIntervals, closureOverlapping, clockTextMinutes, requestedSlotTime, countByDate, filterHistory, formatMinutes, freeGaps, generateScheduleSlots, startStepMinutes, visitPrefillFromAppointment, appointmentSetsTherapist, getWeekStart, groupClosedRanges, isClosedDay, isPublicSlotTaken, isTherapistSlotOccupied, localDateTime, monthDayState, toLocalDateStr, weekDays } from './schedule';
import { loadDots } from '@/components/schedule/loadDots';
import type { Appointment, UUID } from './types';

const at = (date: string, time: string) => localDateTime(date, time).toISOString();

function appt(over: Partial<Appointment>): Appointment {
  return {
    id: 'a', clinicId: 'c', patientId: null, patientName: 'P', patientPhone: '1', therapistId: 't1',
    scheduledAt: at('2026-10-01', '10:00'), status: 'confirmed', requestId: null, visitId: null,
    rescheduleCount: 0, previousScheduledAt: null, createdAt: '', updatedAt: '', ...over,
  } as Appointment;
}

describe('duration-aware scheduling', () => {
  it('uses each appointment’s own length for overlap', () => {
    const long = appt({ durationMinutes: 60 }); // 10:00–11:00
    expect(appointmentsOverlap(long, localDateTime('2026-10-01', '10:30'), 30)).toBe(true);
    expect(appointmentsOverlap(long, localDateTime('2026-10-01', '11:00'), 30)).toBe(false);
    // A cached row without a length falls back to the clinic slot.
    expect(appointmentsOverlap(appt({}), localDateTime('2026-10-01', '10:30'), 30, 30)).toBe(false);
    expect(appointmentsOverlap(appt({}), localDateTime('2026-10-01', '10:30'), 30, 45)).toBe(true);
  });

  it('can ignore the appointment being rescheduled', () => {
    const rows = [appt({ id: 'move-me', durationMinutes: 30 })];
    expect(isTherapistSlotOccupied(rows, 't1', '2026-10-01', '10:00', 30)).toBe(true);
    expect(isTherapistSlotOccupied(rows, 't1', '2026-10-01', '10:00', 30, { ignoreAppointmentId: 'move-me' })).toBe(false);
  });

  it('finds free gaps inside booking hours, skipping cancelled and past time', () => {
    const rows = [
      appt({ id: '1', scheduledAt: at('2026-10-01', '10:00'), durationMinutes: 45 }),
      appt({ id: '2', scheduledAt: at('2026-10-01', '11:30'), durationMinutes: 30, status: 'cancelled' }),
      appt({ id: '3', scheduledAt: at('2026-10-01', '09:00'), therapistId: 't2' as UUID }),
    ];
    const hours = { startHour: 9, endHour: 12 };
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 30)).toEqual([
      { start: 540, end: 600 },
      { start: 645, end: 720 },
    ]);
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 30, { notBefore: 690 })).toEqual([{ start: 690, end: 720 }]);
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 30, { minMinutes: 70 })).toEqual([{ start: 645, end: 720 }]);
  });

  it('computes block geometry with a minimum height', () => {
    expect(blockGeometry(600, 45, 9, 1.6)).toEqual({ top: 96, height: 72 });
    expect(blockGeometry(540, 5, 9, 1.6)).toEqual({ top: 0, height: 18 });
  });

  it('assigns side-by-side lanes only to overlapping blocks', () => {
    const lanes = assignLanes([
      { id: 'a', start: 600, end: 660 },
      { id: 'b', start: 630, end: 690 },
      { id: 'c', start: 700, end: 730 },
    ]);
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get('b')).toEqual({ lane: 1, lanes: 2 });
    expect(lanes.get('c')).toEqual({ lane: 0, lanes: 1 });
  });

  it('formats minute totals', () => {
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(270)).toBe('4h30');
  });

  it('lengthLabel always stays in minutes, for appointment length chips and blocks', () => {
    expect(lengthLabel(30)).toBe('30m');
    expect(lengthLabel(60)).toBe('60m');
    expect(lengthLabel(90)).toBe('90m');
  });
});

describe('closures', () => {
  it('detects holidays before weekly closed days', () => {
    const holidays = [{ closedDate: '2026-10-04', label: 'Event' }];
    expect(isClosedDay('2026-10-04', [0], holidays)).toEqual({ closed: true, kind: 'holiday', label: 'Event' });
    expect(isClosedDay('2026-10-11', [0], holidays)).toEqual({ closed: true, kind: 'weekday', label: null });
    expect(isClosedDay('2026-10-05', [0], holidays).closed).toBe(false);
    expect(isClosedDay('2026-10-05', undefined, []).closed).toBe(false);
  });

  it('groups consecutive same-label dates into ranges', () => {
    expect(
      groupClosedRanges([
        { closedDate: '2026-11-02', label: 'Diwali' },
        { closedDate: '2026-11-01', label: 'Diwali' },
        { closedDate: '2026-11-03', label: 'Diwali' },
        { closedDate: '2026-11-04', label: null },
        { closedDate: '2026-12-25', label: 'Christmas' },
      ])
    ).toEqual([
      { from: '2026-11-01', to: '2026-11-03', label: 'Diwali' },
      { from: '2026-11-04', to: '2026-11-04', label: null },
      { from: '2026-12-25', to: '2026-12-25', label: 'Christmas' },
    ]);
  });
});

describe('public booking availability', () => {
  const booked = [
    { scheduledAt: at('2026-10-01', '10:00'), therapistId: 't1', durationMinutes: 60 },
    { scheduledAt: at('2026-10-01', '10:00'), therapistId: 't2', durationMinutes: 30 },
  ];
  it('blocks a time for a preferred therapist across the booking’s whole length', () => {
    expect(isPublicSlotTaken('2026-10-01', 630, 30, booked, ['t1', 't2'], 't1')).toBe(true);
    expect(isPublicSlotTaken('2026-10-01', 630, 30, booked, ['t1', 't2'], 't2')).toBe(false);
  });
  it('without a preference, a time is taken only when every therapist is busy', () => {
    expect(isPublicSlotTaken('2026-10-01', 600, 30, booked, ['t1', 't2'], null)).toBe(true);
    expect(isPublicSlotTaken('2026-10-01', 630, 30, booked, ['t1', 't2'], null)).toBe(false);
    expect(isPublicSlotTaken('2026-10-02', 600, 30, booked, ['t1', 't2'], null)).toBe(false);
  });
});

describe('schedule helpers', () => {
  it('uses local calendar dates', () => {
    expect(toLocalDateStr(new Date(2026, 8, 30))).toBe('2026-09-30');
  });

  it('finds Monday at month and year boundaries', () => {
    expect(getWeekStart('2027-01-03')).toBe('2026-12-28');
    expect(weekDays('2027-01-03')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
      '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
    expect(addWeeks('2027-01-03', 1)).toBe('2027-01-04');
  });

  it('generates minute-continuous 45 minute slots', () => {
    expect(generateScheduleSlots(45, 9, 12).map((slot) => slot.time)).toEqual([
      '09:00', '09:45', '10:30', '11:15',
    ]);
  });

  it('detects overlapping time ranges correctly', () => {
    const candidateStart = localDateTime('2026-10-01', '10:00');
    // candidate is 10:00 to 10:30 (30 min duration)
    
    // Exact match
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '10:00').toISOString() } as Appointment, candidateStart, 30)).toBe(true);
    
    // Starts before, ends inside
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '09:45').toISOString() } as Appointment, candidateStart, 30)).toBe(true);
    
    // Starts inside, ends after
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '10:15').toISOString() } as Appointment, candidateStart, 30)).toBe(true);
    
    // Spans entirely across
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '09:45').toISOString() } as Appointment, candidateStart, 60)).toBe(true);
    
    // Just touches boundaries (no overlap)
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '09:30').toISOString() } as Appointment, candidateStart, 30)).toBe(false);
    expect(appointmentsOverlap({ status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '10:30').toISOString() } as Appointment, candidateStart, 30)).toBe(false);
    
    // Cancelled appointments don't overlap
    expect(appointmentsOverlap({ status: 'cancelled', scheduledAt: localDateTime('2026-10-01', '10:00').toISOString() } as Appointment, candidateStart, 30)).toBe(false);
  });

  it('determines if a therapist slot is occupied', () => {
    const therapistId = 't1' as UUID;
    const appointments: Appointment[] = [
      { id: 'a1' as UUID, status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '10:15').toISOString(), therapistId } as Appointment,
      { id: 'a2' as UUID, status: 'confirmed', scheduledAt: localDateTime('2026-10-01', '11:00').toISOString(), therapistId: 't2' as UUID } as Appointment,
    ];
    
    // 10:00 - 10:30 is occupied by a1 (starts at 10:15)
    expect(isTherapistSlotOccupied(appointments, therapistId, '2026-10-01', '10:00', 30)).toBe(true);
    // 10:30 - 11:00 is occupied by a1 (10:15 + 30 min = 10:45)
    expect(isTherapistSlotOccupied(appointments, therapistId, '2026-10-01', '10:30', 30)).toBe(true);
    // 11:00 is not occupied for t1
    expect(isTherapistSlotOccupied(appointments, therapistId, '2026-10-01', '11:00', 30)).toBe(false);
    // 11:00 is occupied for t2
    expect(isTherapistSlotOccupied(appointments, 't2' as UUID, '2026-10-01', '11:00', 30)).toBe(true);
  });
});

describe('schedule grouping and history', () => {
  const mk = (over: Partial<Appointment>) =>
    ({
      id: 'a', patientName: 'Asha Rao', patientPhone: '98200', status: 'confirmed',
      therapistId: 't1', scheduledAt: localDateTime('2026-09-20', '10:00').toISOString(), ...over,
    }) as Appointment;
  const known = new Map([['t1', 'Dr A']]);

  it('week strip days are Monday to Sunday and Sunday belongs to the prior Monday', () => {
    const days = weekDays('2026-10-04'); // a Sunday
    expect(days[0]).toBe('2026-09-28');
    expect(days).toHaveLength(7);
    expect(days[6]).toBe('2026-10-04');
    expect(addWeeks('2026-10-04', 1)).toBe('2026-10-05');
  });

  it('week rollover across a year boundary', () => {
    expect(weekDays('2026-12-31')[0]).toBe('2026-12-28');
    expect(weekDays('2026-12-31')[6]).toBe('2027-01-03');
  });

  it('counts appointments per date', () => {
    const counts = countByDate(['2026-09-20', '2026-09-20', '2026-09-21']);
    expect(counts.get('2026-09-20')).toBe(2);
    expect(counts.get('2026-09-22')).toBeUndefined();
  });

  it('routes unknown or missing therapists to the Unassigned column', () => {
    expect(belongsToColumn(mk({}), 't1', known)).toBe(true);
    expect(belongsToColumn(mk({}), '', known)).toBe(false);
    expect(belongsToColumn(mk({ therapistId: null }), '', known)).toBe(true);
    expect(belongsToColumn(mk({ therapistId: 'gone' as UUID }), '', known)).toBe(true);
  });

  it('filters history by date, status, therapist and text', () => {
    const rows = [
      mk({ id: '1' }),
      mk({ id: '2', status: 'cancelled', patientName: 'Ben' }),
      mk({ id: '3', therapistId: 't2' as UUID, patientPhone: '77700' }),
      mk({ id: '4', scheduledAt: localDateTime('2026-08-01', '10:00').toISOString() }),
    ];
    const base = { from: '2026-09-01', query: '', status: '', therapistId: '' };
    expect(filterHistory(rows, base).map((r) => r.id).sort()).toEqual(['1', '2', '3']);
    expect(filterHistory(rows, { ...base, status: 'cancelled' }).map((r) => r.id)).toEqual(['2']);
    expect(filterHistory(rows, { ...base, therapistId: 't2' }).map((r) => r.id)).toEqual(['3']);
    expect(filterHistory(rows, { ...base, query: '777' }).map((r) => r.id)).toEqual(['3']);
    expect(filterHistory(rows, { ...base, query: 'ben' }).map((r) => r.id)).toEqual(['2']);
  });
});

describe('slot-aligned free time', () => {
  it('rounds gap starts after odd-length bookings and "now" onto the slot grid', () => {
    const rows = [appt({ id: '1', scheduledAt: at('2026-10-01', '10:00'), durationMinutes: 45 })];
    const hours = { startHour: 9, endHour: 12 };
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 30, { alignToSlots: true })).toEqual([
      { start: 540, end: 600 },
      { start: 660, end: 720 }, // 10:45 -> 11:00
    ]);
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 30, { alignToSlots: true, notBefore: 550 })).toEqual([
      { start: 570, end: 600 }, // 9:10 -> 9:30
      { start: 660, end: 720 },
    ]);
  });
});

describe('visit from an appointment', () => {
  it("starts with the appointment's therapist and day", () => {
    const a = appt({ id: '1', therapistId: 't-sneha', scheduledAt: at('2026-10-20', '16:30') });
    expect(visitPrefillFromAppointment(a)).toEqual({ therapistId: 't-sneha', visitDate: '2026-10-20' });
    expect(visitPrefillFromAppointment(appt({ id: '2', therapistId: null, scheduledAt: at('2026-10-20', '09:00') })).therapistId).toBeNull();
  });

  it('holds back the "seen last" default while loading and when the appointment names a therapist', () => {
    const named = appt({ id: '1', therapistId: 't-sneha', scheduledAt: at('2026-10-20', '16:30') });
    const unassigned = appt({ id: '2', therapistId: null, scheduledAt: at('2026-10-20', '16:30') });
    expect(appointmentSetsTherapist(undefined, undefined)).toBe(false);
    expect(appointmentSetsTherapist('1', undefined)).toBe(true);
    expect(appointmentSetsTherapist('1', named)).toBe(true);
    expect(appointmentSetsTherapist('2', unassigned)).toBe(false);
    expect(appointmentSetsTherapist('9', null)).toBe(false);
  });
});

describe('start times every N minutes', () => {
  it('is always 15 minutes, whatever the appointment length', () => {
    expect(startStepMinutes()).toBe(15);
  });

  it('aligns gap starts to the start step, not the appointment length', () => {
    const rows = [appt({ id: '1', scheduledAt: at('2026-10-01', '10:00'), durationMinutes: 40 })];
    const hours = { startHour: 9, endHour: 12 };
    // 60-minute slots, 15-minute starts: free time after a 40-minute booking begins at 10:45, not 11:00.
    expect(freeGaps(rows, 't1', '2026-10-01', hours, 60, { alignToSlots: true, alignStep: 15, minMinutes: 15 })).toEqual([
      { start: 540, end: 600 },
      { start: 645, end: 720 },
    ]);
  });
});

describe('patient history helpers', () => {
  const now = localDateTime('2026-10-01', '12:00');
  const rows = [
    appt({ id: 'a1', patientId: 'p1', status: 'no_show', scheduledAt: at('2026-09-01', '10:00') }),
    appt({ id: 'a2', patientId: null, patientPhone: '+91 98200 00001', status: 'no_show', scheduledAt: at('2026-09-10', '10:00') }),
    appt({ id: 'a3', patientId: 'p1', status: 'cancelled', scheduledAt: at('2026-09-12', '10:00') }),
    appt({ id: 'a4', patientId: 'p1', status: 'arrived', scheduledAt: at('2026-09-20', '10:00') }),
    appt({ id: 'a5', patientId: 'p1', status: 'no_show', scheduledAt: at('2026-01-01', '10:00') }), // too old
    appt({ id: 'a6', patientId: 'p1', status: 'confirmed', scheduledAt: at('2026-10-03', '10:00') }),
    appt({ id: 'a7', patientId: 'p2', status: 'no_show', scheduledAt: at('2026-09-05', '10:00') }),
  ];

  it('counts recent outcomes by patient id, falling back to phone', () => {
    expect(patientAttendance(rows, { patientId: 'p1', phone: '9820000001' }, now)).toEqual({ attended: 1, noShows: 2, cancelled: 1 });
    expect(patientAttendance(rows, { phone: '98200-00001' }, now)).toEqual({ attended: 0, noShows: 1, cancelled: 0 });
    expect(patientAttendance(rows, { patientId: 'p1' }, now, { excludeId: 'a1' }).noShows).toBe(0);
  });

  it('does not count a walk-in removed from the queue as a cancellation', () => {
    const removed = appt({ id: 'w1', patientId: 'p1', status: 'cancelled', source: 'walk_in', scheduledAt: at('2026-09-15', '10:00') });
    expect(patientAttendance([...rows, removed], { patientId: 'p1' }, now).cancelled).toBe(1);
  });

  it('finds the patient’s next upcoming appointment', () => {
    expect(nextAppointmentFor(rows, { patientId: 'p1' }, now)?.id).toBe('a6');
    expect(nextAppointmentFor(rows, { patientId: 'p2' }, now)).toBeNull();
  });

  it('finds the first available slot across therapists, skipping closed days and busy time', () => {
    const busy = [
      appt({ id: 'b1', therapistId: 't1', scheduledAt: at('2026-10-02', '09:00'), durationMinutes: 60 }),
      appt({ id: 'b2', therapistId: 't2', scheduledAt: at('2026-10-02', '09:00'), durationMinutes: 30 }),
    ];
    const base = {
      appointments: busy,
      fromDate: '2026-10-02',
      days: 7,
      hours: { startHour: 9, endHour: 12 },
      slotMinutes: 30,
      lengthMinutes: 30,
      now,
      isClosed: () => false,
    };
    expect(firstAvailableSlot({ ...base, therapistIds: ['t1', 't2'] })).toEqual({ date: '2026-10-02', time: '09:30', therapistId: 't2' });
    expect(firstAvailableSlot({ ...base, therapistIds: ['t1'] })).toEqual({ date: '2026-10-02', time: '10:00', therapistId: 't1' });
    expect(firstAvailableSlot({ ...base, therapistIds: ['t1'], isClosed: (d) => d === '2026-10-02' })?.date).toBe('2026-10-03');
    expect(firstAvailableSlot({ ...base, therapistIds: ['t1'], ignoreAppointmentId: 'b1' })?.time).toBe('09:00');
  });
});

describe('working hours', () => {
  const clinic = { startHour: 9, endHour: 18 };
  const hours = { '4': [[540, 780], [840, 1080]] as [number, number][] }; // Thu 9–1, 2–6

  it('falls back to clinic hours, and treats a missing weekday as a day off', () => {
    expect(workingIntervals(null, '2026-10-01', clinic)).toEqual([{ start: 540, end: 1080 }]);
    expect(workingIntervals(hours, '2026-10-01', clinic)).toEqual([{ start: 540, end: 780 }, { start: 840, end: 1080 }]);
    expect(workingIntervals(hours, '2026-10-02', clinic)).toEqual([]);
  });

  it('keeps free time inside working hours only (the gap is the break)', () => {
    const gaps = freeGaps([], 't1', '2026-10-01', clinic, 30, { working: workingIntervals(hours, '2026-10-01', clinic) });
    expect(gaps).toEqual([{ start: 540, end: 780 }, { start: 840, end: 1080 }]);
    expect(withinWorking([{ start: 540, end: 780 }], 750, 30)).toBe(true);
    expect(withinWorking([{ start: 540, end: 780 }], 760, 30)).toBe(false);
  });

  it('validates the editor value like the server', () => {
    expect(workingHoursProblem(hours)).toBeNull();
    expect(workingHoursProblem({ '1': [[600, 540]] })).toMatch(/Monday: each start/);
    expect(workingHoursProblem({ '1': [[540, 700], [650, 800]] })).toMatch(/overlap/);
    expect(
      workingHoursProblem({ '1': [[0, 60], [70, 100], [110, 140], [150, 180], [190, 1440]] })
    ).toMatch(/no more than 3 breaks/);
  });

  it('public form: a therapist outside their hours counts as unavailable', () => {
    const custom = { t1: hours };
    // 13:30 Thursday: t1 on break, t2 (clinic hours) free -> not taken without preference.
    expect(isPublicSlotTaken('2026-10-01', 810, 30, [], ['t1', 't2'], null, custom, clinic)).toBe(false);
    expect(isPublicSlotTaken('2026-10-01', 810, 30, [], ['t1', 't2'], 't1', custom, clinic)).toBe(true);
    expect(isPublicSlotTaken('2026-10-01', 810, 30, [], ['t1'], null, custom, clinic)).toBe(true);
  });

  describe('slotHoursStatus', () => {
    const working = workingIntervals(hours, '2026-10-01', clinic); // 540-780, 840-1080 (9-13, 14-18)

    it('returns "ok" when slot is inside therapist shift', () => {
      // 10:00 (600) for 30m
      expect(slotHoursStatus({ minutes: 600, length: 30, working, clinicHours: clinic })).toBe('ok');
    });

    it('returns "outside_therapist" inside a break gap', () => {
      // 13:30 (810) for 30m is during break 13:00-14:00 (780-840)
      expect(slotHoursStatus({ minutes: 810, length: 30, working, clinicHours: clinic })).toBe('outside_therapist');
    });

    it('returns "outside_therapist" before the therapist shift starts (within clinic hours)', () => {
      const lateShift = [{ start: 660, end: 1080 }]; // 11:00 - 18:00
      // 9:30 (570) for 30m is before shift starts
      expect(slotHoursStatus({ minutes: 570, length: 30, working: lateShift, clinicHours: clinic })).toBe('outside_therapist');
    });

    it('returns "outside_clinic" when slot is before clinic opening or after clinic closing', () => {
      // 7:30 (450) is before 9:00
      expect(slotHoursStatus({ minutes: 450, length: 30, working, clinicHours: clinic })).toBe('outside_clinic');
      // 18:00 (1080) for 30m is after clinic closing (18:00)
      expect(slotHoursStatus({ minutes: 1080, length: 30, working, clinicHours: clinic })).toBe('outside_clinic');
    });

    it('returns "outside_therapist" when slot straddles shift end (within clinic hours)', () => {
      // 12:45 (765) for 30m ends at 795, past morning shift end 780, but within clinic hours
      expect(slotHoursStatus({ minutes: 765, length: 30, working, clinicHours: clinic })).toBe('outside_therapist');
    });

    it('returns "outside_clinic" when slot straddles clinic close', () => {
      // 17:45 (1065) for 30m ends at 1095, past clinic close 1080
      expect(slotHoursStatus({ minutes: 1065, length: 30, working, clinicHours: clinic })).toBe('outside_clinic');
    });

    it('handles therapist with null working hours (clinic hours default)', () => {
      const defaultWorking = workingIntervals(null, '2026-10-01', clinic);
      expect(slotHoursStatus({ minutes: 600, length: 30, working: defaultWorking, clinicHours: clinic })).toBe('ok');
      expect(slotHoursStatus({ minutes: 450, length: 30, working: defaultWorking, clinicHours: clinic })).toBe('outside_clinic');
    });

    it('handles therapist on a day off (empty working intervals)', () => {
      const dayOffWorking = workingIntervals(hours, '2026-10-02', clinic); // []
      expect(slotHoursStatus({ minutes: 600, length: 30, working: dayOffWorking, clinicHours: clinic })).toBe('outside_therapist');
      expect(slotHoursStatus({ minutes: 450, length: 30, working: dayOffWorking, clinicHours: clinic })).toBe('outside_clinic');
    });

    it('returns "ok" when therapist shift extends beyond clinic hours', () => {
      // custom 8-20 (480-1200) at 9-17 clinic
      const extendedShift = [{ start: 480, end: 1200 }];
      const clinic9to17 = { startHour: 9, endHour: 17 };
      // 8:30 (510) is outside clinic hours (9-17) but inside therapist shift -> 'ok'
      expect(slotHoursStatus({ minutes: 510, length: 30, working: extendedShift, clinicHours: clinic9to17 })).toBe('ok');
      // 7:00 (420) is outside both therapist shift and clinic hours -> 'outside_clinic'
      expect(slotHoursStatus({ minutes: 420, length: 30, working: extendedShift, clinicHours: clinic9to17 })).toBe('outside_clinic');
      // 20:30 (1230) is outside both -> 'outside_clinic'
      expect(slotHoursStatus({ minutes: 1230, length: 30, working: extendedShift, clinicHours: clinic9to17 })).toBe('outside_clinic');
    });

    it('returns "outside_clinic" for null-hours therapist outside clinic hours', () => {
      const clinic9to17 = { startHour: 9, endHour: 17 };
      const defaultWorking = workingIntervals(null, '2026-10-01', clinic9to17);
      // 8:00 (480) for 30m -> 'outside_clinic'
      expect(slotHoursStatus({ minutes: 480, length: 30, working: defaultWorking, clinicHours: clinic9to17 })).toBe('outside_clinic');
    });

    it('returns "outside_therapist" for custom 10-13 shift at 9:00 (inside clinic hours)', () => {
      const clinic9to17 = { startHour: 9, endHour: 17 };
      const customShift = [{ start: 600, end: 780 }]; // 10:00 - 13:00
      // 9:00 (540) for 30m is inside clinic hours (9-17) but outside therapist shift -> 'outside_therapist'
      expect(slotHoursStatus({ minutes: 540, length: 30, working: customShift, clinicHours: clinic9to17 })).toBe('outside_therapist');
    });
  });

  describe('bookableWindow', () => {
    it('widens clinic hours by bufferHours', () => {
      // buffer 3 on a 9-17 clinic -> 6-20
      expect(bookableWindow({ clinicHours: { startHour: 9, endHour: 17 }, bufferHours: 3, working: [] })).toEqual({
        startHour: 6,
        endHour: 20,
      });
    });

    it('returns clinic hours when bufferHours is 0', () => {
      // buffer 0 -> 9-17
      expect(bookableWindow({ clinicHours: { startHour: 9, endHour: 17 }, bufferHours: 0, working: [] })).toEqual({
        startHour: 9,
        endHour: 17,
      });
    });

    it('clamps to 0 and 24', () => {
      // clinic 1-23, buffer 3 -> 0-24
      expect(bookableWindow({ clinicHours: { startHour: 1, endHour: 23 }, bufferHours: 3, working: [] })).toEqual({
        startHour: 0,
        endHour: 24,
      });
    });

    it('widens further if therapist interval extends beyond buffer', () => {
      // therapist interval 5:30-21:10 (330 to 1270) widens to 5-22
      const working = [{ start: 5 * 60 + 30, end: 21 * 60 + 10 }];
      expect(bookableWindow({ clinicHours: { startHour: 9, endHour: 17 }, bufferHours: 3, working })).toEqual({
        startHour: 5,
        endHour: 22,
      });
    });

    it('leaves clinic +- buffer window when working is empty (day off)', () => {
      expect(bookableWindow({ clinicHours: { startHour: 9, endHour: 17 }, bufferHours: 2, working: [] })).toEqual({
        startHour: 7,
        endHour: 19,
      });
    });
  });
});

describe('repeat bookings', () => {
  it('plans sessions on the chosen weekdays, skipping closed days', () => {
    // Thu 1 Oct 2026; Mon/Wed/Fri, 5 sessions, Fri 2 Oct closed.
    expect(
      seriesDates({ startDate: '2026-10-01', weekdays: [1, 3, 5], count: 5, isClosed: (d) => d === '2026-10-02' })
    ).toEqual(['2026-10-05', '2026-10-07', '2026-10-09', '2026-10-12', '2026-10-14']);
    expect(seriesDates({ startDate: '2026-10-01', weekdays: [], count: 3 })).toEqual([]);
  });

  it('flags clashes, past times and off-hours per session', () => {
    const base = {
      appointments: [appt({ therapistId: 't1', scheduledAt: at('2026-10-05', '10:00'), durationMinutes: 30 })],
      therapistId: 't1',
      lengthMinutes: 30,
      slotMinutes: 30,
      now: localDateTime('2026-10-01', '12:00'),
      working: [{ start: 540, end: 780 }],
    };
    expect(seriesProblem({ ...base, date: '2026-10-05', time: '10:00' })).toBe('clash');
    expect(seriesProblem({ ...base, date: '2026-10-05', time: '10:30' })).toBeNull();
    expect(seriesProblem({ ...base, date: '2026-10-05', time: '13:00' })).toBe('off-hours');
    expect(seriesProblem({ ...base, date: '2026-10-01', time: '09:00' })).toBe('past');
  });
});

describe('drag helpers', () => {
  const hours = { startHour: 9, endHour: 12 };
  it('snaps drags to 15-minute steps and keeps blocks inside the day', () => {
    expect(snapMinutes(24, 1.6)).toBe(15);
    expect(snapMinutes(-50, 1.6)).toBe(-30);
    expect(dragTarget({ originalStart: 600, duration: 30, deltaPx: 48, pxPerMinute: 1.6, hours })).toBe(630);
    expect(dragTarget({ originalStart: 600, duration: 30, deltaPx: -500, pxPerMinute: 1.6, hours })).toBe(540);
    expect(dragTarget({ originalStart: 600, duration: 60, deltaPx: 500, pxPerMinute: 1.6, hours })).toBe(660);
  });

  it('auto-scrolls faster the closer a drag gets to an edge, not at all in the middle', () => {
    expect(edgeScrollSpeed(300, 0, 600)).toBe(0);
    expect(edgeScrollSpeed(30, 0, 600)).toBe(-8);
    expect(edgeScrollSpeed(-20, 0, 600)).toBe(-16);
    expect(edgeScrollSpeed(570, 0, 600)).toBe(8);
    expect(edgeScrollSpeed(700, 0, 600)).toBe(16);
    // A short area shrinks the zone so the middle third never scrolls.
    expect(edgeScrollSpeed(45, 0, 90)).toBe(0);
    expect(edgeScrollSpeed(0, 0, 0)).toBe(0);
  });

  it('resizes in steps, at least 15 minutes, not past closing', () => {
    expect(resizeTarget({ start: 600, originalDuration: 30, deltaPx: 24, pxPerMinute: 1.6, hours })).toBe(45);
    expect(resizeTarget({ start: 600, originalDuration: 30, deltaPx: -200, pxPerMinute: 1.6, hours })).toBe(15);
    expect(resizeTarget({ start: 690, originalDuration: 30, deltaPx: 400, pxPerMinute: 1.6, hours })).toBe(30);
  });

  it('allows a drop only into free, open, working, future time', () => {
    const column = [appt({ id: 'other', scheduledAt: at('2026-10-01', '10:00'), durationMinutes: 30 }), appt({ id: 'me', scheduledAt: at('2026-10-01', '09:00') })];
    const base = { columnAppointments: column, movingId: 'me', duration: 30, slotMinutes: 30, closed: false, isPast: false };
    expect(dropAllowed({ ...base, start: 570 })).toBe(true);
    expect(dropAllowed({ ...base, start: 585 })).toBe(false); // runs into 10:00
    expect(dropAllowed({ ...base, start: 540 })).toBe(true); // its own old slot
    expect(dropAllowed({ ...base, start: 630, working: [{ start: 540, end: 600 }] })).toBe(false);
    expect(dropAllowed({ ...base, start: 630, closed: true })).toBe(false);
    expect(dropAllowed({ ...base, start: 630, isPast: true })).toBe(false);
  });
});

describe('dayLoad', () => {
  const hours = { startHour: 9, endHour: 13 };
  const working = [{ start: 9 * 60, end: 13 * 60 }];
  const d = '2026-10-01';
  const at9 = (minutes: number, start = '09:00', id = 'x') => appt({ id, scheduledAt: at(d, start), durationMinutes: minutes });

  it('counts booked minutes against working time (other days: slot count)', () => {
    const list = [at9(60), appt({ id: 'y', scheduledAt: at(d, '11:00'), durationMinutes: 30, status: 'cancelled' })];
    expect(dayLoad(list, 't1', d, hours, 30, working)).toMatchObject({
      count: 1, bookedMinutes: 60, workingMinutes: 240, freeSlots: 6, ratio: 0.25, tone: 'normal', text: '6 free',
    });
  });

  it('today: free now, free from, almost full, fully booked, finished', () => {
    expect(dayLoad([], 't1', d, hours, 30, working, 9 * 60 + 5).text).toBe('7 free now');
    expect(dayLoad([at9(90)], 't1', d, hours, 30, working, 9 * 60).text).toBe('5 free from 10:30 AM');
    const almost = dayLoad([at9(210)], 't1', d, hours, 30, working, 9 * 60);
    expect(almost).toMatchObject({ text: '1 free from 12:30 PM', tone: 'busy' });
    expect(dayLoad([at9(240)], 't1', d, hours, 30, working, 9 * 60)).toMatchObject({ text: 'Fully booked', tone: 'full' });
    expect(dayLoad([], 't1', d, hours, 30, working, 13 * 60)).toMatchObject({ text: 'Finished today', tone: 'done' });
    expect(dayLoad([at9(60), { ...at9(30), id: 'x', status: 'no_show' }], 't1', d, hours, 30, working, 13 * 60).text).toBe('Finished · 1 seen');
  });

  it('today: on a break between two working intervals', () => {
    const split = [{ start: 9 * 60, end: 11 * 60 }, { start: 12 * 60, end: 13 * 60 }];
    expect(dayLoad([], 't1', d, hours, 30, split, 11 * 60 + 10).text).toBe('Break till 12:00 PM');
  });

  it('is amber (busy) from 70% booked or one slot left', () => {
    expect(dayLoad([at9(180)], 't1', d, hours, 30, working).tone).toBe('busy');
    expect(dayLoad([at9(210)], 't1', d, hours, 30, working)).toMatchObject({ tone: 'busy', text: '1 free' });
  });

  it('reads Off today / Day off / Closed with no bar', () => {
    expect(dayLoad([], 't1', d, hours, 30, [], 600)).toMatchObject({ text: 'Off today', ratio: null, tone: 'off' });
    expect(dayLoad([], 't1', d, hours, 30, [])).toMatchObject({ text: 'Day off' });
    expect(dayLoad([], 't1', d, hours, 30, working, undefined, true)).toMatchObject({ text: 'Closed', ratio: null });
  });
});

describe('workingIntervals with malformed hours', () => {
  it('treats a malformed day as not working instead of throwing', () => {
    const bad = { 4: 'x' } as unknown as Parameters<typeof workingIntervals>[0];
    expect(workingIntervals(bad, '2026-10-01', { startHour: 9, endHour: 18 })).toEqual([]);
    const mixed = { 4: [[540, 600], 'y'] } as unknown as Parameters<typeof workingIntervals>[0];
    expect(workingIntervals(mixed, '2026-10-01', { startHour: 9, endHour: 18 })).toEqual([{ start: 540, end: 600 }]);
  });
});

describe('displayHoursFor', () => {
  const clinicHours = { startHour: 9, endHour: 17 };
  const targetDate = '2026-10-15'; // Thursday of week Mon 2026-10-12 to Sun 2026-10-18

  it('widens the grid to a therapist shift that runs past clinic hours', () => {
    const res = displayHoursFor({
      clinicHours,
      appointments: [],
      mode: 'day',
      date: targetDate,
      slotMinutes: 30,
      therapistHours: [null, { 1: [[540, 840], [900, 1110]] }],
    });
    expect(res).toEqual({ startHour: 9, endHour: 19 });
  });

  it('adds the staff booking buffer on both sides, clamped to the day', () => {
    const base = { clinicHours, appointments: [], mode: 'day' as const, date: targetDate, slotMinutes: 30 };
    expect(displayHoursFor({ ...base, bufferHours: 3 })).toEqual({ startHour: 6, endHour: 20 });
    expect(displayHoursFor({ ...base, bufferHours: 12 })).toEqual({ startHour: 0, endHour: 24 });
    expect(displayHoursFor(base)).toEqual({ startHour: 9, endHour: 17 });
  });

  it('widens the grid when a 7:30 AM appointment falls in this week', () => {
    const appts = [
      appt({
        scheduledAt: at('2026-10-14', '07:30'), // Wednesday in the same week
        durationMinutes: 45,
      }),
    ];
    const res = displayHoursFor({
      clinicHours,
      appointments: appts,
      mode: 'week',
      date: targetDate,
      slotMinutes: 30,
    });
    expect(res).toEqual({ startHour: 7, endHour: 17 });
  });

  it('does not widen this week for an out-of-hours appointment in a different week', () => {
    const appts = [
      appt({
        scheduledAt: at('2026-09-15', '07:00'), // Different month/week
        durationMinutes: 60,
      }),
      appt({
        scheduledAt: at('2026-10-25', '20:00'), // Future week
        durationMinutes: 60,
      }),
    ];
    const res = displayHoursFor({
      clinicHours,
      appointments: appts,
      mode: 'week',
      date: targetDate,
      slotMinutes: 30,
    });
    expect(res).toEqual({ startHour: 9, endHour: 17 });
  });

  it('ignores cancelled appointments when expanding hours', () => {
    const appts = [
      appt({
        scheduledAt: at('2026-10-15', '06:00'),
        durationMinutes: 60,
        status: 'cancelled',
      }),
      appt({
        scheduledAt: at('2026-10-15', '21:00'),
        durationMinutes: 60,
        status: 'cancelled',
      }),
    ];
    const res = displayHoursFor({
      clinicHours,
      appointments: appts,
      mode: 'week',
      date: targetDate,
      slotMinutes: 30,
    });
    expect(res).toEqual({ startHour: 9, endHour: 17 });
  });

  it('uses only appointments passed for that day in day mode', () => {
    const dayAppts = [
      appt({
        scheduledAt: at('2026-10-15', '18:15'),
        durationMinutes: 30, // ends at 18:45 -> ceil to 19
      }),
    ];
    const res = displayHoursFor({
      clinicHours,
      appointments: dayAppts,
      mode: 'day',
      date: targetDate,
      slotMinutes: 30,
    });
    expect(res).toEqual({ startHour: 9, endHour: 19 });
  });
});


describe('clockTextMinutes', () => {
  it('reads the slot labels the public booking form saves', () => {
    expect(clockTextMinutes('10:30 AM')).toBe(10 * 60 + 30);
    expect(clockTextMinutes('2:00 PM')).toBe(14 * 60);
    expect(clockTextMinutes('12:00 PM')).toBe(12 * 60);
    expect(clockTextMinutes('12:15 am')).toBe(15);
    expect(clockTextMinutes('14:30')).toBe(14 * 60 + 30);
  });

  it('gives null for anything that is not a clock time', () => {
    expect(clockTextMinutes(null)).toBeNull();
    expect(clockTextMinutes('')).toBeNull();
    expect(clockTextMinutes('morning')).toBeNull();
    expect(clockTextMinutes('after 5')).toBeNull();
    expect(clockTextMinutes('13:00 PM')).toBeNull();
    expect(clockTextMinutes('10:75 AM')).toBeNull();
  });
});

describe('requestedSlotTime', () => {
  const request = { preferredDate: '2026-10-30', preferredTimeText: '10:00 AM', preferredTherapistId: 't1' };

  it('pre-selects the requested time when that therapist is free', () => {
    expect(requestedSlotTime(request, [], '2026-10-28', 30)).toBe('10:00');
  });

  it('gives nothing when the time is taken, unreadable, in the past, or no therapist is named', () => {
    const taken = [appt({ therapistId: 't1', scheduledAt: at('2026-10-30', '10:00') })];
    expect(requestedSlotTime(request, taken, '2026-10-28', 30)).toBeNull();
    expect(requestedSlotTime({ ...request, preferredTimeText: 'morning' }, [], '2026-10-28', 30)).toBeNull();
    expect(requestedSlotTime(request, [], '2026-11-02', 30)).toBeNull();
    expect(requestedSlotTime({ ...request, preferredTherapistId: null }, [], '2026-10-28', 30)).toBeNull();
  });

  it('is not blocked by a cancelled appointment or another therapist', () => {
    const others = [
      appt({ therapistId: 't1', scheduledAt: at('2026-10-30', '10:00'), status: 'cancelled' }),
      appt({ id: 'b', therapistId: 't2', scheduledAt: at('2026-10-30', '10:00') }),
    ];
    expect(requestedSlotTime(request, others, '2026-10-28', 30)).toBe('10:00');
  });
});

describe('firstAvailableSlot with a step and a time of day', () => {
  const base = {
    appointments: [] as Appointment[],
    therapistIds: ['t1'],
    fromDate: '2026-10-30',
    days: 3,
    hours: { startHour: 9, endHour: 18 },
    slotMinutes: 60,
    lengthMinutes: 60,
    now: new Date('2026-10-30T07:00:00'),
    isClosed: () => false,
  };

  it('offers start times every step, so a half-hour start after a 60-minute booking is found', () => {
    const booked = [appt({ therapistId: 't1', scheduledAt: at('2026-10-30', '09:00'), durationMinutes: 90 })];
    // hourly starts: 9:00 taken, 10:00 overlaps the 90-minute booking, so the first hourly start is 11:00;
    // every 30 minutes the first free start is 10:30
    expect(firstAvailableSlot({ ...base, appointments: booked })?.time).toBe('11:00');
    expect(firstAvailableSlot({ ...base, appointments: booked, stepMinutes: 30 })?.time).toBe('10:30');
  });

  it("keeps to the patient's part of the day, moving to the next day when it is full", () => {
    expect(firstAvailableSlot({ ...base, timeOfDay: 'afternoon' })?.time).toBe('12:00');
    expect(firstAvailableSlot({ ...base, timeOfDay: 'evening' })?.time).toBe('17:00');
    expect(firstAvailableSlot({ ...base, timeOfDay: 'evening', now: new Date('2026-10-30T17:30:00') })).toMatchObject({ date: '2026-10-31', time: '17:00' });
    expect(firstAvailableSlot({ ...base, timeOfDay: 'any' })?.time).toBe('09:00');
  });
});

describe('clinic hours with a midday closure', () => {
  const split = { startHour: 9, endHour: 20, operating: { '4': [[540, 780], [960, 1200]] } as import('./types').WorkingHours }; // Thursday 9-1, 4-8
  const THURSDAY = '2026-10-01';
  const FRIDAY = '2026-10-02';

  it('reads the clinic open intervals for a weekday, or one block when there is nothing for it', () => {
    expect(clinicIntervals(split, THURSDAY)).toEqual([{ start: 540, end: 780 }, { start: 960, end: 1200 }]);
    expect(clinicIntervals(split, FRIDAY)).toEqual([{ start: 540, end: 1200 }]);
    expect(clinicIntervals({ startHour: 9, endHour: 17 }, THURSDAY)).toEqual([{ start: 540, end: 1020 }]);
  });

  it('finds the closed stretch between sessions', () => {
    expect(clinicGaps(clinicIntervals(split, THURSDAY))).toEqual([{ start: 780, end: 960 }]);
    expect(clinicGaps([{ start: 540, end: 1020 }])).toEqual([]);
    expect(closureOverlapping(clinicIntervals(split, THURSDAY), 750, 60)).toEqual({ start: 780, end: 960 });
    expect(closureOverlapping(clinicIntervals(split, THURSDAY), 720, 60)).toBeNull(); // ends as it closes
  });

  it("a therapist with no hours of their own works the clinic's sessions, not the lunch break", () => {
    expect(workingIntervals(null, THURSDAY, split)).toEqual([{ start: 540, end: 780 }, { start: 960, end: 1200 }]);
    expect(workingIntervals(null, FRIDAY, split)).toEqual([{ start: 540, end: 1200 }]);
  });

  it('a therapist on their own hours across the gap is still outside clinic hours inside the closure', () => {
    const own = [{ start: 540, end: 1200 }];
    const clinicWorking = clinicIntervals(split, THURSDAY);
    const base = { working: own, clinicHours: split, clinicWorking };
    expect(slotHoursStatus({ minutes: 840, length: 30, ...base })).toBe('outside_clinic'); // 2 PM, closed
    expect(slotHoursStatus({ minutes: 750, length: 60, ...base })).toBe('outside_clinic'); // 12:30 for 60 min runs into 1 PM
    expect(slotHoursStatus({ minutes: 960, length: 30, ...base })).toBe('ok');
    // a therapist who has no hours of their own and a time in the closure
    expect(slotHoursStatus({ minutes: 840, length: 30, working: clinicWorking, clinicHours: split, clinicWorking })).toBe('outside_clinic');
  });

  it('a clinic with one block behaves as before', () => {
    expect(slotHoursStatus({ minutes: 480, length: 30, working: [{ start: 540, end: 1020 }], clinicHours: { startHour: 9, endHour: 17 } })).toBe('outside_clinic');
    expect(slotHoursStatus({ minutes: 600, length: 30, working: [{ start: 660, end: 1020 }], clinicHours: { startHour: 9, endHour: 17 } })).toBe('outside_therapist');
  });

  it('the public page offers no time that runs into the closure, but only for a clinic that set one', () => {
    const taken = (slotMinutes: number, length: number, hours: Parameters<typeof isPublicSlotTaken>[7]) =>
      isPublicSlotTaken(THURSDAY, slotMinutes, length, [], ['t1'], null, {}, hours);
    expect(taken(840, 60, split)).toBe(true); // 2 PM, closed
    expect(taken(750, 60, split)).toBe(true); // 12:30 + 60 crosses 1 PM
    expect(taken(720, 60, split)).toBe(false); // 12:00-1:00 fits before it closes
    expect(taken(960, 60, split)).toBe(false); // 4 PM
    expect(taken(840, 60, { startHour: 9, endHour: 20 })).toBe(false); // no operating hours: unchanged
  });
});

describe('monthDayState', () => {
  const clinicHours = { startHour: 9, endHour: 18 };
  const slotMinutes = 30;
  const noClosure = () => ({ closed: false, kind: 'weekday' as const, label: null });
  const holiday = (label: string) => () => ({ closed: true, kind: 'holiday' as const, label });

  const t1 = { id: 't1', active: true };
  const t2 = { id: 't2', active: true };
  const t3 = { id: 't3', active: true };

  // Working setup:
  // Tuesday (2026-11-03): only t1 works (9am–1pm)
  // Saturday (2026-11-07): t1, t2, and t3 all work (9am–5pm)
  // Wednesday (2026-11-04): only t2 works (9am–6pm)
  const workingSchedule = (id: string, day: string) => {
    if (day === '2026-11-03' && id === 't1') return [{ start: 540, end: 780 }];
    if (day === '2026-11-04' && id === 't2') return [{ start: 540, end: 1080 }];
    if (day === '2026-11-07') return [{ start: 540, end: 1020 }];
    return [];
  };

  const appointments: Appointment[] = [
    // Tuesday: 1 appt for t1
    appt({ id: 'a1', therapistId: 't1', scheduledAt: at('2026-11-03', '10:00') }),
    // Wednesday: 4 appts for t2
    appt({ id: 'a2', therapistId: 't2', scheduledAt: at('2026-11-04', '09:30') }),
    appt({ id: 'a3', therapistId: 't2', scheduledAt: at('2026-11-04', '11:00') }),
    appt({ id: 'a4', therapistId: 't2', scheduledAt: at('2026-11-04', '14:00') }),
    appt({ id: 'a5', therapistId: 't2', scheduledAt: at('2026-11-04', '16:00') }),
    // Wednesday cancelled appt (should not be counted)
    appt({ id: 'a6', therapistId: 't2', scheduledAt: at('2026-11-04', '17:00'), status: 'cancelled' }),
    // Saturday: 7 appts across t1, t2, t3
    appt({ id: 'a7', therapistId: 't1', scheduledAt: at('2026-11-07', '09:00') }),
    appt({ id: 'a8', therapistId: 't1', scheduledAt: at('2026-11-07', '10:00') }),
    appt({ id: 'a9', therapistId: 't2', scheduledAt: at('2026-11-07', '11:00') }),
    appt({ id: 'a10', therapistId: 't2', scheduledAt: at('2026-11-07', '14:00') }),
    appt({ id: 'a11', therapistId: 't3', scheduledAt: at('2026-11-07', '10:00') }),
    appt({ id: 'a12', therapistId: 't3', scheduledAt: at('2026-11-07', '12:00') }),
    appt({ id: 'a13', therapistId: 't3', scheduledAt: at('2026-11-07', '15:00') }),
  ];

  it('keeps booked counts and dot counts identical across the month regardless of which date is viewed', () => {
    // Build the month's appointment map as the component does from explicitSelectedIds
    const monthByDate = new Map<string, Appointment[]>();
    for (const a of appointments) {
      if (a.status === 'cancelled') continue;
      const d = a.scheduledAt.slice(0, 10);
      monthByDate.set(d, [...(monthByDate.get(d) ?? []), a]);
    }

    const baseOpts = {
      monthByDate,
      therapists: [t1, t2, t3],
      workingFor: workingSchedule,
      closedFor: noClosure,
      today: '2026-11-01',
      clinicHours,
      slotMinutes,
    };

    // Regardless of whether an admin clicked Tuesday (1 therapist working) or Saturday (3 therapists working),
    // calculating monthDayState for every day in the month yields the exact same booked counts:
    const tue = monthDayState('2026-11-03', baseOpts);
    const wed = monthDayState('2026-11-04', baseOpts);
    const sat = monthDayState('2026-11-07', baseOpts);

    expect(tue.booked).toBe(1);
    expect(wed.booked).toBe(4); // ignores cancelled a6
    expect(sat.booked).toBe(7);

    expect(loadDots(tue.booked)).toBe(1);
    expect(loadDots(wed.booked)).toBe(2);
    expect(loadDots(sat.booked)).toBe(3);
  });

  it('scopes dots and booked counts to the explicitly selected therapist when filtered', () => {
    // When filtered to t1 only:
    const t1Appointments = appointments.filter((a) => a.therapistId === 't1' && a.status !== 'cancelled');
    const monthByDate = new Map<string, Appointment[]>();
    for (const a of t1Appointments) {
      const d = a.scheduledAt.slice(0, 10);
      monthByDate.set(d, [...(monthByDate.get(d) ?? []), a]);
    }

    const t1Opts = {
      monthByDate,
      therapists: [t1],
      workingFor: workingSchedule,
      closedFor: noClosure,
      today: '2026-11-01',
      clinicHours,
      slotMinutes,
    };

    const tue = monthDayState('2026-11-03', t1Opts);
    const wed = monthDayState('2026-11-04', t1Opts);
    const sat = monthDayState('2026-11-07', t1Opts);

    // Tuesday: t1 has 1 appt
    expect(tue.booked).toBe(1);
    expect(loadDots(tue.booked)).toBe(1);

    // Wednesday: t1 has 0 appts (t2 has 4, but t1 is isolated)
    expect(wed.booked).toBe(0);
    expect(loadDots(wed.booked)).toBe(0);

    // Saturday: t1 has 2 appts
    expect(sat.booked).toBe(2);
    expect(loadDots(sat.booked)).toBe(1);
  });

  it('marks closed days with closed: true, hasFreeTime: false, while keeping booked count', () => {
    const res = monthDayState('2026-11-03', {
      appointments,
      therapists: [t1, t2, t3],
      workingFor: workingSchedule,
      closedFor: holiday('Diwali'),
      today: '2026-11-01',
      clinicHours,
      slotMinutes,
    });
    expect(res.closed.closed).toBe(true);
    expect(res.closed.label).toBe('Diwali');
    expect(res.hasFreeTime).toBe(false);
    expect(res.booked).toBe(1);
  });

  it('marks past days with hasFreeTime: false', () => {
    const res = monthDayState('2026-11-03', {
      appointments,
      therapists: [t1, t2, t3],
      workingFor: workingSchedule,
      closedFor: noClosure,
      today: '2026-11-05', // November 5th -> Nov 3rd is in the past
      clinicHours,
      slotMinutes,
    });
    expect(res.hasFreeTime).toBe(false);
    expect(res.booked).toBe(1);
  });

  it('evaluates hasFreeTime based on working therapists for that day', () => {
    // On Tuesday, t1 works 9:00-13:00 (540-780).
    // With 1 appointment 10:00-10:30, free gaps remain (9:00-10:00, 10:30-13:00).
    const freeRes = monthDayState('2026-11-03', {
      appointments,
      therapists: [t1, t2, t3],
      workingFor: workingSchedule,
      closedFor: noClosure,
      today: '2026-11-01',
      clinicHours,
      slotMinutes,
    });
    expect(freeRes.hasFreeTime).toBe(true);

    // If a day has no working therapists (e.g. Sunday 2026-11-08)
    const sundayRes = monthDayState('2026-11-08', {
      appointments,
      therapists: [t1, t2, t3],
      workingFor: () => [],
      closedFor: noClosure,
      today: '2026-11-01',
      clinicHours,
      slotMinutes,
    });
    expect(sundayRes.hasFreeTime).toBe(false);
  });
});

describe('nextAppointmentFor with a clinic country code', () => {
  it('matches the same person by local and international form', () => {
    const a = { id: 'a', status: 'confirmed', scheduledAt: '2099-01-01T10:00:00Z', patientPhone: '+971 50 123 4567' } as never;
    expect(nextAppointmentFor([a], { phone: '0501234567' }, new Date('2026-01-01'), '+971')?.id).toBe('a');
    expect(nextAppointmentFor([a], { phone: '0501234568' }, new Date('2026-01-01'), '+971')).toBeNull();
  });
});

describe('attendance warnings', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const on = (day: number, status: Appointment['status'], over: Partial<Appointment> = {}) =>
    ({ id: `d${day}`, status, scheduledAt: `2026-11-${String(day).padStart(2, '0')}T10:00:00Z`, visitId: null, ...over }) as Appointment;
  const level = (rows: Appointment[]) => attendanceLevel(summariseAttendance(rows, now));

  it('stays quiet about one cancellation and warns by no-shows first', () => {
    expect(level([on(1, 'arrived'), on(2, 'cancelled')])).toBeNull();
    expect(level([on(1, 'no_show')])).toBe('medium');
    expect(level([on(1, 'no_show'), on(2, 'no_show')])).toBe('high');
  });

  it('needs three cancellations that outnumber the visits attended', () => {
    expect(level([on(1, 'cancelled'), on(2, 'cancelled'), on(3, 'cancelled')])).toBe('low');
    const mostlyComes = [1, 4, 7].map((d) => on(d, 'cancelled')).concat([2, 3, 5, 6].map((d) => on(d, 'arrived')));
    expect(level(mostlyComes)).toBeNull();
  });

  it('counts a cancelled repeat booking once', () => {
    const series = [1, 2, 3].map((d) => on(d, 'cancelled', { seriesId: 's1' }));
    expect(summariseAttendance(series, now).cancelled).toBe(1);
  });

  it('forgets lapses after three attended visits in a row', () => {
    const rows = [on(1, 'no_show'), on(2, 'no_show'), on(3, 'arrived'), on(4, 'arrived'), on(5, 'arrived')];
    expect(level(rows)).toBeNull();
    expect(level([...rows, on(6, 'no_show')])).toBe('medium');
  });
});

describe('upcomingBookings', () => {
  it('counts only this therapist’s bookings still to come', () => {
    const now = Date.parse('2026-12-31T06:00:00Z');
    const at = (therapistId: string, scheduledAt: string, status = 'scheduled') => ({ therapistId, scheduledAt, status }) as never;
    const list = [
      at('t1', '2026-12-31T05:00:00Z'),
      at('t1', '2026-12-31T07:00:00Z'),
      at('t1', '2027-01-02T07:00:00Z', 'cancelled'),
      at('t1', '2027-01-02T08:00:00Z', 'no_show'),
      at('t2', '2027-01-02T08:00:00Z'),
    ];
    expect(upcomingBookings(list, 't1', now)).toBe(1);
  });
});
