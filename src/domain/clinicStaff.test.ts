import { describe, expect, it } from 'vitest';
import type { Therapist } from './types';
import {
  clashesWithActiveTherapist,
  staffRoleLabel,
  staffTemplateUsageNames,
  type ClinicStaff,
} from './clinicStaff';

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

