import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { FM_CARDS, fmCardHasData } from './fmCards';

describe('fmCardHasData (N1)', () => {
  it('returns false for every card on an empty assessment', () => {
    const res = fmCardHasData(emptyPayloadV14());
    expect(FM_CARDS).toHaveLength(6);
    expect(res).toEqual({
      'fm-card-segments': false,
      'fm-card-history': false,
      'fm-card-movelist': false,
      'fm-card-grid': false,
      'fm-card-sequence': false,
      'fm-card-move': false,
    });
  });

  it('lights up each card independently when it holds data', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['knee'];
    p.history.surgeries = [{ region: 'Knee', detail: 'ACL' }];
    p.modules = {
      fm: {
        version: '1.0',
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Squat', pre: 5 }],
        cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true }],
        sequence: [{ segment: 'GE', side: 'Right', plane: 'La' }],
      },
    };
    expect(fmCardHasData(p)).toEqual({
      'fm-card-segments': true,
      'fm-card-history': true,
      'fm-card-movelist': true,
      'fm-card-grid': true,
      'fm-card-sequence': true,
      'fm-card-move': false,
    });

    // Adding a post-grade, postVrs, response, or note lights up Card 6 (Re-check)
    p.modules.fm.postVrs = 2;
    expect(fmCardHasData(p)['fm-card-move']).toBe(true);
  });

  it('counts treatment.session.response and fm.notes toward Card 6, and reasoning toward Card 5', () => {
    const p = emptyPayloadV14();
    p.modules = { fm: { version: '1.0', reasoning: { tags: ['Density chain'] } } };
    p.treatment = { ...p.treatment, session: { response: 'Better' } };
    const res = fmCardHasData(p);
    expect(res['fm-card-sequence']).toBe(true);
    expect(res['fm-card-move']).toBe(true);
    expect(res['fm-card-grid']).toBe(false);
  });
});
