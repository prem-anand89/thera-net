import { describe, expect, it } from 'vitest';
import type { SessionMeasureEntry } from '../sessionNote';
import {
  entryText, formatSessionMeasure, involvedOfEntry, isPerLegTest, isSessionTest, lsiBand, pinMeasureId,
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
    expect(pinMeasureId({ id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps' })).toBe('strength.quad');
    expect(pinMeasureId({ id: 'mmt:knee:hamstrings', kind: 'mmt', name: 'Hamstrings' })).toBe('strength.hamstring');
    expect(pinMeasureId({ id: 'mmt:hip:hamstrings', kind: 'mmt', name: 'Hamstrings', region: 'Hip' })).toBeUndefined();
    expect(pinMeasureId({ id: 'rom:knee:flexion', kind: 'rom', name: 'Knee flexion' })).toBeUndefined();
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
});
