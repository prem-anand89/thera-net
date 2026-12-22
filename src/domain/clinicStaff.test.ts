import { describe, expect, it } from 'vitest';
import type { Clinic, ShiftTemplate, Therapist } from '@/domain/types';
import {
  clashesWithActiveTherapist,
  staffRoleLabel,
  staffTemplateUsageNames,
  staffWeeklyHours,
  type ClinicStaff,
  type StaffShiftSchedule,
} from './clinicStaff';

const baseClinic = {
  id: 'c1',
  name: 'Physio Clinic',
  invoicePrefix: 'BM',
  bookingStartHour: 9,
  bookingEndHour: 17,
  closedWeekdays: [0],
} as Clinic;

const templates: ShiftTemplate[] = [
  {
    id: 'tpl-gen',
    clinicId: 'c1',
    name: 'General',
    startMinute: 9 * 60,
    endMinute: 17 * 60,
    breakDurationMinutes: 60,
    defaultBreakStartMinute: 13 * 60,
    active: true,
    updatedAt: '',
  },
  {
    id: 'tpl-morn',
    clinicId: 'c1',
    name: 'Morning',
    startMinute: 9 * 60,
    endMinute: 14 * 60,
    breakDurationMinutes: 0,
    defaultBreakStartMinute: null,
    active: true,
    updatedAt: '',
  },
];

describe('clinicStaff domain helpers', () => {
  it('detects active therapist name clashes case- and whitespace-insensitively while ignoring inactive therapists', () => {
    const therapists: Pick<Therapist, 'id' | 'name' | 'active'>[] = [
      { id: 't1', name: 'Dr. Kiran Balla', active: true },
      { id: 't2', name: 'Priya Former', active: false },
    ];

    expect(clashesWithActiveTherapist('  dr.  kiran balla ', therapists)?.id).toBe('t1');
    expect(clashesWithActiveTherapist('Priya Former', therapists)).toBeNull();
    expect(clashesWithActiveTherapist('Ramesh', therapists)).toBeNull();
    expect(clashesWithActiveTherapist('   ', therapists)).toBeNull();
  });

  it('computes staffWeeklyHours from templates, custom hours, off days, and clinic defaults', () => {
    const schedule: StaffShiftSchedule = {
      mon: { kind: 'template', templateId: 'tpl-gen' }, // 7h (8h - 1h break)
      tue: { kind: 'template', templateId: 'tpl-morn' }, // 5h
      wed: { kind: 'custom', startMinute: 10 * 60, endMinute: 14 * 60 }, // 4h
      thu: { kind: 'off' }, // 0h
      fri: { kind: 'off' }, // 0h
      sat: { kind: 'off' }, // 0h
    };
    const res = staffWeeklyHours(schedule, templates, baseClinic);
    expect(res.totalHours).toBe(16);
    expect(res.activeDays).toBe(3);
    expect(res.usesClinicDefault).toBe(false);

    // Empty schedule falls back to clinic opening hours (Mon–Sat 9-5 = 6 * 8h = 48h, Sun closed)
    const fallback = staffWeeklyHours({}, templates, baseClinic);
    expect(fallback.totalHours).toBe(48);
    expect(fallback.activeDays).toBe(6);
    expect(fallback.usesClinicDefault).toBe(true);
  });

  it('lists active support staff using a given shift template', () => {
    const staff: ClinicStaff[] = [
      {
        id: 's1',
        clinicId: 'c1',
        userId: null,
        name: 'Ramesh',
        roleKind: 'housekeeping',
        phone: null,
        joinedDate: null,
        shiftSchedule: { mon: { kind: 'template', templateId: 'tpl-morn' } },
        active: true,
        deleted: false,
        updatedAt: '',
      },
      {
        id: 's2',
        clinicId: 'c1',
        userId: null,
        name: 'Inactive Helper',
        roleKind: 'attendant',
        phone: null,
        joinedDate: null,
        shiftSchedule: { mon: { kind: 'template', templateId: 'tpl-morn' } },
        active: false,
        deleted: false,
        updatedAt: '',
      },
    ];
    expect(staffTemplateUsageNames('tpl-morn', staff)).toEqual(['Ramesh']);
    expect(staffRoleLabel('front_desk')).toBe('Front desk');
    expect(staffRoleLabel('housekeeping')).toBe('Housekeeping');
  });
});

