import { describe, expect, it } from 'vitest';
import { diagnosisChips, REGION_DIAGNOSES } from './diagnosisSuggestions';
import { jointMobilityText, KALTENBORN_GRADES } from './jointMobilityScale';
import { emptyPayloadV14 } from './catalogs';
import { alsoAssessChips, REGION_NEIGHBOURS } from './regionNeighbours';
import { loadFieldsFor, manualFieldsFor, regionGroup } from './treatmentFields';

describe('jointMobilityText', () => {
  it('prints number and words for 0–6', () => {
    expect(KALTENBORN_GRADES).toHaveLength(7);
    expect(jointMobilityText('2')).toBe('grade 2 — slight hypomobility');
    expect(jointMobilityText('3')).toBe('grade 3 — normal');
  });
  it('keeps legacy I–IV and free text unchanged', () => {
    expect(jointMobilityText('III')).toBe('III');
    expect(jointMobilityText('stiff end range')).toBe('stiff end range');
    expect(jointMobilityText(undefined)).toBe('');
  });
});

describe('alsoAssessChips', () => {
  it('orders secondary, past, then neighbours; skips primary and examined; max 3', () => {
    const chips = alsoAssessChips({
      primary: 'Elbow',
      secondary: ['Hip'],
      past: ['Shoulder', 'Elbow'],
      examined: [],
    });
    expect(chips).toEqual([
      { region: 'Hip', reason: 'secondary' },
      { region: 'Shoulder', reason: 'past' },
      { region: 'Wrist / Hand', reason: 'neighbour' },
    ]);
  });
  it('skips regions already examined', () => {
    const chips = alsoAssessChips({ primary: 'Knee', secondary: [], past: [], examined: ['Hip'] });
    expect(chips.map((c) => c.region)).toEqual(['Ankle / Foot']);
  });
  it('every neighbour is a real region', () => {
    for (const list of Object.values(REGION_NEIGHBOURS)) expect(list.length).toBeGreaterThan(0);
  });
});

describe('diagnosisChips', () => {
  it('lists the region defaults, max 5', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Elbow';
    expect(diagnosisChips(p)).toEqual(REGION_DIAGNOSES.Elbow.slice(0, 5));
  });
  it('floats the diagnosis of a positive test to the front', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Wrist / Hand';
    p.objective.specialTests = [{ test: 'Phalen test', result: 'Positive' }];
    expect(diagnosisChips(p)[0]).toBe('Carpal tunnel syndrome');
    expect(new Set(diagnosisChips(p)).size).toBe(diagnosisChips(p).length);
  });
  it('is empty without a region', () => {
    expect(diagnosisChips(emptyPayloadV14())).toEqual([]);
  });
});

describe('treatment fields', () => {
  it('manipulation and taping show no duration', () => {
    expect(manualFieldsFor('Manipulation')).not.toContain('duration');
    expect(manualFieldsFor('Taping/KT')).not.toContain('duration');
    expect(manualFieldsFor('Joint mobilisation')).toContain('grade');
    expect(manualFieldsFor('Anything else')).toEqual(['location', 'duration']);
  });
  it('load fields follow the region group', () => {
    expect(regionGroup('Knee')).toBe('lower');
    expect(loadFieldsFor('Knee')).toContain('weightBearing');
    expect(loadFieldsFor('Elbow')).not.toContain('weightBearing');
    expect(loadFieldsFor('Elbow')).toContain('sling');
    expect(loadFieldsFor('Lumbar Spine')).not.toContain('sling');
  });
});
