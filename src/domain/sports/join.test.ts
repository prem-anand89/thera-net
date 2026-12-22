import { describe, expect, it } from 'vitest';
import { externalRow, joinedAtPhase, joinedOn, markJoined } from './join';
import type { PathwayRecord } from './pathway';
import { readMeasures } from './readMeasure';
import { note, tests } from './__fixtures__/aclEpisode';

const record = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', attachedAt: '2026-12-10T00:00:00Z',
  milestones: [], events: [], ...over,
});

describe('externalRow', () => {
  it('builds an outside row with its own date and the measure unit', () => {
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-11-20', right: 140, left: 160 })).toEqual({
      measureId: 'acl.hop.single', unit: 'cm', source: 'external', date: '2026-11-20',
      right: { value: 140 }, left: { value: 160 },
    });
  });
  it('needs a known test, a full real date and at least one number', () => {
    expect(externalRow({ measureId: 'nope', date: '2026-11-20', right: 1 })).toBeNull();
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-11', right: 1 })).toBeNull();
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-02-31', right: 1 })).toBeNull();
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-11-20' })).toBeNull();
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-11-20', right: -3 })).toBeNull();
  });
  it('refuses a date after today (the newest reading wins in the gates)', () => {
    expect(externalRow({ measureId: 'acl.hop.single', date: '2027-11-20', right: 1 }, '2026-12-10')).toBeNull();
    expect(externalRow({ measureId: 'acl.hop.single', date: '2026-12-10', right: 1 }, '2026-12-10')).not.toBeNull();
  });
  it('keeps one side when only one was reported', () => {
    expect(externalRow({ measureId: 'strength.quad', date: '2026-11-20', left: 300 })).toMatchObject({ left: { value: 300 } });
    expect(externalRow({ measureId: 'strength.quad', date: '2026-11-20', left: 300 })!.right).toBeUndefined();
  });
  it('is read by readMeasure as an external reading on its own date', () => {
    const row = externalRow({ measureId: 'acl.hop.single', date: '2026-11-20', right: 140, left: 160 })!;
    const reads = readMeasures(note('n1', '2026-12-10', tests(row)), 'acl.hop.single');
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ source: 'external', date: '2026-11-20', right: { value: 140 }, left: { value: 160 } });
  });
});

describe('markJoined', () => {
  it('adds one joined event at the current phase', () => {
    const j = markJoined(record(), '2026-12-10');
    expect(j.events).toEqual([{ type: 'joined', date: '2026-12-10', phase: 3, note: 'Joined mid-rehab' }]);
    expect(joinedAtPhase(j)).toBe(3);
    expect(joinedOn(j)).toBe('2026-12-10');
  });
  it('does not add a second one', () => {
    const j = markJoined(record(), '2026-12-10');
    expect(markJoined({ ...j, phase: 4 }, '2026-12-20').events).toHaveLength(1);
  });
  it('a pathway begun here has no join', () => {
    expect(joinedAtPhase(record())).toBeUndefined();
  });
});
