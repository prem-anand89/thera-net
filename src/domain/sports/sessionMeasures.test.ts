import { describe, expect, it } from 'vitest';
import type { SessionMeasureEntry } from '../sessionNote';
import {
  dynamometerUnit, entryText, formatSessionMeasure, involvedOfEntry, isPerLegTest, isSessionTest, lsiBand, pinMeasureId,
  sessionEntryLsi, sessionEntryReading,
} from './sessionMeasures';

const hop: SessionMeasureEntry = {
  name: 'Single hop for distance', measureId: 'acl.hop.single', unit: 'cm', value: '151', right: '151', left: '168',
};

describe('session measure helpers', () => {
  it('bands the LSI: under 80 red, 80 to 89 amber, 90 and over green', () => {
    expect([79.9, 80, 89.9, 90, 100].map(lsiBand)).toEqual(['red', 'amber', 'amber', 'green', 'green']);
  });
  it('knows which library tests a session can record', () => {
    expect(isPerLegTest('acl.hop.single')).toBe(true);
    expect(isSessionTest('speed.sprint20')).toBe(true);
    expect(isPerLegTest('speed.sprint20')).toBe(false);
    expect(isSessionTest('knee.lachman')).toBe(false);
    expect(isSessionTest('acl.rsi')).toBe(false);
    expect(isSessionTest('nope')).toBe(false);
  });
  it('maps knee strength pins to a test, others to none', () => {
    expect(pinMeasureId({ id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps', value: 'R 198 N · L 268 N' })).toBe('strength.quad');
    expect(pinMeasureId({ id: 'mmt:knee:hamstrings', kind: 'mmt', name: 'Hamstrings', value: '20 kg' })).toBe('strength.hamstring');
    expect(pinMeasureId({ id: 'mmt:hip:hamstrings', kind: 'mmt', name: 'Hamstrings', region: 'Hip', value: '20 kg' })).toBeUndefined();
    expect(pinMeasureId({ id: 'rom:knee:flexion', kind: 'rom', name: 'Knee flexion', value: '110°' })).toBeUndefined();
  });
  it('reads an entry through the shared reader and derives the LSI from it', () => {
    expect(sessionEntryReading(hop, '2026-03-05')!.right!.value).toBe(151);
    expect(sessionEntryLsi(hop, 'R')).toBe(89.9);
    expect(sessionEntryLsi({ ...hop, left: '' }, 'R')).toBeNull();
  });
  it('finds the involved leg from the headline value', () => {
    expect(involvedOfEntry(hop)).toBe('R');
    expect(involvedOfEntry({ ...hop, value: '168' })).toBe('L');
    expect(involvedOfEntry({ ...hop, value: '' })).toBeNull();
  });
  it('formats plain text and leaves old entries alone', () => {
    expect(formatSessionMeasure(hop)).toBe('R 151 cm · L 168 cm · 90%');
    expect(formatSessionMeasure({ name: 'ROM', value: '110°' })).toBe('');
    expect(entryText({ name: 'ROM', value: '110°', afterValue: '120°' })).toBe('110° → 120°');
    expect(entryText(hop)).toBe('R 151 cm · L 168 cm · 90%');
  });

  it('offers only per-leg tests scored by LSI, plus single-value tests', () => {
    expect(isSessionTest('knee.ext.pronehang')).toBe(false);
    expect(isSessionTest('knee.ext.rom')).toBe(false);
    expect(isSessionTest('knee.quadlag')).toBe(false);
    expect(isPerLegTest('knee.quadlag')).toBe(false);
    expect(isSessionTest('strength.quad')).toBe(true);
    expect(isSessionTest('speed.sprint20')).toBe(true);
  });
  it('turns a knee strength pin into R / L dynamometry only when its value has N, kg or lb', () => {
    const quad = { id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps' };
    expect(pinMeasureId({ ...quad, value: '4/5' })).toBeUndefined();
    expect(pinMeasureId({ ...quad, value: '' })).toBeUndefined();
    expect(pinMeasureId({ ...quad, value: 'R 44 lb · L 60 lb' })).toBe('strength.quad');
    expect(dynamometerUnit('R 198 N')).toBe('N');
    expect(dynamometerUnit('20 kg')).toBe('kg');
    expect(dynamometerUnit('44 lbs')).toBe('lb');
    expect(dynamometerUnit('4/5')).toBeUndefined();
    expect(dynamometerUnit('None')).toBeUndefined();
  });
  it('uses the stored involved leg over the value heuristic', () => {
    expect(involvedOfEntry({ ...hop, value: '', involved: 'L' })).toBe('L');
    expect(involvedOfEntry({ ...hop, right: '100', left: '100', value: '100', involved: 'R' })).toBe('R');
    expect(formatSessionMeasure({ ...hop, value: '', involved: 'L' })).toBe('R 151 cm · L 168 cm · 111%');
  });
  it('does not repeat a unit the figure already carries', () => {
    expect(formatSessionMeasure({ ...hop, right: '151 cm', left: '168cm', value: '151 cm' })).toBe('R 151 cm · L 168cm · 90%');
  });
});
