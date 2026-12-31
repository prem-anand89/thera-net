import { describe, expect, it } from 'vitest';
import { domainToRow, rowToDomain } from './rowMapping';
import type { AppointmentRequest, Clinic, Therapist } from '@/domain/types';

describe('rowMapping (Phase 1.5 Therapist.joinedDate)', () => {
  it('maps therapist joined_date to joinedDate and round-trips back to joined_date', () => {
    const fromServer = rowToDomain<Therapist>({
      id: 'th-1',
      clinic_id: 'c-1',
      name: 'Dr. Anita',
      active: true,
      joined_date: '2026-06-15',
      updated_at: '2026-12-14T00:00:00Z',
    });
    expect(fromServer.joinedDate).toBe('2026-06-15');
    expect(domainToRow({ ...fromServer }).joined_date).toBe('2026-06-15');
  });

  it('omits joined_date when joinedDate is not present on pre-migration Therapist objects', () => {
    const local: Therapist = {
      id: 'th-2',
      clinicId: 'c-1',
      name: 'Dr. Kiran',
      active: true,
      updatedAt: '2026-12-14T00:00:00Z',
    };
    const row = domainToRow({ ...local });
    expect('joined_date' in row).toBe(false);
  });
});

describe('rowMapping (early access on clinics)', () => {
  it('is read from the server and never sent back', () => {
    const c = rowToDomain<Clinic>({ id: 'c-1', early_access: true, updated_at: '2026-12-25T00:00:00Z' });
    expect(c.earlyAccess).toBe(true);
    expect('early_access' in domainToRow({ ...c })).toBe(false);
  });
});

describe('rowMapping (attendance settings on clinics)', () => {
  it('round-trips the buffer, last-chance and late-grace minutes', () => {
    const c = rowToDomain<Clinic>({
      id: 'c-1',
      attendance_buffer_min: 45,
      attendance_last_chance_min: 90,
      attendance_late_grace_min: 5,
      updated_at: '2026-12-19T00:00:00Z',
    });
    expect(c.attendanceBufferMin).toBe(45);
    expect(c.attendanceLastChanceMin).toBe(90);
    expect(c.attendanceLateGraceMin).toBe(5);
    const row = domainToRow({ ...c });
    expect(row.attendance_buffer_min).toBe(45);
    expect(row.attendance_last_chance_min).toBe(90);
    expect(row.attendance_late_grace_min).toBe(5);
  });

  it('round-trips the comp-off expiry days', () => {
    const c = rowToDomain<Clinic>({ id: 'c-1', comp_off_expiry_days: 60, updated_at: '2026-12-19T00:00:00Z' });
    expect(c.compOffExpiryDays).toBe(60);
    expect(domainToRow({ ...c }).comp_off_expiry_days).toBe(60);
  });

  it('round-trips the minimum therapists in, null included', () => {
    const c = rowToDomain<Clinic>({ id: 'c-1', min_therapists_in: 3, updated_at: '2026-12-22T00:00:00Z' });
    expect(c.minTherapistsIn).toBe(3);
    expect(domainToRow({ ...c }).min_therapists_in).toBe(3);
    const off = rowToDomain<Clinic>({ id: 'c-1', min_therapists_in: null, updated_at: '2026-12-22T00:00:00Z' });
    expect(off.minTherapistsIn).toBeNull();
    expect(domainToRow({ ...off }).min_therapists_in).toBeNull();
  });
});

describe('rowMapping (enquiry columns on appointment_requests)', () => {
  it('maps the enquiry columns to camelCase', () => {
    const r = rowToDomain<AppointmentRequest>({
      id: 'r1',
      kind: 'general',
      referring_source_id: 's1',
      topic: 'fees',
      contact_mode: 'whatsapp',
      first_contact_at: '2026-12-19T10:00:00Z',
      last_contact_result: 'no_reply',
      last_contact_at: '2026-12-19T10:00:00Z',
      last_contact_by: 'u1',
      last_contact_note: 'Voicemail',
      follow_up_on: '2026-12-21',
      closed_reason: 'cost',
      closed_note: null,
      closed_at: null,
      closed_by: null,
    });
    expect(r).toMatchObject({
      kind: 'general', referringSourceId: 's1', topic: 'fees', contactMode: 'whatsapp', firstContactAt: '2026-12-19T10:00:00Z',
      lastContactResult: 'no_reply', lastContactBy: 'u1', lastContactNote: 'Voicemail', followUpOn: '2026-12-21', closedReason: 'cost',
    });
  });
});
