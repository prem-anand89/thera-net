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

  it('places a finding on its own region and side, never jumping when the primary complaint changes', () => {
    const p = base();
    p.chiefComplaint = { anatomicalRegion: 'Shoulder', side: 'Right', primaryComplaint: ['Pain'] };
    p.objective = {
      // Untagged legacy ankle rows still infer Ankle / Foot and stay off Shoulder
      rom: [{ movement: 'Dorsiflexion', side: 'R', active: 5, painful: true, unit: 'deg' }],
      strength: [
        { muscle: 'Glute med', side: 'L', grade: '3', region: 'Hip' },
        { muscle: 'Lower trap', side: 'R', grade: '4', region: 'Thoracic Spine' },
      ],
      specialTests: [{ test: 'Talar tilt', side: 'R', result: 'Positive' }],
    };
    const l = chartLayers(p, TODAY);
    // Shoulder has NO ankle/hip/thoracic findings
    expect(l.get('HU|Right')?.findings).toEqual([]);
    expect(l.get('SC|Right')?.findings).toEqual([]);
    // Ankle findings land only on Right Ankle (not Left, not duplicated on Foot)
    expect(l.get('TA|Right')?.findings).toEqual(['Dorsiflexion R 5° ⚡', 'Talar tilt R positive']);
    expect(l.get('TA|Left')).toBeUndefined();
    expect(l.get('PE|Right')).toBeUndefined();
    // Posterior oblique sling: Left glute on Left Hip, Lower trap on Thoracic Spine
    expect(l.get('CX|Left')?.findings).toEqual(['Glute med L 3/5']);
    expect(l.get('CX|Right')).toBeUndefined();
    expect(l.get('TH|N/A')?.findings).toEqual(['Lower trap R 4/5']);

    // Changing primary complaint to Cervical Spine does not move any of those findings
    p.chiefComplaint.anatomicalRegion = 'Cervical Spine';
    const l2 = chartLayers(p, TODAY);
    expect(l2.get('CL|N/A')?.findings).toEqual([]);
    expect(l2.get('TA|Right')?.findings).toEqual(['Dorsiflexion R 5° ⚡', 'Talar tilt R positive']);
    expect(l2.get('CX|Left')?.findings).toEqual(['Glute med L 3/5']);
    expect(l2.get('TH|N/A')?.findings).toEqual(['Lower trap R 4/5']);
  });
});


describe('chartLayers — complaints that record areas', () => {
  it('paints only the areas\' own segments (a right shoulder + scapula is not the whole region on both sides)', () => {
    const p = base();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      anatomicalRegion: 'Hip',
      complaintAreas: ['buttock'],
      side: 'Right',
      primaryComplaint: ['Pain'],
    };
    const layers = chartLayers(p, TODAY);
    expect([...layers.keys()]).toEqual(['CX|Right']); // not the pelvis
    expect(layers.get('CX|Right')?.primary).toBe(true);
  });

  it('radiating pain: the destination is dashed on the radiation side and the segments between are shaded', () => {
    const p = base();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      anatomicalRegion: 'Lumbar Spine',
      complaintAreas: ['lowBack'],
      side: 'Central',
      radiationSide: 'Right',
      radiatesTo: ['foot'],
      primaryComplaint: ['Radiating pain'],
    };
    const layers = chartLayers(p, TODAY);
    expect(layers.get('LU|N/A')?.fill).toEqual({ symptom: 'Pain', strength: 'primary' });
    expect(layers.get('PE|Right')?.radiation).toBe('destination');
    for (const k of ['CX|Right', 'GE|Right', 'TA|Right']) expect(layers.get(k)?.radiation).toBe('path');
    expect(layers.get('PE|Left')).toBeUndefined();
    expect(layers.get('GE|Right')?.fill?.strength).toBe('older');
  });

  it('stored destinations are not drawn without the Radiating pain symptom', () => {
    const p = base();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['knee'],
      side: 'Left',
      radiatesTo: ['foot'],
      primaryComplaint: ['Pain'],
    };
    expect([...chartLayers(p, TODAY).keys()]).toEqual(['GE|Left']);
  });

  it('a secondary complaint with areas paints its own segments', () => {
    const p = base();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      secondaryComplaints: [{ id: 's1', complaintAreas: ['heel'], region: 'Ankle / Foot', side: 'Left', symptoms: ['Pain'] }],
    };
    expect([...chartLayers(p, TODAY).keys()]).toEqual(['PE|Left']);
  });
});

describe('chartLayers — trunk segments face the right way', () => {
  it('an abdominal or chest-wall complaint draws on the front figure, a back complaint on the back', async () => {
    const { fillDrawsOn } = await import('./chartLayers');
    const p = base();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['abdomen'], side: 'Central', primaryComplaint: ['Pain'] };
    const abd = chartLayers(p, TODAY).get('LU|N/A');
    expect(abd?.fillViews).toEqual(['front']);
    expect(fillDrawsOn('LU|N/A', 'front', abd)).toBe(true);
    expect(fillDrawsOn('LU|N/A', 'back', abd)).toBe(false);

    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['lowBack'] };
    const lb = chartLayers(p, TODAY).get('LU|N/A');
    expect(fillDrawsOn('LU|N/A', 'front', lb)).toBe(false);
    expect(fillDrawsOn('LU|N/A', 'back', lb)).toBe(true);

    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['chest', 'upperBack'] };
    expect(chartLayers(p, TODAY).get('TH|N/A')?.fillViews?.sort()).toEqual(['back', 'front']);
  });
  it('an old note (region only) keeps the back-only rule; limbs draw on both', async () => {
    const { fillDrawsOn } = await import('./chartLayers');
    const p = base();
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Lumbar Spine', primaryComplaint: ['Pain'] };
    const l = chartLayers(p, TODAY).get('LU|N/A');
    expect(fillDrawsOn('LU|N/A', 'front', l)).toBe(false);
    expect(fillDrawsOn('GE|Left', 'front')).toBe(true);
  });
});

describe('chartLayers — history rows with an area', () => {
  it('a heel injury paints the foot segment only; an older region-only row still paints both ankle and foot', () => {
    const p = base();
    p.history.traumas = [{ date: '2025-06', region: 'Ankle / Foot', area: 'heel', side: 'Left' }];
    expect([...chartLayers(p, TODAY).keys()]).toEqual(['PE|Left']);
    const q = base();
    q.history.traumas = [{ date: '2025-06', region: 'Ankle / Foot', side: 'Left' }];
    expect([...chartLayers(q, TODAY).keys()].sort()).toEqual(['PE|Left', 'TA|Left']);
  });
});
