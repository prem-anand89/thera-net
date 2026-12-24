import { describe, expect, it } from 'vitest';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import type { AttendanceSession, TrackingEntry } from '@/services/attendanceService';
import { attendanceRows, dayGroup, type LeaveToday } from './attendanceRows';

const IST = { timezone: 'Asia/Kolkata' } as Clinic;
const person = (id: string, name: string, working = true): LeavePerson => ({
  key: `t:${id}`, label: name, therapistId: id, kind: 'therapist', color: '#468adb', userId: null,
  workingOn: () => (working ? [{ start: 9 * 60, end: 17 * 60 }] : []),
  closedOn: () => false,
});
const staff = (id: string, name: string): LeavePerson => ({ ...person(id, name), key: `s:${id}`, therapistId: undefined, staffId: id });
const session = (o: Partial<AttendanceSession> & { personId: string; startedAt: string }): AttendanceSession => ({
  sessionId: `s-${o.personId}`, kind: 'therapist', name: '', source: 'login', atDesk: false, endedAt: null, endKind: null,
  needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null,
  edited: false, pendingRequest: null, ...o,
});
// 2026-12-21 is the clinic's day; 9:00 IST is 03:30Z.
const NOW = new Date('2026-12-21T05:00:00Z'); // 10:30 IST
const noLeave = () => null;
const run = (people: LeavePerson[], sessions: AttendanceSession[], extra: Partial<Parameters<typeof attendanceRows>[0]> = {}) =>
  attendanceRows({ people, tracking: [], sessions, leaveOn: noLeave, now: NOW, clinic: IST, ...extra });

describe('attendanceRows', () => {
  it('reads the seven statuses, in order not in, late, in/at desk, left, on leave, off', () => {
    const people = [person('a', 'Sama'), person('b', 'Arjun'), person('c', 'Sana'), staff('d', 'Priya'), staff('e', 'Meena'), staff('f', 'Ramesh'), person('g', 'Kiran'), person('h', 'Zed', false)];
    const sessions = [
      session({ personId: 'a', startedAt: '2026-12-21T03:30:00Z' }),
      session({ personId: 'b', startedAt: '2026-12-21T03:40:00Z', source: 'desk_pin' }),
      session({ personId: 'c', startedAt: '2026-12-21T04:05:00Z' }),
      session({ personId: 'd', kind: 'staff', startedAt: '2026-12-21T03:32:00Z', source: 'desk_pin', atDesk: true }),
      session({ personId: 'e', kind: 'staff', startedAt: '2026-12-21T03:25:00Z', endedAt: '2026-12-21T03:32:00Z', endKind: 'handover', source: 'desk_pin' }),
    ];
    const leave = (k: string): LeaveToday | null => (k === 's:f' ? { part: 'full', label: 'Casual (CL)' } : null);
    const rows = run(people, sessions, { leaveOn: leave });
    expect(rows.map((r) => [r.name, r.status])).toEqual([
      ['Kiran', 'not_in'], ['Sana', 'late'], ['Arjun', 'in'], ['Priya', 'at_desk'], ['Sama', 'in'], ['Meena', 'left'], ['Ramesh', 'on_leave'], ['Zed', 'off'],
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by.Sama.how).toBe('Clocked in on their phone');
    expect(by.Arjun.how).toBe('PIN at the desk');
    expect(by.Meena.how).toBe('Handed over');
    expect(by.Ramesh.how).toBe('Casual (CL) approved');
    expect(by.Kiran.how).toBe('Shift starts 9:00 AM');
    expect(by.Meena.outAt).toBe('2026-12-21T03:32:00Z');
  });

  it('late is more than the grace after the shift start: 9:08 is in with grace 10, late with grace 5', () => {
    const s = [session({ personId: 'a', startedAt: '2026-12-21T03:38:00Z' })];
    expect(run([person('a', 'A')], s, { clinic: { ...IST, attendanceLateGraceMin: 10 } as Clinic })[0].status).toBe('in');
    expect(run([person('a', 'A')], s, { clinic: { ...IST, attendanceLateGraceMin: 5 } as Clinic })[0].status).toBe('late');
    expect(run([person('a', 'A')], s)[0].status).toBe('in');
  });

  it('an untracked person is never late or not in yet', () => {
    const tracking: TrackingEntry[] = [{ kind: 'therapist', personId: 'a', tracked: false, explicit: true, firstSessionDay: null }, { kind: 'therapist', personId: 'b', tracked: false, explicit: true, firstSessionDay: null }];
    const rows = run([person('a', 'A'), person('b', 'B')], [session({ personId: 'b', startedAt: '2026-12-21T04:30:00Z' })], { tracking });
    expect(rows.find((r) => r.name === 'A')).toMatchObject({ status: 'off', tracked: false });
    expect(rows.find((r) => r.name === 'B')).toMatchObject({ status: 'in', tracked: false });
  });

  it('a night shift that began yesterday is still in, and not late', () => {
    const rows = run([person('a', 'A')], [session({ personId: 'a', startedAt: '2026-12-20T16:30:00Z' })]);
    expect(rows[0].status).toBe('in');
  });

  it('reads today in the clinic zone, never the device zone', () => {
    // 2026-12-21T19:00Z is 00:30 on 22 Dec in the clinic (+05:30), whatever the device zone says.
    const now = new Date('2026-12-21T19:00:00Z');
    const yesterday = session({ personId: 'a', startedAt: '2026-12-21T05:00:00Z', endedAt: '2026-12-21T10:00:00Z' });
    const today = session({ personId: 'b', startedAt: '2026-12-21T18:40:00Z' });
    const rows = run([person('a', 'A'), person('b', 'B')], [yesterday, today], { now });
    expect(rows.find((r) => r.name === 'A')?.inAt).toBeNull();
    expect(rows.find((r) => r.name === 'B')?.status).toBe('in');
  });

  it('shows an off-day session as extra and an auto-closed one as needing a check', () => {
    const rows = run(
      [person('a', 'A', false), person('b', 'B')],
      [
        session({ personId: 'a', startedAt: '2026-12-21T04:00:00Z', offDay: true }),
        session({ personId: 'b', startedAt: '2026-12-21T03:30:00Z', endedAt: '2026-12-21T04:00:00Z', needsCheck: true, endKind: 'auto' }),
      ]
    );
    expect(rows.find((r) => r.name === 'A')).toMatchObject({ status: 'in', how: 'Day off, extra' });
    expect(rows.find((r) => r.name === 'B')).toMatchObject({ status: 'left', how: 'Auto-closed, please check' });
  });

  it('says how many minutes late, and keeps it after they leave', () => {
    const rows = run([person('a', 'A'), person('b', 'B')], [
      session({ personId: 'a', startedAt: '2026-12-21T03:55:00Z', endedAt: '2026-12-21T04:30:00Z' }),
      session({ personId: 'b', startedAt: '2026-12-21T03:35:00Z' }),
    ]);
    expect(rows.find((r) => r.name === 'A')).toMatchObject({ status: 'left', lateMin: 25 });
    expect(rows.find((r) => r.name === 'B')).toMatchObject({ status: 'in', lateMin: 0 });
  });

  it('with the morning off, someone is expected from the middle of the shift', () => {
    const leaveOn = (): LeaveToday => ({ part: 'am', label: 'Casual (CL)' });
    const [r] = run([person('a', 'A')], [], { leaveOn });
    expect(r).toMatchObject({ status: 'not_in', dueAt: '2026-12-21T07:30:00.000Z', leaveNote: 'Morning off' }); // 1:00 PM
    expect(dayGroup(r, NOW, 10)).toBe('soon');
    const [came] = run([person('a', 'A')], [session({ personId: 'a', startedAt: '2026-12-21T07:32:00Z' })], { leaveOn, now: new Date('2026-12-21T08:00:00Z') });
    expect(came).toMatchObject({ status: 'in', lateMin: 0 });
  });

  it('a half day follows the working minutes, so a split shift is expected back at its second half', () => {
    const split = { ...person('a', 'A'), workingOn: () => [{ start: 9 * 60, end: 13 * 60 }, { start: 17 * 60, end: 21 * 60 }] };
    const [am] = run([split], [], { leaveOn: () => ({ part: 'am', label: 'Casual (CL)' }) });
    expect(am).toMatchObject({ dueAt: '2026-12-21T11:30:00.000Z', dueEnd: '2026-12-21T15:30:00.000Z' }); // 5 PM to 9 PM
    const [pm] = run([split], [], { leaveOn: () => ({ part: 'pm', label: 'Casual (CL)' }) });
    expect(pm).toMatchObject({ dueAt: '2026-12-21T03:30:00.000Z', dueEnd: '2026-12-21T07:30:00.000Z', leaveNote: 'Afternoon off' }); // 9 AM to 1 PM
  });

  it('groups: still to come until the grace runs out, then not in yet', () => {
    const [r] = run([person('a', 'A')], []);
    expect(dayGroup(r, new Date('2026-12-21T03:00:00Z'), 10)).toBe('soon');
    expect(dayGroup(r, new Date('2026-12-21T03:40:00Z'), 10)).toBe('soon');
    expect(dayGroup(r, new Date('2026-12-21T03:41:00Z'), 10)).toBe('missing');
    const [off] = run([person('a', 'A', false)], []);
    expect(dayGroup(off, NOW, 10)).toBe('away');
  });
});
