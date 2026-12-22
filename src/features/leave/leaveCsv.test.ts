import { describe, expect, it } from 'vitest';
import type { LeaveRequest } from '@/domain/leave';
import { leaveCsv, leaveFilename } from './leaveCsv';

const r = (o: Partial<LeaveRequest>): LeaveRequest => ({
  id: 'r1', clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'casual', startDate: '2026-12-21', endDate: '2026-12-22', days: 2,
  dayList: [], reason: 'Family', status: 'approved', requestedBy: null, decidedBy: null, decidedAt: null, createdAt: 'x', ...o,
});

describe('leaveCsv', () => {
  it('has a header and one row per request, oldest first, with a half day as 0.5', () => {
    const csv = leaveCsv([r({ id: 'b', startDate: '2026-12-30', endDate: '2026-12-30', days: 0.5, askedAtDesk: true, status: 'pending' }), r({})], () => 'Asha', true);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Name,Type,Status,First day,Last day,Days,Reason,Asked at the desk,Note on a decision');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('2026-12-21');
    expect(lines[2]).toContain('0.5');
    expect(lines[2]).toContain('Yes');
    expect(lines[2]).toContain('Waiting for approval');
  });

  it('quotes commas and guards a reason that starts like a formula', () => {
    const csv = leaveCsv([r({ reason: '=SUM(A1)', decisionNote: 'Sorry, busy' })], () => 'Asha', true);
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain('"Sorry, busy"');
  });

  it('names the file by the day', () => {
    expect(leaveFilename('2026-12-20')).toBe('leave-2026-12-20.csv');
  });
});
