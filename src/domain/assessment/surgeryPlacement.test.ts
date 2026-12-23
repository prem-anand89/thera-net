import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { intakeSignals } from './hints';
import { isSurgeryElsewhere, moveSurgeryToHistory, recentSurgeryLabel } from './surgeryPlacement';

const TODAY = '2026-12-23';

function shoulderAfterHernia() {
  const p = emptyPayloadV14();
  p.chiefComplaint = {
    ...p.chiefComplaint,
    anatomicalRegion: 'Shoulder',
    onset: 'Post-Surgical',
    postSurgical: { category: 'Abdomen', procedure: 'Hernia Repair', surgeryDate: '2026-12-02' },
  };
  return p;
}

describe('recentSurgeryLabel', () => {
  it('marks a surgery in the last 12 weeks', () => {
    expect(recentSurgeryLabel('2026-12-02', TODAY)).toBe('Recent · 3 weeks ago');
    expect(recentSurgeryLabel('2026-12-19', TODAY)).toBe('Recent · 4 days ago');
    expect(recentSurgeryLabel('2026-11', TODAY)).toBe('Recent · ≈ 5 weeks ago');
  });
  it('leaves older, vague, future and undated surgeries alone', () => {
    for (const d of ['2026-09-01', '2025-12', '2026', '2027-01-10', '', undefined])
      expect(recentSurgeryLabel(d, TODAY)).toBeNull();
  });
});

describe('a surgery away from the complaint', () => {
  it('is spotted only when both places are known and differ', () => {
    const p = shoulderAfterHernia();
    expect(isSurgeryElsewhere(p.chiefComplaint)).toBe(true);
    expect(
      isSurgeryElsewhere({ ...p.chiefComplaint, postSurgical: { category: 'Shoulder' } }),
    ).toBe(false);
    expect(isSurgeryElsewhere({ ...p.chiefComplaint, anatomicalRegion: '' })).toBe(false);
    expect(isSurgeryElsewhere({ ...p.chiefComplaint, onset: 'Insidious' })).toBe(false);
  });

  it('moves to History with its date, place and procedure, and frees the onset', () => {
    const p = shoulderAfterHernia();
    p.history = { surgeries: [{ detail: 'Meniscectomy' }] };
    p.statements = { noRelevantHistory: true };
    const next = moveSurgeryToHistory(p);
    expect(next.history.surgeries).toEqual([
      { detail: 'Meniscectomy' },
      { date: '2026-12-02', area: 'abdomen', detail: 'Hernia Repair' },
    ]);
    expect(next.chiefComplaint.onset).toBeUndefined();
    expect(next.chiefComplaint.postSurgical).toBeUndefined();
    expect(next.chiefComplaint.anatomicalRegion).toBe('Shoulder');
    expect(next.statements?.noRelevantHistory).toBeUndefined();
  });

  it('drops a Since worked out from the surgery date, keeps a typed one, and keeps a typed procedure name', () => {
    const p = shoulderAfterHernia();
    p.chiefComplaint.postSurgical = { category: 'Knee', procedure: 'Other…', surgeryType: 'Plica release' };
    p.chiefComplaint.since = '1-4 weeks';
    p.chiefComplaint.sinceExact = { n: 3, unit: 'weeks' };
    expect(moveSurgeryToHistory(p).chiefComplaint.sinceExact).toEqual({ n: 3, unit: 'weeks' });
    p.chiefComplaint.sinceDerivedFrom = 'surgeryDate';
    const next = moveSurgeryToHistory(p);
    expect(next.chiefComplaint.since).toBeUndefined();
    expect(next.history.surgeries).toEqual([{ region: 'Knee', detail: 'Plica release' }]);
  });
});

describe('visceral hint from a History surgery', () => {
  it('goes by the picked area as well as the words', () => {
    const p = emptyPayloadV14();
    p.history = { surgeries: [{ area: 'abdomen', detail: 'Mesh repair' }] };
    expect(intakeSignals(p).abdominalSurgery).toBe(true);
    p.history = { surgeries: [{ area: 'knee', region: 'Knee', detail: 'Mesh repair' }] };
    expect(intakeSignals(p).abdominalSurgery).toBe(false);
  });
});
