import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import type { AssessmentPayloadV14 } from './payload';
import { assessmentPrintModel } from './printModel';

type Objective = AssessmentPayloadV14['objective'];
const both = <T,>(f: (side: 'R' | 'L') => T): T[] => [f('R'), f('L')];
const normalHip = (): Partial<Objective> => ({
  rom: ['Flexion', 'Extension'].flatMap((movement) => both((side) => ({ region: 'Hip' as const, movement, side, full: true, unit: 'deg' as const }))),
  strength: ['Hip flexors', 'Hip abductors'].flatMap((muscle) => both((side) => ({ region: 'Hip' as const, muscle, side, grade: '5' as const }))),
  specialTests: ['FADIR', 'Trendelenburg'].flatMap((test) => both((side) => ({ region: 'Hip' as const, test, side, result: 'Negative' as const }))),
  muscleLength: ['Hamstrings', 'Iliopsoas'].flatMap((name) => both((side) => ({ name, side, value: 'WNL' }))),
  jointMobility: both((side) => ({ name: 'Hip joint (femoroacetabular)', side, value: '3' })),
});
const print = (objective: Partial<Objective>, condenseNormal?: boolean, more: Partial<AssessmentPayloadV14> = {}) => {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Hip', side: 'Right' };
  Object.assign(p, more);
  p.objective = { ...p.objective, ...objective };
  const s = assessmentPrintModel(p, { noteId: 'n', condenseNormal }).sections.find((x) => x.id === 'objective')!;
  return {
    lead: s.lead?.map((x) => x.text).join(''),
    row: (label: string) => s.rows.find((r) => r.label === label)?.lines.map((l) => l.map((x) => x.text).join('')).join(' / '),
  };
};

describe('normal findings on the print', () => {
  it('names what was normal in one line per kind, under one opening line', () => {
    const s = print(normalHip());
    expect(s.lead).toBe('No significant findings on hip examination.');
    expect(s.row('Special tests')).toBe('Hip / Pelvis: FADIR, Trendelenburg negative both sides');
    expect(s.row('Muscle length')).toBe('Hamstrings, Iliopsoas within normal limits both sides');
    expect(s.row('Joint mobility')).toBe('Hip joint (femoroacetabular) normal (grade 3) both sides');
  });

  it('a finding keeps both its sides, first, and drops the opening line', () => {
    const o = normalHip();
    const s = print({ ...o, specialTests: [...o.specialTests!, { region: 'Hip', test: 'FABER', side: 'R', result: 'Positive' }, { region: 'Hip', test: 'FABER', side: 'L', result: 'Negative' }] });
    expect(s.lead).toBeUndefined();
    expect(s.row('Special tests')).toBe('Hip / Pelvis: FABER R positive, FABER L negative; FADIR, Trendelenburg negative both sides');
  });

  it('a side that was not tested is never implied, and a noted result stays whole', () => {
    const s = print({ muscleLength: [
      { name: 'Hamstrings', side: 'R', value: 'WNL' }, { name: 'Iliopsoas', side: 'L', value: 'WNL' },
      { name: 'Piriformis', side: 'R', value: 'WNL', note: 'tight feeling' },
    ] });
    expect(s.row('Muscle length')).toBe('Piriformis R WNL (tight feeling); Hamstrings (R only), Iliopsoas (L only) within normal limits');
  });

  it.each<[string, Partial<Objective>, Partial<AssessmentPayloadV14>?]>([
    ['a measured range', { rom: [...normalHip().rom!, { region: 'Hip', movement: 'Adduction', side: 'R', active: 30, unit: 'deg' }] }],
    ['an equivocal test', { specialTests: [{ region: 'Hip', test: 'FADIR', side: 'R', result: 'Equivocal' }] }],
    ['a tight muscle', { muscleLength: [{ name: 'Hamstrings', side: 'R', value: 'Mildly tight' }] }],
    ['a stiff joint', { jointMobility: [{ name: 'Hip joint (femoroacetabular)', side: 'R', value: '2' }] }],
    ['an equivocal nerve test', { neurodynamics: [{ name: 'Slump', side: 'R', value: 'Equivocal' }] }],
    ['a weak myotome', { neuroScreen: { myotomes: { L4: { R: '4', L: '5' } } } as never }],
    ['something seen', { observation: [{ finding: 'Scarring' }] }],
    ['an exam note', {}, { notes: { objective: 'Guarded throughout' } }],
  ])('%s leaves out the opening line', (_, extra, more) => {
    expect(print({ ...normalHip(), ...extra }, undefined, more).lead).toBeUndefined();
  });

  it('one kind of test alone is not an examination', () => {
    expect(print({ specialTests: normalHip().specialTests }).lead).toBeUndefined();
  });

  it('a normal neuro screen folds too', () => {
    const levels = { C5: { R: '5', L: '5' }, C6: { R: '5', L: '5' }, C7: { R: '4', L: '5' } };
    const umn = { Babinski: { R: 'Negative', L: 'Negative' }, "Hoffmann's": { R: 'Negative', L: 'Negative' } };
    const s = print({ neuroScreen: { myotomes: levels, umn } as never });
    expect(s.row('Myotomes')).toBe('C5, C6 5/5 both sides; C7 R 4/5, L 5/5');
    expect(s.row('UMN signs')).toBe("Hoffmann's, Babinski negative both sides");
  });

  it('switching off "Condense normal findings" lists each result, as before', () => {
    const s = print(normalHip(), false);
    expect(s.lead).toBeUndefined();
    expect(s.row('Muscle length')).toBe('Hamstrings R WNL; Hamstrings L WNL; Iliopsoas R WNL; Iliopsoas L WNL');
    expect(s.row('Special tests')).toContain('FADIR R negative, FADIR L negative');
  });
});
