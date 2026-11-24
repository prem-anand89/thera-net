import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import type { AssessmentPayloadV14 } from './payload';
import { chartKeysFor, chartLayers, monthsAgo } from './chartLayers';

const TODAY = '2026-11-24';
const base = (): AssessmentPayloadV14 => emptyPayloadV14();

describe('monthsAgo', () => {
  it('reads partial dates, never in the future, undated as old', () => {
    expect(monthsAgo('2026-03', TODAY)).toBe(8);
    expect(monthsAgo('2025', TODAY)).toBe(22); // January 2025
    expect(monthsAgo('2027-01-05', TODAY)).toBe(0);
    expect(monthsAgo(undefined, TODAY)).toBe(Infinity);
    expect(monthsAgo('sometime', TODAY)).toBe(Infinity);
  });
});

describe('chartKeysFor', () => {
  it('keeps the midline pelvis only for a bilateral or unsided hip', () => {
    expect(chartKeysFor('Hip', 'Left')).toEqual(['CX|Left']);
    expect(chartKeysFor('Hip', 'Bilateral')).toEqual(['CX|Right', 'CX|Left', 'PV|N/A']);
    expect(chartKeysFor('Lumbar Spine', 'Left')).toEqual(['LU|N/A']);
  });
});

describe('chartLayers', () => {
  it('is empty for an untouched note', () => {
    expect(chartLayers(base(), TODAY).size).toBe(0);
  });

  it('colours the primary complaint by its first chart symptom on the complaint side', () => {
    const p = base();
    p.chiefComplaint = { anatomicalRegion: 'Knee', side: 'Right', primaryComplaint: ['Instability', 'Pain'], painProfile: { nrs: { current: 6 }, aggravating: [], easing: [] } };
    const l = chartLayers(p, TODAY);
    expect([...l.keys()]).toEqual(['GE|Right']);
    expect(l.get('GE|Right')?.fill).toEqual({ symptom: 'Pain', strength: 'primary' });
    expect(l.get('GE|Right')?.items[0].text).toBe('Primary complaint · Instability, Pain · NRS 6/10');
  });

  it('a primary complaint with no chart symptom (e.g. instability only) is not coloured', () => {
    const p = base();
    p.chiefComplaint = { anatomicalRegion: 'Knee', side: 'Right', primaryComplaint: ['Instability'] };
    const l = chartLayers(p, TODAY).get('GE|Right');
    expect(l?.fill).toBeUndefined();
    expect(l?.primary).toBe(true); // outline only
  });

  it('secondary complaints and marked areas are "current"; the strongest fill wins on a shared segment', () => {
    const p = base();
    p.chiefComplaint = {
      anatomicalRegion: 'Knee', side: 'Right', primaryComplaint: ['Pain'],
      secondaryComplaints: [{ id: 's', region: 'Hip', side: 'Left', symptoms: ['Stiffness'] }, { id: 't', region: 'Knee', side: 'Right', symptoms: ['Swelling'] }],
    };
    p.bodyChart.segments = [{ segment: 'PE|Right', symptom: 'Numbness/tingling' }];
    const l = chartLayers(p, TODAY);
    expect(l.get('CX|Left')?.fill).toEqual({ symptom: 'Stiffness', strength: 'current' });
    expect(l.get('PV|N/A')).toBeUndefined(); // a one-sided hip does not colour the whole pelvis
    expect(l.get('PE|Right')?.fill).toEqual({ symptom: 'Numbness/tingling', strength: 'current' });
    expect(l.get('GE|Right')?.fill).toEqual({ symptom: 'Pain', strength: 'primary' });
    expect(l.get('GE|Right')?.items).toHaveLength(2);
  });

  it('past pain episodes fade with age; undated and "Other" are handled', () => {
    const p = base();
    p.history = { previousPainHistory: [
      { region: 'Knee', side: 'Left', date: '2026-03' },
      { region: 'Shoulder', side: 'Left', date: '2021' },
      { region: 'Elbow', side: 'Right' },
      { region: 'Other', date: '2026-01' },
    ] };
    const l = chartLayers(p, TODAY);
    expect(l.get('GE|Left')?.fill?.strength).toBe('recent');
    expect(l.get('HU|Left')?.fill?.strength).toBe('older');
    expect(l.get('CU|Right')?.fill?.strength).toBe('older');
    expect([...l.keys()].some((k) => k.startsWith('Other'))).toBe(false);
  });

  it('surgery and injury become patterns; surgery wins and the newest strength wins', () => {
    const p = base();
    p.history = {
      surgeries: [{ region: 'Lumbar Spine', date: '2019', detail: 'Discectomy' }],
      traumas: [{ region: 'Ankle / Foot', side: 'Right', date: '2025-06', detail: 'Sprain' }, { region: 'Lumbar Spine', date: '2026-01' }],
    };
    const l = chartLayers(p, TODAY);
    expect(l.get('LU|N/A')?.history).toEqual({ pattern: 'surgery', strength: 'recent' });
    expect(l.get('TA|Right')?.history).toEqual({ pattern: 'injury', strength: 'recent' });
    expect(l.get('LU|N/A')?.items.map((i) => i.text)).toEqual(['Surgery · Discectomy · 2019', 'Injury · 2026']);
  });

  it('places key findings on the primary complaint segments, one entry each', () => {
    const p = base();
    p.chiefComplaint = { anatomicalRegion: 'Knee', side: 'Right', primaryComplaint: ['Pain'] };
    p.objective = { specialTests: [{ test: 'Anterior drawer', result: 'Positive' }, { test: 'Lachman', result: 'Negative' }] };
    const l = chartLayers(p, TODAY);
    expect(l.get('GE|Right')?.findings).toEqual(['Anterior drawer positive']);
  });

  it('places a finding on the region its rows were examined under, not the current primary region', () => {
    const p = base();
    p.chiefComplaint = { anatomicalRegion: 'Cervical Spine', side: 'N/A', primaryComplaint: ['Pain'] };
    p.objective = {
      rom: [{ movement: 'Dorsiflexion', side: 'R', active: 5, painful: true, unit: 'deg', region: 'Ankle / Foot' }],
      specialTests: [{ test: 'Spurling', result: 'Positive' }], // untagged: the primary region
    };
    const l = chartLayers(p, TODAY);
    expect(l.get('CL|N/A')?.findings).toEqual(['Spurling positive']);
    expect(l.get('TA|Right')?.findings).toHaveLength(1);
    expect(l.get('TA|Left')?.findings).toHaveLength(1);
  });
});

