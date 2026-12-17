import { describe, expect, it } from 'vitest';
import { todayLine } from './todayLine';

const ok = { statusDetail: 'Active', tone: 'ok' as const, lastSeen: 'Last seen 12 Dec' };
const hours = [{ start: 540, end: 1020 }];

describe('todayLine', () => {
  it('says the account status first when the account is not active', () => {
    expect(todayLine({ row: { statusDetail: 'Invited 8 Dec · not signed in yet', tone: 'wait', lastSeen: null }, workingOn: hours, closed: false, leave: [] })).toEqual({ text: 'Invited 8 Dec · not signed in yet', tone: 'wait' });
    expect(todayLine({ row: { statusDetail: 'Inactive', tone: 'off', lastSeen: null }, workingOn: hours, closed: false, leave: [] }).text).toBe('Inactive');
  });
  it('shows last seen for someone not on a roster', () => {
    expect(todayLine({ row: ok, workingOn: null, closed: false, leave: [] }).text).toBe('Last seen 12 Dec');
    expect(todayLine({ row: { ...ok, lastSeen: null }, workingOn: null, closed: false, leave: [] }).text).toBe('Active');
  });
  it('leave wins over hours, a full day over a half', () => {
    expect(todayLine({ row: ok, workingOn: hours, closed: false, leave: ['full'] })).toEqual({ text: 'On leave today', tone: 'away' });
    expect(todayLine({ row: ok, workingOn: hours, closed: false, leave: ['am', 'pm'] }).text).toBe('On leave today');
    expect(todayLine({ row: ok, workingOn: hours, closed: false, leave: ['am'] }).text).toBe('Morning off today');
    expect(todayLine({ row: ok, workingOn: hours, closed: false, leave: ['pm'] }).text).toBe('Afternoon off today');
  });
  it('closed and off days, then the hours span', () => {
    expect(todayLine({ row: ok, workingOn: hours, closed: true, leave: [] }).text).toBe('Clinic closed today');
    expect(todayLine({ row: ok, workingOn: [], closed: false, leave: [] }).text).toBe('Off today');
    expect(todayLine({ row: ok, workingOn: [{ start: 540, end: 780 }, { start: 840, end: 1020 }], closed: false, leave: [] }).text).toBe('Working today · 9:00 AM – 5:00 PM');
  });

  it('a login not seen for days is grey, one seen today stays green', () => {
    const row = { statusDetail: 'Active', tone: 'ok' as const, lastSeen: 'Last seen 11 Dec' };
    const now = Date.parse('2026-12-18T10:00:00Z');
    expect(todayLine({ row, workingOn: null, closed: false, leave: [], lastSeenAt: '2026-12-11T09:00:00Z', nowMs: now }).tone).toBe('off');
    expect(todayLine({ row, workingOn: null, closed: false, leave: [], lastSeenAt: '2026-12-18T08:00:00Z', nowMs: now }).tone).toBe('ok');
    expect(todayLine({ row, workingOn: null, closed: false, leave: [] }).tone).toBe('ok');
  });
});
