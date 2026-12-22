import { describe, expect, it } from 'vitest';
import type { Appointment } from '@/domain/types';
import type { LeaveRequest } from '@/domain/leave';
import { alsoAwayNames, bookedOnLeave } from './leaveImpact';

const ZONE = 'Asia/Kolkata';
const appt = (id: string, iso: string, o: Partial<Appointment> = {}): Appointment =>
  ({ id, therapistId: 't1', patientName: id, status: 'confirmed', scheduledAt: iso, ...o }) as unknown as Appointment;
const shift = () => [{ start: 9 * 60, end: 17 * 60 }]; // midpoint 13:00
const leave = (part: 'am' | 'pm' | 'full') => ({ therapistId: 't1', dayList: [{ date: '2026-12-22', part }] });

describe('bookedOnLeave', () => {
  it('a morning half day finds a 10:00 appointment and not a 15:00 one', () => {
    const list = [appt('ten', '2026-12-22T04:30:00Z'), appt('three', '2026-12-22T09:30:00Z')];
    expect(bookedOnLeave(leave('am'), list, ZONE, shift).map((a) => a.id)).toEqual(['ten']);
    expect(bookedOnLeave(leave('pm'), list, ZONE, shift).map((a) => a.id)).toEqual(['three']);
    expect(bookedOnLeave(leave('full'), list, ZONE, shift)).toHaveLength(2);
  });
  it('splits at 1:00 PM when there is no shift', () => {
    const list = [appt('noon', '2026-12-22T06:30:00Z'), appt('two', '2026-12-22T08:30:00Z')];
    expect(bookedOnLeave(leave('am'), list, ZONE, undefined).map((a) => a.id)).toEqual(['noon']);
  });
  it('ignores a visited, cancelled, or another therapist\'s appointment', () => {
    const list = [appt('v', '2026-12-22T04:30:00Z', { visitId: 'x' }), appt('c', '2026-12-22T04:30:00Z', { status: 'cancelled' }), appt('o', '2026-12-22T04:30:00Z', { therapistId: 't2' })];
    expect(bookedOnLeave(leave('full'), list, ZONE, shift)).toEqual([]);
  });
  it('support staff leave has nothing to move', () => {
    expect(bookedOnLeave({ therapistId: null, dayList: [{ date: '2026-12-22', part: 'full' }] }, [appt('a', '2026-12-22T04:30:00Z')], ZONE, shift)).toEqual([]);
  });
});

describe('alsoAwayNames', () => {
  const r = (id: string, status: LeaveRequest['status'], date: string) => ({ id, status, dayList: [{ date, part: 'full' }] }) as unknown as LeaveRequest;
  it('lists other approved leave on the same days once, ignoring pending others and itself', () => {
    const mine = r('a', 'pending', '2026-12-23');
    const rows = [mine, r('b', 'approved', '2026-12-23'), r('c', 'approved', '2026-12-23'), r('d', 'pending', '2026-12-23'), r('e', 'approved', '2026-12-30')];
    const nameOf = (x: LeaveRequest) => (x.id === 'b' || x.id === 'c' ? 'Sama' : 'Other');
    expect(alsoAwayNames(mine, rows, nameOf)).toEqual(['Sama']);
  });
});
