import { afterEach, describe, expect, it } from 'vitest';
import { zoneDifference, zonePlace, zoneQuestion } from './deviceZone';

const tz = process.env.TZ;
afterEach(() => {
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});
const at = new Date('2026-12-31T15:00:00Z');

describe('a device in another time zone than the clinic', () => {
  it('says nothing when both show the same time, whatever the zone is called', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(zoneDifference({ timezone: 'Asia/Kolkata' }, at)).toBeNull();
    expect(zoneDifference({ timezone: 'Asia/Calcutta' }, at)).toBeNull();
    expect(zoneDifference({ timezone: null }, at)).toBeNull();
    expect(zoneQuestion({ timezone: 'Asia/Kolkata' }, at)).toBeNull();
  });

  it('names both places and gives the time at the clinic before saving', () => {
    process.env.TZ = 'America/New_York';
    expect(zoneDifference({ timezone: 'Asia/Kolkata' }, at)).toEqual({ device: 'New York', clinic: 'Kolkata' });
    const q = zoneQuestion({ timezone: 'Asia/Kolkata' }, at)!;
    expect(q.message).toMatch(/10:00\s?am here is .*31 Dec.*8:30\s?pm at the clinic/i);
  });

  it('follows summer time: two zones can agree for part of the year', () => {
    process.env.TZ = 'Europe/London';
    expect(zoneDifference({ timezone: 'UTC' }, new Date('2026-12-01T10:00:00Z'))).toBeNull();
    expect(zoneDifference({ timezone: 'UTC' }, new Date('2026-07-01T10:00:00Z'))).not.toBeNull();
  });

  it('shortens a zone to its place', () => {
    expect(zonePlace('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });
});
