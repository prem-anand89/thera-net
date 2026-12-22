import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { upcastToV14 } from '../assessment/upcast';
import { bmiOf, hasVitalsData, parseVital, setVitalsField, vitalsEntryShown, vitalsLine } from './vitals';

const D = '2026-12-10';

describe('vitals helpers', () => {
  it('derives BMI to one decimal and refuses missing inputs', () => {
    expect(bmiOf(72, 178)).toBe(22.7);
    expect(bmiOf(72, undefined)).toBeNull();
    expect(bmiOf(0, 178)).toBeNull();
  });

  it('checks plausible ranges and treats blank as unset', () => {
    expect(parseVital('weightKg', '')).toEqual({});
    expect(parseVital('weightKg', '72.5')).toEqual({ value: 72.5 });
    expect(parseVital('weightKg', '1')?.error).toMatch(/between 2 and 300/);
    expect(parseVital('weightKg', '400')?.error).toBeTruthy();
    expect(parseVital('o2Saturation', '101')?.error).toBeTruthy();
    expect(parseVital('heartRate', 'abc')?.error).toBeTruthy();
  });

  it('writes numbers, puts vitals in the day entry, and removes keys when emptied', () => {
    let gh = setVitalsField(undefined, 'weightKg', 72, D);
    gh = setVitalsField(gh, 'heartRate', 64, D);
    gh = setVitalsField(gh, 'bpSystolic', 120, D);
    gh = setVitalsField(gh, 'bpDiastolic', 80, D);
    expect(gh).toEqual({ weightKg: 72, vitals: [{ date: D, heartRate: 64, bpSystolic: 120, bpDiastolic: 80 }] });
    gh = setVitalsField(gh, 'heartRate', undefined, D);
    gh = setVitalsField(gh, 'bpSystolic', undefined, D);
    gh = setVitalsField(gh, 'bpDiastolic', undefined, D);
    expect(gh).toEqual({ weightKg: 72, vitals: [] });
    expect(setVitalsField(gh, 'weightKg', undefined, D)).toBeUndefined();
  });

  it('keeps unknown keys and other days, and drops a stale stored bmi when weight changes', () => {
    const old = {
      weightKg: 70, heightCm: 170, bmi: 24.2, bmiFlag: 'normal',
      vitals: [{ date: '2026-01-01', heartRate: 80 }],
      fallsRisk: { falls12Months: 0, fearOfFalling: 'no', balanceConcerns: false },
    };
    const next = setVitalsField(old, 'weightKg', 71, D)!;
    expect(next.bmi).toBeUndefined();
    expect(next.bmiFlag).toBeUndefined();
    expect(next.fallsRisk).toEqual(old.fallsRisk);
    expect(next.vitals).toEqual([{ date: '2026-01-01', heartRate: 80 }]);
    const withToday = setVitalsField(next, 'heartRate', 60, D)!;
    // A lone entry from another date is the note's draft reading: edited in place and moved to the note's day, no second entry.
    expect(withToday.vitals).toEqual([{ date: D, heartRate: 60 }]);
  });

  it('shows the latest entry when none is dated the note day, and writes into that same entry', () => {
    const gh = { vitals: [{ date: '2026-01-01', heartRate: 70 }, { date: '2026-02-01', heartRate: 80, bpSystolic: 120 }] };
    expect(vitalsEntryShown(gh, D)).toEqual({ date: '2026-02-01', heartRate: 80, bpSystolic: 120 });
    expect(vitalsEntryShown({ vitals: [{ date: D, heartRate: 1 }, { date: '2026-02-01', heartRate: 2 }] }, D)?.heartRate).toBe(1);
    const next = setVitalsField(gh, 'heartRate', 66, D)!;
    expect(next.vitals).toEqual([{ date: '2026-01-01', heartRate: 70 }, { date: '2026-02-01', heartRate: 66, bpSystolic: 120 }]);
    expect(vitalsLine(next, D)).toContain('HR 66');
  });

  it('drops the legacy bpFlag when a BP figure changes, keeps it for other edits', () => {
    const gh = { bpFlag: 'elevated', vitals: [{ date: D, bpSystolic: 130, bpDiastolic: 85 }] } as never;
    expect((setVitalsField(gh, 'heartRate', 60, D) as Record<string, unknown>).bpFlag).toBe('elevated');
    expect((setVitalsField(gh, 'bpSystolic', 110, D) as Record<string, unknown>).bpFlag).toBeUndefined();
    expect((setVitalsField(gh, 'bpDiastolic', 70, D) as Record<string, unknown>).bpFlag).toBeUndefined();
  });

  it('prints the one-line summary', () => {
    const gh = { weightKg: 72, heightCm: 178, vitals: [{ date: D, bpSystolic: 120, bpDiastolic: 80, heartRate: 64 }] };
    expect(vitalsLine(gh, D)).toBe('Weight 72 kg · Height 178 cm · BMI 22.7 · BP 120/80 · HR 64');
    expect(vitalsLine(undefined)).toBe('');
    expect(vitalsLine({ vitals: [] })).toBe('');
  });

  it('reads an old v1.3 generalHealth through the upcast untouched', () => {
    const legacy = {
      ...emptyPayloadV14(),
      version: '1.3',
      generalHealth: { weightKg: 80, heightCm: 180, bmi: 24.7, vitals: [{ date: '2026-01-01', bpSystolic: 130, bpDiastolic: 85 }], bpFlag: 'elevated' },
    };
    const up = upcastToV14(legacy as unknown as Record<string, unknown>);
    expect(up.generalHealth).toEqual(legacy.generalHealth);
    expect(hasVitalsData(up.generalHealth)).toBe(true);
    expect(vitalsLine(up.generalHealth)).toBe('Weight 80 kg · Height 180 cm · BMI 24.7 · BP 130/85');
  });
});
