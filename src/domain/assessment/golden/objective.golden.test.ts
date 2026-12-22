import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hintLine, intakeSignals, type SchoolKey } from '../hints';
import { keyFindings } from '../keyFindings';
import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14 } from '../payload';
import { objectiveSentence } from '../sentences/objective';
import { GOLDEN_CASES } from './cases';
import { PORT_DEVIATIONS } from './deviations';

interface FixtureFile {
  case: string;
  description: string;
  export: {
    sections: {
      'sec-objective': { fold: string; print: string };
    };
    keyFindings: { kind: string; text: string }[];
    hints: string;
  };
  hintsSchoolsOn: string;
}

const EXPECTED_DIR = path.resolve(__dirname, 'expected');

function readExpected(file: string): FixtureFile {
  return JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, file), 'utf8')) as FixtureFile;
}

const SCHOOLS_OFF: Record<SchoolKey, boolean> = {
  fm: false,
  vm: false,
  cst: false,
  nkt: false,
  dns: false,
};

const SCHOOLS_ON: Record<SchoolKey, boolean> = {
  fm: true,
  vm: true,
  cst: true,
  nkt: true,
  dns: true,
};

describe('Objective, keyFindings, and hints golden fixtures (A–N)', () => {
  for (const [key, entry] of Object.entries(GOLDEN_CASES)) {
    const expected = readExpected(entry.file);

    it(`case ${key} (${entry.file}) matches objectiveSentence, keyFindings, and hintLine`, () => {
      const expObj = expected.export.sections['sec-objective'] ?? { fold: '', print: '' };
      for (const mode of ['fold', 'print'] as const) {
        const want = PORT_DEVIATIONS[`${key}|sec-objective|${mode}`] ?? expObj[mode];
        expect(objectiveSentence(entry.payload, mode), `${key} sec-objective ${mode}`).toBe(want);
      }

      expect(keyFindings(entry.payload), `${key} keyFindings`).toEqual(expected.export.keyFindings);
      expect(hintLine(entry.payload, SCHOOLS_OFF), `${key} hints (schools off)`).toBe(expected.export.hints);
      expect(hintLine(entry.payload, SCHOOLS_ON), `${key} hints (schools on)`).toBe(expected.hintsSchoolsOn);
    });
  }
});

describe('Objective, keyFindings, and hints edge cases', () => {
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

  it('produces empty outputs for an untouched assessment', () => {
    const p = empty();
    expect(objectiveSentence(p, 'fold')).toBe('');
    expect(objectiveSentence(p, 'print')).toBe('');
    expect(keyFindings(p)).toEqual([]);
    expect(hintLine(p, SCHOOLS_OFF)).toBe('');
    expect(hintLine(p, SCHOOLS_ON)).toBe('');
  });

  it('includes NRS 0/10 in subjective key finding when 0 is recorded', () => {
    const p = empty({
      chiefComplaint: {
        anatomicalRegion: 'Knee',
        side: 'Left',
        painProfile: { nrs: { current: 0 }, aggravating: [], easing: [] },
      },
    });
    expect(keyFindings(p)).toEqual([{ kind: 'subj', text: 'L Knee · NRS 0/10' }]);
  });

  it('suggests neuro screen for weakness only with a spinal region (and suppresses after site surgery)', () => {
    const limbWeak = empty({
      chiefComplaint: { anatomicalRegion: 'Knee', primaryComplaint: ['Weakness'] },
    });
    expect(hintLine(limbWeak, SCHOOLS_OFF)).toBe('');

    const spineWeak = empty({
      chiefComplaint: { anatomicalRegion: 'Cervical Spine', primaryComplaint: ['Weakness'] },
    });
    expect(hintLine(spineWeak, SCHOOLS_OFF)).toBe(
      'Also worth consideringNeurological screenmyotomes/dermatomes/reflexes · in Objective✕',
    );

    const postOpSameSite = empty({
      chiefComplaint: {
        anatomicalRegion: 'Knee',
        onset: 'Post-Surgical',
        postSurgical: { category: 'Knee', procedure: 'Total Knee Replacement (TKR)' },
        primaryComplaint: ['Numbness/tingling'],
      },
    });
    expect(hintLine(postOpSameSite, SCHOOLS_OFF)).toBe('');

    const neuroLensOn = empty({
      lenses: { msk: true, neuro: true, cardio: false, internal: false },
      chiefComplaint: { anatomicalRegion: 'Lumbar Spine', primaryComplaint: ['Numbness/tingling'] },
    });
    expect(hintLine(neuroLensOn, SCHOOLS_OFF)).toBe('');
  });

  it('offers Head / Face neuro hints and caps the strip at 3 with "+N more"', () => {
    const p = empty({
      chiefComplaint: {
        presentingProblem: 'Headache and dizziness after tailbone fall',
        anatomicalRegion: 'Head / Face',
        headFaceProblems: ['Facial palsy', 'Dizziness / vertigo'],
        primaryComplaint: ['Numbness/tingling'],
        secondaryComplaints: [{ id: 's1', region: 'Cervical Spine' }],
      },
      history: {
        surgeries: [{ detail: 'Appendectomy' }],
      },
    });
    const sig = intakeSignals(p);
    expect(sig.sacral).toBe(true);
    expect(sig.abdominalSurgery).toBe(true);
    expect(sig.multiSegment).toBe(true);

    // 6 active hints (trigger-cst, trigger-vm, trigger-fm, neuro-screen, hf-facial, hf-vest) -> 3 shown + "+3 more"
    expect(hintLine(p, SCHOOLS_ON)).toBe(
      'Also worth considering' +
        'Craniosacral (CST) AssessmentTailbone or sacral injury recorded✕' +
        'Visceral AssessmentAbdominal or pelvic surgery recorded✕' +
        'Fascial Manipulation (FM)More than one segment involved✕' +
        '+3 more',
    );

    // With schools off, 3 hints remain: neuro-screen, hf-facial, hf-vest
    expect(hintLine(p, SCHOOLS_OFF)).toBe(
      'Also worth considering' +
        'Neurological screenmyotomes/dermatomes/reflexes · in Objective✕' +
        'Facial palsy (Sunnybrook grading)in the Neuro assessment✕' +
        'Vestibular assessmentDix-Hallpike, head impulse and others · in the Neuro assessment✕',
    );
  });
});

describe('neurodynamic tests (owner, 2026-11-24)', () => {
  it('are counted in the Objective sentence and a positive one is a key finding', () => {
    const base = GOLDEN_CASES.A.payload;
    const p = {
      ...base,
      objective: { ...base.objective, neurodynamics: [{ name: 'SLR', side: 'R', value: 'Positive' }, { name: 'Slump', value: 'Negative' }] },
    };
    expect(objectiveSentence(p, 'print')).toMatch(/2 neurodynamic tests/);
    expect(keyFindings(p)).toContainEqual({ kind: 'test', text: 'SLR R positive' });
    expect(keyFindings(p).some((k) => /Slump/.test(k.text))).toBe(false);
  });
});

describe('movement faults and examination notes (owner, 2026-11-25)', () => {
  it('prints faults under their task with side, and the notes text in print only', () => {
    const base = GOLDEN_CASES.A.payload;
    const p = {
      ...base,
      objective: { ...base.objective, functionalScreen: [
        { name: 'Single-leg squat', value: 'Impaired', faults: [{ fault: 'Dynamic knee valgus', side: 'R' as const }, { fault: 'Trunk lean' }] },
        { name: 'Gait', faults: [{ fault: 'Antalgic' }] },
      ] },
      notes: { objective: 'Guarded on stairs' },
    };
    const print = objectiveSentence(p, 'print');
    expect(print).toContain('Movement faults — single-leg squat: R dynamic knee valgus, trunk lean; gait: antalgic.');
    expect(print).toContain('Examination notes: Guarded on stairs.');
    expect(objectiveSentence(p, 'fold')).toContain('Examination notes added.');
  });
});
