// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { setClinicSports, isAclPathwayEnabled } from './aclSwitch';
import { unlockedPacks, unlockedPacksDetailed, type PacksPatient } from './packs';
import { defaultStatus, suggestedStartPhase, type PathwayRecord } from './pathway';

type P = Partial<AssessmentPayloadV14>;
const on = { aclEnabled: true };
const ids = (p: ReturnType<typeof unlockedPacks>) => p.map((x) => x.id);

const knee = (extra: Partial<AssessmentPayloadV14['chiefComplaint']> = {}): P => ({
  chiefComplaint: { anatomicalRegion: 'Knee', ...extra },
});
const athlete: PacksPatient = { athleteProfile: { sport: 'Football', level: 'recreational' }, dateOfBirth: '2001-05-04' };
const record = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', surgeryDate: '2026-06', phase: 2,
  templateVersion: 'aclTemplate@1', attachedAt: '2026-12-10', ...over,
});

afterEach(() => window.localStorage.clear());

describe('unlockedPacks scenarios (spec section 3)', () => {
  it('new acute injury: region only', () => {
    expect(ids(unlockedPacks(knee({ since: '<1 week' }), null, null, on))).toEqual(['region']);
  });
  it('chronic: region + chronic (suggested)', () => {
    const r = unlockedPacks(knee({ since: '6+ months' }), null, null, on);
    expect(ids(r)).toEqual(['region', 'chronic']);
    expect(r[1].suggested).toBe(true);
  });
  it('chronic from exact duration and from recurrent course', () => {
    expect(ids(unlockedPacks(knee({ sinceExact: { n: 4, unit: 'months' } }), null, null, on))).toContain('chronic');
    expect(ids(unlockedPacks(knee({ sinceExact: { n: 3, unit: 'months' } }), null, null, on))).not.toContain('chronic');
    expect(ids(unlockedPacks(knee({ episodePattern: 'Recurrent' }), null, null, on))).toContain('chronic');
  });
  it('chronic with a known ACL condition: region + chronic + pathway', () => {
    const p = knee({ since: 'Years' });
    p.history = { surgeries: [{ procedure: 'ACL reconstruction' }], symptom: {} } as never;
    expect(ids(unlockedPacks(p, null, null, on))).toEqual(['region', 'pathway', 'chronic']);
  });
  it('ACL awaiting surgery / after ACLR: attached pathway', () => {
    const planned = { ...knee(), pathway: record({ status: 'planned_surgery', phase: 0 }) };
    const r = unlockedPacks(planned, null, null, on);
    expect(r.find((x) => x.id === 'pathway')).toMatchObject({ reason: 'Attached, phase 0' });
    expect(r.find((x) => x.id === 'pathway')?.suggested).toBeUndefined();
  });
  it('pathway suggested from History surgery, working diagnosis or complaint', () => {
    const fromHistory: P = { ...knee(), history: { surgeries: [{ procedure: 'Anterior cruciate ligament repair' }] } as never };
    const fromDx: P = { ...knee(), impression: { workingDiagnosis: 'ACL tear' } };
    const fromPost: P = knee({ postSurgical: { procedure: 'ACLR' } });
    for (const p of [fromHistory, fromDx, fromPost]) {
      const pk = unlockedPacks(p, null, null, on).find((x) => x.id === 'pathway');
      expect(pk?.suggested).toBe(true);
    }
    expect(ids(unlockedPacks({ ...knee(), history: { surgeries: [{ procedure: 'PCL reconstruction' }] } as never }, null, null, on))).not.toContain('pathway');
  });
  it('two problems: packs for both regions', () => {
    const p = knee();
    p.chiefComplaint!.secondaryComplaints = [{ id: 's', region: 'Hip' } as never];
    const r = unlockedPacks(p, null, null, on).filter((x) => x.id === 'region');
    expect(r.map((x) => x.region)).toEqual(['Knee', 'Hip']);
  });
  it('check-up (+ sport if athlete)', () => {
    const r = unlockedPacks({ checkup: true, chiefComplaint: { anatomicalRegion: '' } }, athlete, null, on);
    expect(ids(r)).toEqual(['checkup', 'sport']);
  });
  it('sport unlocks at any level, Recreational included', () => {
    expect(ids(unlockedPacks(knee(), athlete, null, on))).toEqual(['region', 'sport']);
  });
  it('re-assessment: same packs as last time carry over', () => {
    const last: P = { ...knee(), checkup: false, pathway: record() };
    const now: P = { chiefComplaint: { anatomicalRegion: '' } };
    const r = unlockedPacks(now, athlete, last, on);
    expect(ids(r)).toEqual(expect.arrayContaining(['region', 'pathway', 'sport']));
    expect(r.find((x) => x.id === 'pathway')?.reason).toBe('Same as last time');
  });
});

describe('unlockedPacks edge cases', () => {
  it('tolerates null patient, null athlete profile, null dob and an empty payload', () => {
    expect(unlockedPacks({}, null, null, on)).toEqual([]);
    expect(unlockedPacks(null, undefined, undefined, on)).toEqual([]);
    expect(ids(unlockedPacks(knee(), { athleteProfile: null, dateOfBirth: null }, null, on))).toEqual(['region']);
  });
  it('dismissed packs are filtered, including carried ones', () => {
    const p: P = { ...knee({ since: 'Years' }), packsDismissed: ['chronic'] };
    expect(ids(unlockedPacks(p, athlete, null, on))).toEqual(['region', 'sport']);
    const now: P = { chiefComplaint: { anatomicalRegion: '' }, packsDismissed: ['sport'] };
    expect(ids(unlockedPacks(now, athlete, { ...knee() }, on))).toEqual(['region']);
  });
  it('a pack dismissed in the previous note does not carry over', () => {
    const last: P = { ...knee(), packsDismissed: ['region'] };
    expect(unlockedPacks({ chiefComplaint: { anatomicalRegion: '' } }, null, last, on)).toEqual([]);
  });
  it('month-only surgery date works in a record', () => {
    const p: P = { ...knee(), pathway: record({ surgeryDate: '2026-09' }) };
    expect(ids(unlockedPacks(p, null, null, on))).toContain('pathway');
  });
  it('switch off: pathway never unlocks but is reported as withheld', () => {
    const p: P = { ...knee(), pathway: record() };
    const r = unlockedPacksDetailed(p, null, null, { aclEnabled: false });
    expect(ids(r.packs)).toEqual(['region']);
    expect(r.withheldPathway?.id).toBe('pathway');
    expect(unlockedPacksDetailed(p, null, null, on).withheldPathway).toBeNull();
  });
  it('switch defaults off and follows the clinic', () => {
    expect(isAclPathwayEnabled()).toBe(false);
    // Off stops a suggested pathway; one already attached stays.
    expect(ids(unlockedPacks({ ...knee(), impression: { workingDiagnosis: 'ACL tear' } } as P, null))).toEqual(['region']);
    expect(ids(unlockedPacks({ ...knee(), pathway: record() }, null))).toEqual(['region', 'pathway']);
    setClinicSports(true);
    expect(isAclPathwayEnabled()).toBe(true);
    expect(ids(unlockedPacks({ ...knee(), pathway: record() }, null))).toEqual(['region', 'pathway']);
    setClinicSports(false);
  });
});

describe('checkup pack is per visit', () => {
  it('is not carried over from the previous assessment', () => {
    const prev = { chiefComplaint: {}, checkup: true } as never;
    const r = unlockedPacks({ chiefComplaint: {} } as never, null, prev, { aclEnabled: true });
    expect(r.some((p) => p.id === 'checkup')).toBe(false);
    expect(unlockedPacks({ chiefComplaint: {}, checkup: true } as never, null, null, { aclEnabled: true }).some((p) => p.id === 'checkup')).toBe(true);
  });
});

describe('pathway helpers', () => {
  const today = '2026-12-10';
  it('suggestedStartPhase', () => {
    expect(suggestedStartPhase('2027-01-15', 'aclr', today)).toBe(0);
    expect(suggestedStartPhase('2026-12', 'aclr', today)).toBe(1); // month-only, this month: post-op
    expect(suggestedStartPhase('2027-01', 'aclr', today)).toBe(0);
    expect(suggestedStartPhase('2026-12-01', 'aclr', today)).toBe(1);
    expect(suggestedStartPhase('2026-11-10', 'aclr', today)).toBe(2); // 4 weeks
    expect(suggestedStartPhase('2026-08-10', 'aclr', today)).toBe(3); // about 17 weeks
    expect(suggestedStartPhase('2026-01-10', 'revision', today)).toBe(4);
    expect(suggestedStartPhase('2020-01-10', 'aclr', today)).toBe(4); // never suggests 5
    expect(suggestedStartPhase(undefined, 'aclr', today)).toBe(0);
    expect(suggestedStartPhase(undefined, 'nonop', today)).toBe(1);
  });
  it('defaultStatus', () => {
    expect(defaultStatus('2027-01-15', 'aclr', today)).toBe('planned_surgery');
    expect(defaultStatus('2026-06', 'aclr', today)).toBe('active');
    expect(defaultStatus('2026-12-10', 'aclr', today)).toBe('active');
    expect(defaultStatus(undefined, 'aclr', today)).toBe('planned_surgery');
    expect(defaultStatus(undefined, 'nonop', today)).toBe('active');
    expect(defaultStatus(undefined, 'aclr', today, true)).toBe('active'); // past surgery, no usable date
    expect(defaultStatus('2027-01-15', 'aclr', today, true)).toBe('planned_surgery');
  });

  it('dismisses one region by its key, or all regions by the bare id', () => {
    const payload = { chiefComplaint: { anatomicalRegion: 'Knee' }, packsDismissed: ['region:Knee'] } as never;
    expect(unlockedPacks(payload, null, null, { aclEnabled: true }).some((p) => p.id === 'region')).toBe(false);
  });
});
