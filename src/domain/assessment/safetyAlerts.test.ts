import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { redFlagStatus, safetyAlerts } from './safetyAlerts';
import { RED_FLAGS } from './sentences/safety';

function knee() {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  return p;
}

describe('safetyAlerts', () => {
  it('lists precaution, allergy, blood thinner, implant, pregnancy — NKDA dropped', () => {
    const p = knee();
    p.impression = { precautions: 'Avoid deep flexion' };
    p.history = { allergies: 'NKDA, Adhesive tape' };
    p.screening = { bloodThinner: { yes: true, details: 'Aspirin 75 mg' }, implants: { yes: true }, pregnancy: 'Yes' };
    expect(safetyAlerts(p).map((a) => `${a.label}: ${a.text}`)).toEqual([
      'Precaution: Avoid deep flexion',
      'Allergy: Adhesive tape',
      'Blood thinner: Aspirin 75 mg',
      'Implant: implant or pacemaker',
      'Pregnancy: currently pregnant',
    ]);
    expect(safetyAlerts(p, { includePrecaution: false })[0].label).toBe('Allergy');
  });

  it('reads treatment.loadManagement.restrictions as Precaution and deduplicates against legacy impression.precautions', () => {
    const p = knee();
    p.treatment.loadManagement = { restrictions: 'No running for 4 weeks' };
    expect(safetyAlerts(p)).toEqual([
      { label: 'Precaution', text: 'No running for 4 weeks', tone: 'caution' },
    ]);

    p.impression = { precautions: 'No running for 4 weeks' };
    expect(safetyAlerts(p)).toEqual([
      { label: 'Precaution', text: 'No running for 4 weeks', tone: 'caution' },
    ]);

    p.impression = { precautions: 'Monitor for neuro signs' };
    expect(safetyAlerts(p)).toEqual([
      {
        label: 'Precaution',
        text: 'No running for 4 weeks; Monitor for neuro signs',
        tone: 'caution',
      },
    ]);
    expect(safetyAlerts(p, { includePrecaution: false })).toEqual([]);
  });
});

describe('redFlagStatus', () => {
  it('not screened when nothing is recorded', () => {
    expect(redFlagStatus(knee())).toMatchObject({ state: 'not-screened', text: '' });
  });

  it('incomplete when only some applicable flags are answered — never "no red flags"', () => {
    const p = knee();
    p.screening = { redFlags: { [RED_FLAGS[0].id]: 'No' } };
    const s = redFlagStatus(p);
    expect(s.state).toBe('incomplete');
    expect(s.text).toMatch(/^Screening incomplete \(1 of \d+ answered\)$/);
  });

  it('clear when every applicable flag is No, with the review statement', () => {
    const p = knee();
    p.screening = { redFlags: Object.fromEntries(RED_FLAGS.map((f) => [f.id, 'No' as const])) };
    p.statements = { noRedFlagsReviewed: true };
    expect(redFlagStatus(p)).toMatchObject({ state: 'clear', text: 'No red flags — reviewed with patient' });
  });

  it('positive with the short name and the action, and a red-flag alert', () => {
    const p = knee();
    const flag = RED_FLAGS.find((f) => !f.regions && !f.problem)!;
    p.screening = { redFlags: { [flag.id]: 'Yes' }, disposition: { action: 'Urgent referral' } };
    const s = redFlagStatus(p);
    expect(s.state).toBe('positive');
    expect(s.text).toBe(`${flag.short} — Urgent referral`);
    expect(safetyAlerts(p).at(-1)).toEqual({ label: 'Red flag', text: flag.short, tone: 'concern' });
  });
});
