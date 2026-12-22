import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14 } from '../payload';
import { historySentence } from '../sentences/history';
import { impressionSentence } from '../sentences/impression';
import { interventionSentence } from '../sentences/intervention';
import { planSentence } from '../sentences/plan';
import { safetySentence } from '../sentences/safety';
import { GOLDEN_CASES } from './cases';
import { PORT_DEVIATIONS } from './deviations';

type SectionId =
  | 'sec-history'
  | 'sec-safety-checkpoint'
  | 'sec-clinical-impression'
  | 'sec-intervention'
  | 'sec-plan-goals';

interface FixtureFile {
  case: string;
  description: string;
  export: {
    sections: Record<SectionId, { fold: string; print: string }>;
  };
}

const EXPECTED_DIR = path.resolve(__dirname, 'expected');

function readExpected(file: string): FixtureFile {
  return JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, file), 'utf8')) as FixtureFile;
}

const WRITERS: readonly [SectionId, (p: AssessmentPayloadV14, mode: 'fold' | 'print') => string][] = [
  ['sec-history', historySentence],
  ['sec-safety-checkpoint', safetySentence],
  ['sec-clinical-impression', impressionSentence],
  ['sec-intervention', interventionSentence],
  ['sec-plan-goals', planSentence],
];

describe('Five-section golden fixtures (A–M: History, Safety, Impression, Intervention, Plan)', () => {
  for (const [key, entry] of Object.entries(GOLDEN_CASES)) {
    const expected = readExpected(entry.file);

    it(`case ${key} (${entry.file}) matches all 5 sections in fold and print`, () => {
      for (const [secId, writer] of WRITERS) {
        const exp = expected.export.sections[secId] ?? { fold: '', print: '' };
        for (const mode of ['fold', 'print'] as const) {
          const want = PORT_DEVIATIONS[`${key}|${secId}|${mode}`] ?? exp[mode];
          expect(writer(entry.payload, mode), `${key} ${secId} ${mode}`).toBe(want);
        }
      }
    });
  }
});

describe('Five-section sentence edge cases', () => {
  const empty = (patch: Partial<AssessmentPayloadV14> = {}): AssessmentPayloadV14 => ({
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

  it('writes empty string for every untouched section', () => {
    const p = empty();
    for (const [, writer] of WRITERS) {
      expect(writer(p, 'fold')).toBe('');
      expect(writer(p, 'print')).toBe('');
    }
  });

  it('truncates long working diagnosis in fold mode only', () => {
    const longDx = 'A'.repeat(95);
    const p = empty({ impression: { workingDiagnosis: longDx } });
    expect(impressionSentence(p, 'fold')).toBe(`Working diagnosis: ${'A'.repeat(90)}….`);
    expect(impressionSentence(p, 'print')).toBe(`Working diagnosis: ${longDx}.`);
  });

  it('reports incomplete red flag screening and suppresses risks when no treatment recorded', () => {
    const p = empty({
      chiefComplaint: { anatomicalRegion: 'Knee' },
      screening: {
        redFlags: { 'cancer-weight': 'No', 'fever-infection': 'No' },
        bloodThinner: { yes: true, details: 'Warfarin' },
      },
      history: { allergies: 'Latex' },
    });
    expect(safetySentence(p, 'fold')).toBe(
      'Red flag screening incomplete (2 of 6 answered). On a blood thinner (Warfarin).',
    );
    expect(interventionSentence(p, 'fold')).toBe('');
  });

  it('caps HEP list at 3 items in Plan fold and lists multiple goals in print', () => {
    const p = empty({
      treatment: {
        interventionDosage: [
          {
            category: 'Therapeutic exercise',
            type: 'Strengthening (general)',
            exercises: [
              { name: 'Ex 1', home: {} },
              { name: 'Ex 2', home: {} },
              { name: 'Ex 3', home: {} },
              { name: 'Ex 4', home: {} },
            ],
          },
        ],
      },
      plan: {
        goals: [
          { description: 'Goal one', term: 'Short-term', status: 'Active' },
          { description: 'Goal two', term: 'Long-term', status: 'Active' },
        ],
      },
    });
    expect(planSentence(p, 'fold')).toBe('Goal 1: Goal one. Home exercise: Ex 1, Ex 2, Ex 3, +1 more.');
    expect(planSentence(p, 'print')).toBe('Goal 1: Goal one. Goal 2: Goal two (long-term).');
  });
});

describe('deliberate print changes (owner, 2026-11-24)', () => {
  it('each recorded deviation really differs from the prototype (no stale entries)', () => {
    for (const k of Object.keys(PORT_DEVIATIONS)) {
      const [c, sec, mode] = k.split('|') as [string, SectionId, 'fold' | 'print'];
      const exp = readExpected(GOLDEN_CASES[c].file).export.sections[sec]?.[mode] ?? '';
      expect(PORT_DEVIATIONS[k], k).not.toBe(exp);
    }
  });

  it('prints every recorded load-management field', () => {
    const p = { ...GOLDEN_CASES.A.payload, treatment: { loadManagement: { sling: 'Day and night', motionPermission: 'PROM only', liftCap: '1 kg' } } };
    expect(interventionSentence(p, 'print')).toBe('Sling: Day and night. Motion: PROM only. Lift limit: 1 kg.');
  });
});
