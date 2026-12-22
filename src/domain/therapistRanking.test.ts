import { describe, expect, it } from 'vitest';
import { columnLeaders, type RankableRow } from './therapistRanking';

const row = (name: string, over: Partial<RankableRow> = {}): RankableRow => ({
  therapistName: name,
  netPostTaxPaise: 1000,
  patientsTreated: 30,
  retentionPct: 50,
  utilisation: 0.6,
  ...over,
});
const all = ['net', 'visits', 'retention', 'utilisation'] as const;

describe('columnLeaders', () => {
  it('picks the best value in each column independently', () => {
    const l = columnLeaders(
      [row('A', { netPostTaxPaise: 5000, retentionPct: 40 }), row('B', { patientsTreated: 60, retentionPct: 70 })],
      [...all]
    );
    expect([...l.net]).toEqual(['A']);
    expect([...l.visits]).toEqual(['B']);
    expect([...l.retention]).toEqual(['B']);
  });

  it('leaves out therapists below the visit minimum', () => {
    const l = columnLeaders(
      [row('Few', { patientsTreated: 5, retentionPct: 100 }), row('A', { retentionPct: 50 }), row('B', { retentionPct: 40 })],
      ['retention']
    );
    expect([...l.retention]).toEqual(['A']);
  });

  it('needs two eligible therapists before anyone leads', () => {
    const l = columnLeaders([row('A'), row('Few', { patientsTreated: 3 })], [...all]);
    expect(l.net.size).toBe(0);
  });

  it('lets ties share the lead and ignores missing values', () => {
    const l = columnLeaders(
      [row('A', { utilisation: 0.8 }), row('B', { utilisation: 0.8 }), row('C', { utilisation: null })],
      ['utilisation']
    );
    expect([...l.utilisation].sort()).toEqual(['A', 'B']);
  });

  it('gives nobody the lead when the best value is zero', () => {
    const l = columnLeaders([row('A', { retentionPct: 0 }), row('B', { retentionPct: 0 })], ['retention']);
    expect(l.retention.size).toBe(0);
  });

  it('ranks visitsPerDay and avgPerVisit fairly and excludes unset shift hours from utilisation lead', () => {
    const l = columnLeaders(
      [
        row('FullTime', { patientsTreated: 44, activeDays: 22, netPostTaxPaise: 44000, utilisation: 0.7, utilisationClinicHours: false }),
        row('Visiting', { patientsTreated: 30, activeDays: 6, netPostTaxPaise: 45000, utilisation: 0.9, utilisationClinicHours: true }),
      ],
      ['visitsPerDay', 'avgPerVisit', 'utilisation']
    );
    expect([...l.visitsPerDay]).toEqual(['Visiting']);
    expect([...l.avgPerVisit]).toEqual(['Visiting']);
    // Only 1 therapist has real shift hours, so utilisation has no leader
    expect(l.utilisation.size).toBe(0);
  });
});
