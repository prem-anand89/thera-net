import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { hintItems, hintLine, type SchoolKey } from './hints';

const SCHOOLS_OFF: Record<SchoolKey, boolean> = {
  fm: false,
  vm: false,
  cst: false,
  nkt: false,
  dns: false,
};

const SCHOOLS_ALL_ON: Record<SchoolKey, boolean> = {
  fm: true,
  vm: true,
  cst: true,
  nkt: true,
  dns: true,
};

describe('hints (hintItems & hintLine)', () => {
  it('returns structured SuggestionItem[] in STRIP_ORDER and preserves hintLine string output', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.chiefComplaint.primaryComplaint = ['Numbness/tingling'];
    p.chiefComplaint.activity = 'Running';
    p.chiefComplaint.secondaryComplaints = [{ id: 'sec-1', region: 'Knee' }];
    p.history.surgeries = [{ detail: 'Appendectomy', date: '2018' }];

    const offItems = hintItems(p, SCHOOLS_OFF);
    expect(offItems.map((i) => i.key)).toEqual(['neuro-screen', 'sports-profile']);
    expect(offItems[0]).toEqual({
      key: 'neuro-screen',
      label: 'Neurological screen',
      sub: 'myotomes/dermatomes/reflexes · in Objective',
    });

    // Legacy hintLine output format stays intact for golden fixtures
    expect(hintLine(p, SCHOOLS_OFF)).toBe(
      'Also worth consideringNeurological screenmyotomes/dermatomes/reflexes · in Objective✕Added: Sports Profilesport-specific intake✕',
    );

    // With schools enabled, STRIP_ORDER puts vm/fm before neuro-screen/sports-profile and hintLine caps at 3 + "+N more"
    const onItems = hintItems(p, SCHOOLS_ALL_ON);
    expect(onItems.map((i) => i.key)).toEqual([
      'trigger-vm',
      'trigger-fm',
      'neuro-screen',
      'sports-profile',
    ]);
    expect(hintLine(p, SCHOOLS_ALL_ON)).toContain('+1 more');
  });

  it('returns an empty array and empty string when nothing triggers', () => {
    const p = emptyPayloadV14();
    expect(hintItems(p, SCHOOLS_OFF)).toEqual([]);
    expect(hintLine(p, SCHOOLS_OFF)).toBe('');
  });

  it('triggers Sports Profile from multi-select activities[] even when first item is non-sport (C5)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.activities = ['Yoga', 'Pickleball'];
    p.chiefComplaint.activity = 'Yoga';
    expect(hintItems(p, SCHOOLS_OFF).map((i) => i.key)).toContain('sports-profile');
  });

  it('suggests FM for an adherent scar ticked on a History row, not only on Observation', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.history.surgeries = [{ detail: 'C-section', date: '2019', adherentScar: true }];
    const fm = hintItems(p, SCHOOLS_ALL_ON).find((i) => i.key === 'trigger-fm');
    expect(fm?.sub).toBe('Adherent scar recorded');
  });

  it('counts an unsettled old injury in another region as more than one segment, but not a recovered one', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.history.traumas = [{ region: 'Ankle / Foot', recovery: 'Full' }];
    expect(hintItems(p, SCHOOLS_ALL_ON).some((i) => i.key === 'trigger-fm')).toBe(false);
    p.history.traumas = [{ region: 'Ankle / Foot', recovery: 'Partial' }];
    expect(hintItems(p, SCHOOLS_ALL_ON).find((i) => i.key === 'trigger-fm')?.sub).toBe(
      'More than one segment involved'
    );
  });

  it('suggests the Beighton score for recorded hypermobility until one is entered, and a neuro screen for a neurological condition', () => {
    const p = emptyPayloadV14();
    p.history.medicalConditions = ['Hypermobility syndrome (EDS/JHS)', 'Neurological'];
    const keys = hintItems(p, SCHOOLS_OFF).map((i) => i.key);
    expect(keys).toEqual(['neuro-screen', 'beighton']);
    p.objective.beighton = 5;
    expect(hintItems(p, SCHOOLS_OFF).map((i) => i.key)).toEqual(['neuro-screen']);
    p.history.conditionDetails = { Neurological: { status: 'Past' } };
    expect(hintItems(p, SCHOOLS_OFF)).toEqual([]);
  });
});
