import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14 } from '../payload';
import { chiefComplaintSentence } from '../sentences/chiefComplaint';
import { secondarySentence } from '../sentences/secondary';
import { GOLDEN_CASES } from './cases';

interface FixtureFile {
  case: string;
  description: string;
  export: {
    sections: {
      'sec-chief-complaint': { fold: string; print: string };
      'cc-secondary'?: { fold: string; print: string };
    };
  };
}

const EXPECTED_DIR = path.resolve(__dirname, 'expected');

function readExpected(file: string): FixtureFile {
  return JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, file), 'utf8')) as FixtureFile;
}

describe('Chief complaint golden fixtures (A, B, C, G, H, I, J, K)', () => {
  for (const [key, entry] of Object.entries(GOLDEN_CASES)) {
    const expected = readExpected(entry.file);

    it(`case ${key} (${entry.file}) matches fold and print`, () => {
      const cc = expected.export.sections['sec-chief-complaint'];
      expect(chiefComplaintSentence(entry.payload, 'fold')).toBe(cc.fold);
      expect(chiefComplaintSentence(entry.payload, 'print')).toBe(cc.print);

      const sec = expected.export.sections['cc-secondary'];
      if (sec && (sec.fold || sec.print)) {
        expect(secondarySentence(entry.payload, 'fold')).toBe(sec.fold);
        expect(secondarySentence(entry.payload, 'print')).toBe(sec.print);
      } else {
        expect(secondarySentence(entry.payload, 'fold')).toBe('');
        expect(secondarySentence(entry.payload, 'print')).toBe('');
      }
    });
  }
});

describe('secondarySentence & Chief complaint edge cases', () => {
  const basePayload = (patch: Partial<AssessmentPayloadV14> = {}): AssessmentPayloadV14 => ({
    version: PAYLOAD_VERSION_V14,
    noteMode: 'initial',
    enrollmentId: '',
    chiefComplaint: { anatomicalRegion: '' },
    history: {},
    screening: {},
    objective: {},
    treatment: {},
    hep: {},
    plan: {},
    bodyChart: { marks: [] },
    ...patch,
  });

  it('writes nothing for an untouched note', () => {
    const p = basePayload();
    expect(chiefComplaintSentence(p, 'fold')).toBe('');
    expect(chiefComplaintSentence(p, 'print')).toBe('');
    expect(secondarySentence(p, 'fold')).toBe('');
    expect(secondarySentence(p, 'print')).toBe('');
  });

  it('formats secondary complaints in fold vs print mode', () => {
    const p = basePayload({
      chiefComplaint: {
        anatomicalRegion: 'Knee',
        side: 'Right',
        secondaryComplaints: [
          {
            id: 's1',
            region: 'Hip',
            side: 'Left',
            symptoms: ['Stiffness'],
            description: 'tight after sitting',
            severity: 'Mild',
            onset: 'Insidious',
            sinceExact: { n: 2, unit: 'weeks' },
            relation: 'Compensatory',
            aggravating: ['Stairs ↑'],
            easing: ['Movement'],
            trend: 'Stable',
          },
        ],
      },
    });

    expect(secondarySentence(p, 'fold')).toBe('Secondary complaint: left hip stiffness.');
    expect(secondarySentence(p, 'print')).toBe(
      'Secondary complaint: left hip stiffness, tight after sitting, mild severity, gradual onset, began 2 weeks ago, compensatory to the primary complaint; aggravated by climbing stairs; eased by movement; it is unchanged.',
    );
    expect(chiefComplaintSentence(p, 'fold')).toBe(
      'Right knee complaint. Secondary complaint: left hip stiffness.',
    );
    expect(chiefComplaintSentence(p, 'print')).toBe('Right knee complaint.');
  });

  it('handles NRS 0, print-only pain details, and subjective notes fold marker', () => {
    const p = basePayload({
      chiefComplaint: {
        anatomicalRegion: 'Shoulder',
        side: 'Right',
        primaryComplaint: ['Pain'],
        painProfile: {
          nrs: { current: 0, best: 0, worst: 4 },
          aggravating: ['Overhead reach', 'Behind back', 'IR', 'ER'],
          easing: ['Rest'],
          pattern: 'Intermittent',
          worseTimeOfDay: ['AM', 'Night'],
          sleepDisturbed: true,
        },
      },
      notes: { subjective: 'Prefers morning appointments' },
    });

    expect(chiefComplaintSentence(p, 'fold')).toBe(
      'Right shoulder pain. Pain is 0/10. Aggravated by reaching overhead, reaching behind the back, internal rotation and more; eased by rest. Subjective notes added.',
    );
    expect(chiefComplaintSentence(p, 'print')).toBe(
      'Right shoulder pain. Pain is 0/10 (best 0, worst 4), intermittent, worse in the morning and at night, disturbing sleep. Aggravated by reaching overhead, reaching behind the back, internal rotation and external rotation; eased by rest.',
    );
  });

  it('lets internal symptoms lead when Visceral / Internal lens is on with lead=internal', () => {
    const p = basePayload({
      lenses: { msk: true, neuro: false, cardio: false, internal: true },
      chiefComplaint: {
        anatomicalRegion: 'Lumbar Spine',
        side: 'Right',
        primaryComplaint: ['Stiffness'],
        systemicSymptoms: ['Heartburn / reflux'],
        internalLocation: ['Upper abdomen'],
        lead: 'internal',
      },
    });

    expect(chiefComplaintSentence(p, 'print')).toBe(
      'Heartburn / reflux (upper abdomen). Associated right-sided lumbar spine stiffness.',
    );
  });
});

describe('systemic detail duration', () => {
  it('uses the longest recorded duration, in lower case', () => {
    const p = GOLDEN_CASES.G.payload;
    const syms = p.chiefComplaint.systemicSymptoms ?? [];
    const withDetail: AssessmentPayloadV14 = {
      ...p,
      chiefComplaint: {
        ...p.chiefComplaint,
        systemicDetail: [
          { symptom: syms[0], duration: 'Weeks' },
          { symptom: syms[syms.length - 1], duration: 'Months' },
        ],
      },
    };
    expect(chiefComplaintSentence(withDetail, 'print')).toMatch(/ for months\b/);
    expect(chiefComplaintSentence(withDetail, 'print')).not.toMatch(/ for weeks\b|Weeks|Months/);
  });
});
