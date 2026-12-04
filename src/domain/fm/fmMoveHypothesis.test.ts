import { describe, expect, it } from 'vitest';
import { moVeWorkingHypothesis } from './fmMoveHypothesis';

describe('moVeWorkingHypothesis (C3)', () => {
  it('returns null when no row has both a plane and pain before > 0', () => {
    expect(moVeWorkingHypothesis([])).toBeNull();
    expect(moVeWorkingHypothesis([{ plane: 'La', side: 'Right', pre: 0 }])).toBeNull();
    expect(moVeWorkingHypothesis([{ plane: 'La', side: 'Right' }])).toBeNull();
    expect(moVeWorkingHypothesis([{ side: 'Right', pre: 6 }])).toBeNull();
  });

  it('picks the highest-scoring plane, pairs it with its opposite, and puts other painful planes after "then"', () => {
    const res = moVeWorkingHypothesis([
      { plane: 'Ir', side: 'Right', pre: 4 },
      { plane: 'La', side: 'Right', pre: 7 },
      { plane: 'Me', side: 'Right', pre: 3 }, // already in Palpate first via La opposite — must not repeat in then
    ]);
    expect(res).toEqual({
      leads: ['Lateromotion (R)'],
      palpateFirst: ['La R', 'Me R'],
      then: ['Ir R'],
      line: 'Working hypothesis · Lateromotion (R) · Palpate first La R, Me R · then Ir R',
    });
  });

  it('lists ties together and deduplicates shared opposites', () => {
    const res = moVeWorkingHypothesis([
      { plane: 'An', side: 'Left', pre: 6 },
      { plane: 'Re', side: 'Left', pre: 6 },
      { plane: 'Er', side: 'Left', pre: 2 },
    ]);
    expect(res).toEqual({
      leads: ['Antemotion (L)', 'Retromotion (L)'],
      palpateFirst: ['An L', 'Re L'],
      then: ['Er L'],
      line: 'Working hypothesis · Antemotion (L) and Retromotion (L) · Palpate first An L, Re L · then Er L',
    });
  });

  it('gives diagonal planes (AL, AM, RL, RM) no opposite', () => {
    const res = moVeWorkingHypothesis([
      { plane: 'AL', side: 'Right', pre: 8 },
      { plane: 'Re', side: 'Right', pre: 5 },
    ]);
    expect(res).toEqual({
      leads: ['An-La (R)'],
      palpateFirst: ['An-La R'],
      then: ['Re R'],
      line: 'Working hypothesis · An-La (R) · Palpate first An-La R · then Re R',
    });
  });

  it('omits "then" when no other painful planes remain, and handles unsided rows', () => {
    const res = moVeWorkingHypothesis([{ plane: 'An', pre: 5 }]);
    expect(res).toEqual({
      leads: ['Antemotion'],
      palpateFirst: ['An', 'Re'],
      then: [],
      line: 'Working hypothesis · Antemotion · Palpate first An, Re',
    });
  });
});
