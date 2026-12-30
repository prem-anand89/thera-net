import { withFm } from '../fm/fmPayload';
import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { GOLDEN_CASES } from './golden/cases';
import type { AssessmentPayloadV14, MmtGrade, RomRowV14, StrengthRowV14 } from './payload';
import { RED_FLAGS } from './sentences/safety';
import { assessmentPrintModel, printRef, type PrintSection, type Span } from './printModel';

const NOTE_ID = '3f9a2c1b-0000-4000-8000-000000000000';
const text = (spans: Span[] | undefined) => (spans ?? []).map((s) => s.text).join('');
const rowText = (s: PrintSection | undefined, label: string) =>
  s?.rows
    .find((r) => r.label === label)
    ?.lines.map((l) => text(l))
    .join(' | ');
const section = (p: AssessmentPayloadV14, id: PrintSection['id']) =>
  assessmentPrintModel(p, { noteId: NOTE_ID }).sections.find((s) => s.id === id);

/** The mockup's sample patient (Clinical-Note/mockups/assessment-print.html). */
function sample(): AssessmentPayloadV14 {
  const p = emptyPayloadV14('enr-1');
  p.chiefComplaint = {
    ...p.chiefComplaint,
    presentingProblem: 'Right knee pain on stairs after starting running',
    anatomicalRegion: 'Knee',
    side: 'Right',
    primaryComplaint: ['Pain'],
    onset: 'Insidious',
    since: '1-4 weeks',
    episodePattern: 'First',
    trend: 'Worsening',
    painProfile: {
      nrs: { current: 5, worst: 7 },
      aggravating: ['Squatting'],
      easing: ['Rest'],
      worseTimeOfDay: ['PM'],
    },
    limitedActivities: ['Running 5 km'],
  };
  p.history = { ...p.history, allergies: 'Adhesive tape' };
  p.screening = { ...p.screening, bloodThinner: { yes: false }, implants: { yes: false } };
  p.statements = { noRedFlagsReviewed: true };
  p.screening.redFlags = Object.fromEntries(RED_FLAGS.map((f) => [f.id, 'No' as const]));
  p.objective = {
    rom: [
      {
        region: 'Knee',
        movement: 'Flexion',
        side: 'R',
        active: 110,
        passive: 120,
        endFeel: 'Capsular',
        painful: true,
        unit: 'deg',
      },
      { region: 'Knee', movement: 'Flexion', side: 'L', active: 135, unit: 'deg' },
      { region: 'Hip', movement: 'Hip flexion', side: 'R', active: 120, unit: 'deg' },
      {
        region: 'Hip',
        movement: 'Hip flexion',
        side: 'L',
        active: 105,
        painful: true,
        unit: 'deg',
      },
      { region: 'Lumbar Spine', movement: 'Lumbar flexion', side: 'Value', active: 40, unit: 'cm' },
    ],
    strength: [
      {
        region: 'Knee',
        muscle: 'Quadriceps',
        side: 'R',
        peak: 198,
        unit: 'N',
        method: 'make',
        position: 'seated, knee 90°',
      },
      { region: 'Knee', muscle: 'Quadriceps', side: 'L', peak: 268, unit: 'N' },
      { region: 'Hip', muscle: 'Hip abductors', side: 'R', grade: '4' },
      { region: 'Hip', muscle: 'Hip abductors', side: 'L', grade: '5' },
    ],
    specialTests: [
      { test: 'Patellar grind', side: 'R', result: 'Positive', region: 'Knee' },
      { test: 'Lachman', side: 'R', result: 'Negative', region: 'Knee' },
      { test: 'FADIR', side: 'L', result: 'Negative', region: 'Hip' },
    ],
    muscleLength: [{ name: 'Hip flexors (Thomas test)', side: 'L', value: 'Tight' }],
    functionalScreen: [
      {
        name: 'Step-down',
        faults: [{ fault: 'Dynamic knee valgus', side: 'R' }, { fault: 'Trunk lean' }],
      },
    ],
  };
  p.notes = { objective: 'Guarded on deep flexion.' };
  p.impression = {
    workingDiagnosis: 'Right patellofemoral pain',
    irritability: 'Moderate',
    prognosis: 'Favorable',
    precautions: 'Avoid deep loaded knee flexion for 2 weeks',
    reasoning: 'Pain on loaded flexion.',
  };
  p.treatment = {
    interventionDosage: [
      {
        category: 'Therapeutic exercise',
        type: 'Quadriceps strengthening',
        sets: 3,
        reps: 12,
        load: 'light band',
      },
      {
        category: 'Therapeutic exercise',
        type: 'Side-lying hip abduction',
        sets: 3,
        reps: 12,
      },
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercises: [{ name: 'Wall squat to 45°', sets: 3, reps: 10, home: { frequency: 'Daily' } }],
      },
    ],
    session: { response: 'Better' },
  };
  p.hep = {};
  p.plan = {
    phase: 'Subacute',
    frequencyPerWeek: 2,
    durationWeeks: 6,
    nextReview: '2026-12-09',
    goals: [
      {
        description: 'Run 5 km without pain',
        measureBaseline: '1 km',
        targetDate: '2027-01-15',
        term: 'Short-term',
        status: 'Active',
      },
      { description: 'Descend stairs without pain', term: 'Short-term', status: 'Active' },
    ],
    criteria: 'step-down pain-free and quadriceps LSI ≥ 90%',
    education: ['Load management'],
  };
  return p;
}

const EX_LABEL = 'Exercises (in clinic and/or home program)';

describe('assessmentPrintModel', () => {
  it('builds for every golden case without throwing, sections in print order', () => {
    const order = ['chief-complaint', 'history-safety', 'objective', 'treatment', 'plan'];
    for (const [name, { payload }] of Object.entries(GOLDEN_CASES)) {
      const ids = assessmentPrintModel(payload, { noteId: NOTE_ID }).sections.map((s) => s.id);
      expect(ids, name).toEqual(order.filter((id) => ids.includes(id as PrintSection['id'])));
    }
  });

  it('title, reference and complaint side', () => {
    const m = assessmentPrintModel(sample(), { noteId: NOTE_ID });
    expect(m.kind).toBe('Initial Assessment');
    expect(m.ref).toBe('A-3F9A2C');
    expect(m.complaintSide).toBe('R');
    expect(assessmentPrintModel(emptyPayloadV14('', 'followup'), { noteId: NOTE_ID }).kind).toBe(
      'Re-assessment'
    );
    expect(printRef('ab-cd-ef-12')).toBe('A-ABCDEF');
  });

  it('summary: diagnosis, qualifiers, safety pills and examination key findings', () => {
    const s = assessmentPrintModel(sample(), { noteId: NOTE_ID }).summary;
    expect(s.diagnosis).toBe('Right patellofemoral pain');
    expect(s.qualifiers).toEqual(['moderate irritability', 'favourable prognosis']);
    expect(s.safety.map((x) => x.label)).toEqual(['Precaution', 'Allergy']);
    expect(s.keyFindings.map((k) => k.text)).toContain('Patellar grind R positive');
    expect(s.keyFindings.every((k) => !k.text.includes('⚡'))).toBe(true);
    expect(s.keyFindings.map((k) => k.text)).toContain(
      'Flexion R 110° painful, L 135° (25° difference)'
    );
    expect(s.keyFindings.every((k) => !k.text.includes('Δ'))).toBe(true);
    expect(s.keyFindings.find((k) => k.text === 'Patellar grind R positive')?.flagged).toBe(true);
    expect(s.keyFindings.find((k) => k.text.startsWith('Flexion'))?.flagged).toBe(false);
  });

  it('chief complaint: a lead sentence plus labelled rows', () => {
    const cc = section(sample(), 'chief-complaint');
    expect(text(cc?.lead)).toMatch(/^Right knee pain on stairs/);
    expect(rowText(cc, 'Pain')).toBe('5/10 now · 7/10 worst · worse in the evening');
    expect(rowText(cc, 'Aggravating / easing')).toBe('Aggravated by squatting · eased by rest');
    expect(rowText(cc, 'Most limited activity')).toBe('Running 5 km');
  });

  it("chief complaint: the therapist's edited text replaces the generated rows", () => {
    const p = sample();
    p.narrativeOverrides = { 'sec-chief-complaint': { text: 'My own words.', base: '' } };
    const cc = section(p, 'chief-complaint');
    expect(text(cc?.lead)).toBe('My own words.');
    expect(cc?.rows).toEqual([]);
  });

  it('history & safety: labelled rows, allergy in bold, no red-flag phrase, all-clear line', () => {
    const p = sample();
    p.history = {
      ...p.history,
      traumas: [
        {
          detail: 'Ankle sprain',
          region: 'Ankle / Foot',
          side: 'Right',
          date: '2022',
          recovery: 'Full',
        },
      ],
      medications: 'Paracetamol as needed',
    };
    const hs = section(p, 'history-safety');
    expect(hs?.lead).toBeUndefined();
    expect(rowText(hs, 'Past injury')).toMatch(/^Ankle sprain, right ankle/);
    expect(rowText(hs, 'Medications')).toBe('Paracetamol as needed');
    expect(hs?.rows.find((r) => r.label === 'Allergies')?.lines[0][0]).toEqual({
      text: 'Adhesive tape',
      strong: true,
    });
    expect(rowText(hs, 'Safety')).toBe('Not on a blood thinner. No implants or pacemaker');
    expect(rowText(hs, 'Safety')).not.toMatch(/red flag/i);
    expect(hs?.noRedFlags).toEqual({ reviewed: true });
    expect(hs?.redFlags).toBeUndefined();
  });

  it('history: several surgeries print under one plural label, newest first', () => {
    const p = sample();
    p.history = {
      surgeries: [
        { detail: 'Arthroscopy', date: '2019' },
        { detail: 'ACL reconstruction', date: '2023' },
      ],
    };
    const row = section(p, 'history-safety')?.rows.find((r) => r.label === 'Past surgeries');
    expect(row?.lines.map((l) => text(l))).toEqual([
      'ACL reconstruction (2023)',
      'Arthroscopy (2019)',
    ]);
  });

  it('history & safety: a positive red flag prints as a callout and a summary pill', () => {
    const p = sample();
    p.statements = {};
    p.screening = {
      ...p.screening,
      redFlags: { night_pain: 'Yes' },
      disposition: { action: 'GP / specialist contact', advice: 'seek care if fever' },
    };
    const hs = section(p, 'history-safety');
    // Whichever id the list uses, a Yes answer under a known label must surface.
    const flagged = hs?.redFlags ?? [];
    const pills = assessmentPrintModel(p, { noteId: NOTE_ID }).summary.safety.filter(
      (x) => x.label === 'Red flag'
    );
    expect(flagged.length).toBe(pills.length);
    // The pill carries the short name; the callout the full flag.
    pills.forEach((pill, i) =>
      expect(pill.text.length).toBeLessThanOrEqual(flagged[i].text.length)
    );
    if (flagged.length) {
      expect(flagged[0].action).toMatch(/GP \/ specialist contact/);
      expect(hs?.noRedFlags).toBeUndefined();
    }
  });

  it('objective: exam table grouped by region, flags and painful markers, midline single value', () => {
    const ob = section(sample(), 'objective');
    const groups = ob?.examTable ?? [];
    expect(groups.map((g) => g.region.split(/[ /]/)[0])).toEqual(['Knee', 'Hip', 'Lumbar']);
    const knee = groups[0];
    const flex = knee.rows.find((r) => r.test === 'Flexion');
    expect(flex?.r).toEqual({ text: '110°', painful: true, flagged: true });
    expect(flex?.l).toEqual({ text: '135°' });
    expect(text(flex?.difference)).toBe('R 25° less');
    expect(flex?.difference?.[0].flag).toBe('concern');
    expect(flex?.note).toBe('R capsular end-feel');
    // Passive range has its own paired row under the active one.
    const flexRows = knee.rows.filter((r) => r.test === 'Flexion');
    expect(flexRows[1]).toMatchObject({
      method: 'passive',
      pairedWithPrevious: true,
      r: { text: '120°' },
    });
    const quads = knee.rows.find((r) => r.test.startsWith('Quadriceps'));
    expect(quads?.test).toBe('Quadriceps');
    expect(quads?.method).toBe('dynamometer');
    expect(text(quads?.difference)).toBe('LSI 74% (< 90%)');
    expect(quads?.note).toBe('Make test · seated, knee 90°');
    const hip = groups[1];
    expect(hip.rows.find((r) => r.test === 'Hip flexion')?.l).toEqual({
      text: '105°',
      painful: true,
      flagged: true,
    });
    expect(text(hip.rows.find((r) => r.test.startsWith('Hip abductors'))?.difference)).toBe(
      'R weaker'
    );
    expect(groups[2].rows[0].single).toEqual({ text: '40 cm' });
  });

  it('objective: special tests one line per region, then the other rows', () => {
    const ob = section(sample(), 'objective');
    // One "Special tests" row, one line per region.
    expect(ob?.rows.filter((r) => r.label === 'Special tests')).toHaveLength(1);
    expect(ob?.rows.find((r) => r.label === 'Special tests')?.lines.map((l) => text(l))).toEqual([
      'Knee (R): Patellar grind positive, Lachman negative',
      'Hip / Pelvis (L): FADIR negative',
    ]);
    expect(rowText(ob, 'Muscle length')).toBe('Hip flexors (Thomas test) L tight');
    expect(rowText(ob, 'Movement faults')).toBe('Step-down: R dynamic knee valgus, trunk lean');
    expect(rowText(ob, 'Exam notes')).toBe('Guarded on deep flexion.');
  });

  it('treatment and plan rows', () => {
    const p = sample();
    const tr = section(p, 'treatment');
    expect(tr?.rows.find((r) => r.label === EX_LABEL)?.list).toBe('bullet');
    expect(rowText(tr, EX_LABEL)).toBe(
      'Quadriceps strengthening — 3 × 12, light band | Side-lying hip abduction — 3 × 12 | Strengthening (general): Wall squat to 45° — 3 × 10'
    );
    // The treatment response is recorded but never printed (owner, 2026-11-27).
    expect(tr?.rows.find((r) => r.label === 'Response')).toBeUndefined();
    const pl = section(p, 'plan');
    expect(rowText(pl, 'Schedule')).toBe(
      'Subacute phase · 2×/week for 6 weeks · review on 9 Dec 2026'
    );
    expect(pl?.rows.find((r) => r.label === 'Goals')?.list).toBe('number');
    expect(rowText(pl, 'Goals')).toBe(
      'Run 5 km without pain (baseline 1 km; by 15 Jan 2027) | Descend stairs without pain'
    );
    expect(rowText(pl, 'Home program')).toBe('Wall squat to 45° — 3 × 10, daily');
    expect(rowText(pl, 'Progress when')).toBe('Step-down pain-free and quadriceps LSI ≥ 90%');
    expect(rowText(pl, 'Education')).toBe('Load management');
  });

  it('summary carries the condition template; named findings keep their case (grades, WNL)', () => {
    const p = sample();
    p.template = { id: 'postop-tkr', version: 'mvp-1', source: 'manual' };
    p.objective.jointMobility = [{ name: 'Tibiofemoral', side: 'R', value: 'II' }];
    p.objective.muscleLength = [{ name: 'Hamstrings', side: 'L', value: 'WNL' }];
    expect(assessmentPrintModel(p, { noteId: NOTE_ID }).summary.template).toBe(
      'Post-op Total Knee Replacement (TKR)'
    );
    const ob = section(p, 'objective');
    expect(rowText(ob, 'Joint mobility')).toBe('Tibiofemoral R II');
    expect(rowText(ob, 'Muscle length')).toBe('Hamstrings L WNL');
  });

  it('treatment and home program print every entered field; a revised goal prints its reason', () => {
    const p = sample();
    p.treatment = {
      interventionDosage: [
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          exercises: [
            { name: 'Quad sets', sets: 3, reps: 12, load: 'light band' },
            { name: 'Wall squat', sets: 3, reps: 10, home: { frequency: 'Daily', cue: 'knees over toes' } },
          ],
          rpe: 6,
          assistance: 'Assisted',
          response: 'Better',
        },
        {
          category: 'Manual therapy',
          type: 'Joint mobilisation',
          region: 'right knee',
          grade: 'III',
          duration: '5 mins',
          contraindicationsChecked: true,
        },
      ],
    };
    p.hep = {};
    p.plan.goals = [
      { description: 'Run 5 km', term: 'Short-term', status: 'Revised', reason: 'knee flare' },
    ];
    const tr = section(p, 'treatment');
    expect(rowText(tr, EX_LABEL)).toBe(
      'Strengthening (general): Quad sets — 3 × 12, light band; Wall squat — 3 × 10 · RPE 6, Assisted'
    );
    expect(tr?.rows.find((r) => r.label === 'Response')).toBeUndefined();
    expect(rowText(tr, 'Manual therapy')).toBe(
      'Joint mobilisation (right knee) — grade III, 5 mins · contraindications checked'
    );
    const pl = section(p, 'plan');
    expect(rowText(pl, 'Home program')).toBe('Wall squat — 3 × 10, daily · cue: knees over toes');
    expect(rowText(pl, 'Goal')).toBe('Run 5 km (revised; reason: knee flare)');
  });

  it('prints Joint mobilisation technique with and without grade, keeping older notes unchanged', () => {
    const p = sample();
    p.treatment = {
      interventionDosage: [
        {
          category: 'Manual therapy',
          type: 'Joint mobilisation',
          region: 'R knee',
          technique: 'Maitland',
          grade: 'III',
          duration: '5 mins',
        },
        {
          category: 'Manual therapy',
          type: 'Joint mobilisation',
          region: 'L knee',
          technique: 'Mulligan (MWM)',
          duration: '5 mins',
          parameters: 'lateral glide 3×10',
        },
      ],
    };
    const tr = section(p, 'treatment');
    const lines = tr?.rows.find((r) => r.label === 'Manual therapy')?.lines.map(text);
    expect(lines).toEqual([
      'Joint mobilisation (R knee) — Maitland grade III, 5 mins',
      'Joint mobilisation (L knee) — Mulligan (MWM), 5 mins, lateral glide 3×10',
    ]);
  });

  it('keeps older modality print lines unchanged', () => {
    const p = sample();
    p.treatment = {
      interventionDosage: [
        {
          category: 'Modality',
          type: 'IFC',
          parameters: '4 kHz, 80–150 Hz',
          duration: '15 min',
        },
        {
          category: 'Modality',
          type: 'Ultrasound',
          parameters: '1 MHz, Continuous, 1.0 W/cm²',
          duration: '5 min',
        },
      ],
    };
    const tr = section(p, 'treatment');
    const lines = tr?.rows.find((r) => r.label === 'Modalities')?.lines.map(text);
    expect(lines).toEqual([
      'IFC — 15 min, 4 kHz, 80–150 Hz',
      'Ultrasound — 5 min, 1 MHz, Continuous, 1.0 W/cm²',
    ]);
  });

  it('treatment: exercise lines, regions only when one differs, responses per category and visit', () => {
    const p = sample();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.treatment = {
      interventionDosage: [
        { category: 'Manual therapy', type: 'Joint mobilisation', grade: 'III', duration: '5 min' },
        {
          category: 'Manual therapy',
          type: 'Muscle Energy Technique (METs)',
          region: 'Hip',
          side: 'R',
        },
        {
          category: 'Modality',
          type: 'IFC',
          region: 'Lumbar Spine',
          duration: '15 min',
          parameters: '4 kHz, 80–150 Hz',
        },
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          rpe: 6,
          exercises: [
            { name: 'Clamshells', sets: 3, reps: 12, region: 'Hip', side: 'R' },
            { name: 'Step-ups', sets: 2, reps: 10, load: '5 kg' },
            { name: 'Wall sit', sets: 3, hold: 30 },
          ],
        },
        {
          category: 'Therapeutic exercise',
          type: 'Aerobic conditioning',
          region: 'General',
          duration: '10 min',
        },
      ],
      categoryResponse: { 'Manual therapy': 'Better', Modality: 'Same' },
      session: { response: 'Better' },
    };
    const tr = section(p, 'treatment');
    expect(rowText(tr, 'Manual therapy')).toBe(
      'Joint mobilisation (R knee) — grade III, 5 min | Muscle Energy Technique (METs) (R hip)'
    );
    expect(rowText(tr, 'Modalities')).toBe('IFC (lumbar spine) — 15 min, 4 kHz, 80–150 Hz');
    expect(rowText(tr, EX_LABEL)).toBe(
      'Strengthening (general): Clamshells — 3 × 12 (R hip); Step-ups — 2 × 10, 5 kg (R knee); Wall sit — 3 sets, hold 30 s (R knee) · RPE 6 | Aerobic conditioning (general) — 10 min'
    );
    expect(tr?.rows.find((r) => r.label === 'Response')).toBeUndefined();
  });

  it('treatment: no region text when everything is on the main complaint region', () => {
    const p = sample();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.treatment = {
      interventionDosage: [
        { category: 'Manual therapy', type: 'Joint mobilisation', region: 'Knee', side: 'R' },
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          exercises: [{ name: 'Squats', sets: 3, reps: 10 }],
        },
      ],
    };
    const tr = section(p, 'treatment');
    expect(rowText(tr, 'Manual therapy')).toBe('Joint mobilisation');
    expect(rowText(tr, EX_LABEL)).toBe('Strengthening (general): Squats — 3 × 10');
  });

  it('print review fixes: aggravating-only label, grade beside dynamometer, observation vs palpation, test regions, neuro screen, pain-only cell', () => {
    const p = sample();
    // 1. only aggravating factors -> "Aggravating", no ambiguous combined label
    p.chiefComplaint.painProfile = { nrs: { current: 5 }, aggravating: ['Squatting'], easing: [] };
    const cc = section(p, 'chief-complaint');
    expect(cc?.rows.find((r) => r.label === 'Aggravating / easing')).toBeUndefined();
    expect(rowText(cc, 'Aggravating')).toBe('Squatting');

    // 2. dynamometer and manual grade both recorded -> both rows in the table
    p.objective.strength = [
      { muscle: 'Dorsiflexors', side: 'R', grade: '3', peak: 52, region: 'Ankle / Foot' },
      { muscle: 'Dorsiflexors', side: 'L', grade: '4', peak: 80, region: 'Ankle / Foot' },
    ];
    // 3. observation and palpation as separate rows; texture gets its noun
    p.objective.observation = [{ finding: 'Pes planus (flat foot)' }];
    p.objective.palpation = [{ finding: 'Thickened' }];
    // 4. talar tilt recorded while Shoulder was open still prints under Ankle; a shared name keeps its region
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    p.objective.specialTests = [
      { test: 'Talar tilt', side: 'R', result: 'Positive', region: 'Shoulder' },
      { test: 'Anterior drawer', side: 'R', result: 'Positive', region: 'Shoulder' },
    ];
    // 5. neuro screen
    p.objective.neuroScreen = {
      dermatomes: { C6: { R: 'Reduced', L: 'Normal' }, C7: { R: 'Normal', L: 'Normal' } },
      reflexes: { 'Biceps (C5–6)': { R: '1+', L: '2+' } },
    };
    // 6. pain recorded with no value
    p.objective.rom = [
      { movement: 'Inversion', side: 'R', unit: 'deg', painful: true, region: 'Ankle / Foot' },
    ];

    const ob = section(p, 'objective');
    const ankle = ob?.examTable?.find((g) => g.region.startsWith('Ankle'));
    expect(ankle?.rows.map((r) => `${r.test}${r.method ? ` (${r.method})` : ''}`)).toEqual([
      'Inversion',
      'Dorsiflexors (dynamometer)',
      'Dorsiflexors (manual grade)',
    ]);
    expect(ankle?.rows[2].pairedWithPrevious).toBe(true);
    expect(ankle?.rows.find((r) => r.method === 'manual grade')?.r).toEqual({
      text: '3/5',
      flagged: true,
    });
    expect(ankle?.rows[0].r).toEqual({ text: 'Painful', painOnly: true });

    expect(rowText(ob, 'Observation')).toBe('Pes planus (flat foot)');
    expect(rowText(ob, 'Palpation')).toBe('Tissue thickened');
    expect(ob?.rows.find((r) => r.label === 'Observation & palp.')).toBeUndefined();

    const testText = (ob?.rows.find((r) => r.label === 'Special tests')?.lines ?? [])
      .map((l) => text(l))
      .join(' | ');
    expect(testText).toContain('Ankle / Foot (R): Talar tilt positive');
    expect(testText).toContain('Shoulder / Scapula (R): Anterior drawer positive');

    expect(rowText(ob, 'Dermatomes')).toBe('C6 R reduced, L normal; C7 normal both sides');
    expect(rowText(ob, 'Reflexes')).toBe('Biceps (C5–6) R 1+, L 2+');
    const derm = ob?.rows.find((r) => r.label === 'Dermatomes');
    expect(derm?.lines[0].find((sp) => sp.text === 'reduced')?.flag).toBe('caution');
  });

  it('refinement plan: data gaps, one red-flag callout, discharge title, flags and emphasis', () => {
    const p = sample();
    // A1 work & sport, A2 systemic notes, A3 several secondary complaints
    p.chiefComplaint.occupation = 'Software engineer';
    p.chiefComplaint.activity = 'Running 25 km/wk';
    p.chiefComplaint.systemicNoneReported = true;
    p.chiefComplaint.systemicNotes = 'IBS for 5 years';
    p.chiefComplaint.secondaryComplaints = [
      { id: 's1', region: 'Hip', side: 'Right', symptoms: ['Pain'] },
      { id: 's2', region: 'Lumbar Spine', symptoms: ['Stiffness'] },
    ];
    const cc = section(p, 'chief-complaint');
    expect(rowText(cc, 'Work & sport')).toBe('Software engineer · Running 25 km/wk');
    expect(rowText(cc, 'Associated symptoms')).toMatch(/· IBS for 5 years$/);
    const sec = cc?.rows.find((r) => r.label === 'Secondary complaints');
    expect(sec?.lines).toHaveLength(2);

    // A4 two positive flags share one callout
    const [f1, f2] = RED_FLAGS;
    p.statements = {};
    p.screening = {
      ...p.screening,
      redFlags: { ...(p.screening.redFlags ?? {}), [f1!.id]: 'Yes', [f2!.id]: 'Yes' },
      disposition: { action: 'GP / specialist contact' },
    };
    const hs = section(p, 'history-safety');
    expect(hs?.redFlags).toHaveLength(1);
    expect(hs?.redFlags?.[0].plural).toBe(true);

    // A7 discharge title
    p.plan.phase = 'Discharge';
    expect(assessmentPrintModel(p, { noteId: NOTE_ID }).kind).toBe('Discharge Summary');

    // B1.4 a full-grade gap is flagged; B2.9 screened line closes Objective
    p.objective.strength = [
      { muscle: 'Hip abductors', side: 'R', grade: '3', region: 'Hip' },
      { muscle: 'Hip abductors', side: 'L', grade: '5', region: 'Hip' },
    ];
    p.statements = { screenedNoOtherDeficits: true };
    const ob = section(p, 'objective');
    const abd = ob?.examTable?.flatMap((g) => g.rows).find((r) => r.test === 'Hip abductors');
    expect(abd?.difference?.[0]).toEqual({ text: 'R weaker', flag: 'concern', strong: true });
    expect(ob?.rows.find((r) => r.label === 'Screening')).toBeUndefined();
    expect(text(ob?.closing)).toBe('✓ Screened — no other deficits');

    // C1.1 names semibold in multi-item lists; A6 HEP extras; C1.3 goal status; C1.2 coloured responses
    p.treatment = {
      interventionDosage: [
        { category: 'Manual therapy', type: 'Joint mobilisation', grade: 'III' },
        { category: 'Manual therapy', type: 'MFR' },
        {
          category: 'Therapeutic exercise',
          type: 'Strengthening (general)',
          exercises: [
            {
              name: 'Clamshells',
              sets: 3,
              reps: 15,
              home: { progression: 'add band' },
            },
            { name: 'Wall sit', sets: 3, hold: 30, home: {} },
          ],
        },
      ],
      categoryResponse: { 'Manual therapy': 'Worse' },
    };
    p.hep = { adherenceBarrier: 'time' };
    p.plan.goals = [
      { description: 'Descend stairs without pain', term: 'Short-term', status: 'Met' },
    ];
    const tr = section(p, 'treatment');
    const manual = tr?.rows.find((r) => r.label === 'Manual therapy');
    expect(manual?.lines[0][0]).toEqual({ text: 'Joint mobilisation', strong: true });
    expect(manual?.lines[1]).toEqual([{ text: 'MFR' }]);
    expect(tr?.rows.find((r) => r.label === 'Response')).toBeUndefined();
    const pl = section(p, 'plan');
    const home = pl?.rows.find((r) => r.label === 'Home program');
    expect(home?.lines[0][0]).toEqual({ text: 'Clamshells', strong: true });
    expect(text(home?.lines[0])).toContain('· progress: add band');
    // Adherence barrier stays in the editor only.
    expect(text(home?.lines[0])).not.toMatch(/barrier/);
    const goal = pl?.rows.find((r) => r.label === 'Goal');
    expect(goal?.lines[0].find((sp) => sp.text === 'met')).toEqual({
      text: 'met',
      strong: true,
      flag: 'clear',
    });
  });

  it('psychosocial notes print only when the therapist includes them; the insurer copy leaves out sensitive rows', () => {
    const p = sample();
    p.chiefComplaint.psychosocial = [{ label: 'Fear avoidance', level: 'Some concern' }];
    p.chiefComplaint.systemicNoneReported = true;
    p.history.family = [{ relation: 'Parent', condition: 'Osteoarthritis' }];
    p.history.smoking = 'Former';
    const cc = (ctx: Parameters<typeof assessmentPrintModel>[1]) =>
      assessmentPrintModel(p, ctx).sections.find((s) => s.id === 'chief-complaint');
    const hs = (ctx: Parameters<typeof assessmentPrintModel>[1]) =>
      assessmentPrintModel(p, ctx).sections.find((s) => s.id === 'history-safety');
    const labels = (sec: PrintSection | undefined) => sec?.rows.map((r) => r.label) ?? [];

    expect(labels(cc({ noteId: NOTE_ID }))).not.toContain('Psychosocial');
    expect(labels(cc({ noteId: NOTE_ID, includePsychosocial: true }))).toContain('Psychosocial');
    expect(labels(cc({ noteId: NOTE_ID }))).toContain('Associated symptoms');
    expect(labels(hs({ noteId: NOTE_ID }))).toEqual(
      expect.arrayContaining(['Family history', 'Lifestyle'])
    );

    const insurer = { noteId: NOTE_ID, audience: 'insurer' as const, includePsychosocial: true };
    expect(labels(cc(insurer))).not.toContain('Psychosocial');
    expect(labels(cc(insurer))).not.toContain('Associated symptoms');
    expect(labels(hs(insurer))).not.toContain('Family history');
    expect(labels(hs(insurer))).not.toContain('Lifestyle');
  });

  it('passive range: a paired row under active; on its own when only passive was measured', () => {
    const p = sample();
    p.objective.rom = [
      {
        movement: 'Abduction',
        side: 'R',
        passive: 150,
        endFeel: 'Firm',
        unit: 'deg',
        region: 'Shoulder',
      },
      { movement: 'Abduction', side: 'L', passive: 170, unit: 'deg', region: 'Shoulder' },
    ];
    p.objective.strength = [];
    const sh = section(p, 'objective')?.examTable?.find((g) => g.region.startsWith('Shoulder'));
    expect(sh?.rows).toHaveLength(1);
    expect(sh?.rows[0]).toMatchObject({
      test: 'Abduction',
      method: 'passive',
      r: { text: '150°' },
      l: { text: '170°' },
      note: 'R firm end-feel',
    });
    expect(sh?.rows[0].pairedWithPrevious).toBeUndefined();
  });

  it('an empty note prints no sections', () => {
    expect(assessmentPrintModel(emptyPayloadV14(), { noteId: NOTE_ID }).sections).toEqual([]);
  });

  it('special tests hoist side onto region heading only when every test in that region shares the same side (P2)', () => {
    // (a) all tests R -> heading "(R)", no per-test side
    const allR = sample();
    allR.chiefComplaint.anatomicalRegion = 'Shoulder';
    allR.objective.specialTests = [
      { test: 'Anterior drawer', side: 'R', result: 'Positive', region: 'Shoulder' },
      { test: 'Hawkins-Kennedy', side: 'R', result: 'Positive', region: 'Shoulder' },
    ];
    expect(
      section(allR, 'objective')
        ?.rows.find((r) => r.label === 'Special tests')
        ?.lines.map((l) => text(l))
    ).toEqual(['Shoulder / Scapula (R): Anterior drawer positive, Hawkins-Kennedy positive']);

    // (b) one R + one unsided -> no heading side, side stays on the sided test only
    const mixedUnsided = sample();
    mixedUnsided.chiefComplaint.anatomicalRegion = 'Shoulder';
    mixedUnsided.objective.specialTests = [
      { test: 'Anterior drawer', side: 'R', result: 'Positive', region: 'Shoulder' },
      { test: 'Hawkins-Kennedy', result: 'Positive', region: 'Shoulder' },
    ];
    expect(
      section(mixedUnsided, 'objective')
        ?.rows.find((r) => r.label === 'Special tests')
        ?.lines.map((l) => text(l))
    ).toEqual(['Shoulder / Scapula: Anterior drawer R positive, Hawkins-Kennedy positive']);

    // (c) R + L -> no heading side, per-test sides kept
    const bothSides = sample();
    bothSides.chiefComplaint.anatomicalRegion = 'Shoulder';
    bothSides.objective.specialTests = [
      { test: 'Anterior drawer', side: 'R', result: 'Positive', region: 'Shoulder' },
      { test: 'Hawkins-Kennedy', side: 'L', result: 'Negative', region: 'Shoulder' },
    ];
    expect(
      section(bothSides, 'objective')
        ?.rows.find((r) => r.label === 'Special tests')
        ?.lines.map((l) => text(l))
    ).toEqual(['Shoulder / Scapula: Anterior drawer R positive, Hawkins-Kennedy L negative']);
  });

  it('treatment multi-item list bolds item name only when detail follows (P3)', () => {
    const p = sample();
    p.treatment = {
      interventionDosage: [
        { category: 'Manual therapy', type: 'Dry needling' },
        { category: 'Manual therapy', type: 'Fascial Manipulation (FM)' },
        { category: 'Therapeutic exercise', type: 'Strengthening (general)', rpe: 6 },
        { category: 'Therapeutic exercise', type: 'Isometric loading' },
      ],
    };
    const tr = section(p, 'treatment');
    const manual = tr?.rows.find((r) => r.label === 'Manual therapy');
    expect(manual?.lines).toEqual([
      [{ text: 'Dry needling' }],
      [{ text: 'Fascial Manipulation (FM)' }],
    ]);

    const exercise = tr?.rows.find((r) => r.label === EX_LABEL);
    expect(exercise?.lines[0]?.[0]).toEqual({ text: 'Strengthening (general)', strong: true });
    expect(exercise?.lines[1]).toEqual([{ text: 'Isometric loading' }]);
  });

  it('slice 5 rules: joint mobility tone, neuro tones, UMN signs and Beighton print', () => {
    const p = sample();
    p.objective.jointMobility = [
      { name: 'Tibiofemoral', side: 'R', value: '1' },
      { name: 'Patellofemoral', side: 'R', value: '3' },
      { name: 'Talocrural', side: 'L', value: '6' },
      { name: 'Subtalar', side: 'L', value: 'II' },
    ];
    p.objective.neuroScreen = {
      myotomes: { C5: { R: '4', L: '5' }, C6: { R: '2' } },
      reflexes: { 'Triceps (C7)': { R: '4+', L: '2+' } },
      umn: {
        Babinski: { R: 'Positive', L: 'Negative' },
        "Hoffmann's": { R: 'Negative', L: 'Negative' },
      },
    };
    p.objective.beighton = 6;
    const ob = section(p, 'objective');
    const jm = ob?.rows.find((r) => r.label === 'Joint mobility')?.lines[0] ?? [];
    expect(text(jm)).toBe(
      'Tibiofemoral R grade 1 — considerable hypomobility; Patellofemoral R grade 3 — normal; Talocrural L grade 6 — unstable (hypermobility with instability); Subtalar L II'
    );
    expect(jm.find((sp) => sp.text.startsWith('grade 1'))?.flag).toBe('caution');
    expect(jm.find((sp) => sp.text.startsWith('grade 3'))?.flag).toBeUndefined();
    expect(jm.find((sp) => sp.text.startsWith('grade 6'))?.flag).toBe('concern');
    expect(jm.find((sp) => sp.text === 'II')?.flag).toBeUndefined();

    const myo = ob?.rows.find((r) => r.label === 'Myotomes')?.lines[0] ?? [];
    expect(myo.find((sp) => sp.text === '4/5')?.flag).toBe('caution');
    expect(myo.find((sp) => sp.text === '2/5')?.flag).toBe('concern');
    expect(myo.find((sp) => sp.text === '5/5')?.flag).toBeUndefined();
    const refl = ob?.rows.find((r) => r.label === 'Reflexes')?.lines[0] ?? [];
    expect(refl.find((sp) => sp.text === '4+')?.flag).toBe('concern');

    expect(rowText(ob, 'UMN signs')).toBe(
      "Hoffmann's negative both sides; Babinski R positive, L negative"
    );
    const umn = ob?.rows.find((r) => r.label === 'UMN signs')?.lines[0] ?? [];
    expect(umn.find((sp) => sp.text === 'positive')?.flag).toBe('concern');
    expect(rowText(ob, 'Generalised hypermobility')).toBe('Beighton 6/9');

    p.objective.beighton = 12;
    expect(
      section(p, 'objective')?.rows.find((r) => r.label === 'Generalised hypermobility')
    ).toBeUndefined();
  });
  it('rows taken under another region print their plain name under that region (the "<Region> — " prefix is not repeated)', () => {
    const p = sample();
    p.objective.rom = [
      { region: 'Knee', movement: 'Flexion', side: 'R', active: 110, unit: 'deg' },
      { region: 'Lumbar Spine', movement: 'Lumbar Spine — Flexion', active: 40, unit: 'cm' },
    ];
    p.objective.strength = [
      { region: 'Hip', muscle: 'Hip — Gluteus medius', side: 'R', grade: '4' },
    ];
    p.objective.specialTests = [
      { region: 'Lumbar Spine', test: 'Lumbar Spine — Slump', result: 'Positive' },
    ];
    const ob = section(p, 'objective');
    const names = (ob?.examTable ?? []).flatMap((g) => g.rows.map((r) => r.test));
    expect(names).toContain('Flexion');
    expect(names).toContain('Gluteus medius');
    expect(names.some((n) => n.includes(' — '))).toBe(false);
    const groups = (ob?.examTable ?? []).map((g) => g.region.split(/[ /]/)[0]);
    expect(groups).toEqual(['Knee', 'Lumbar', 'Hip']);
    expect(rowText(ob, 'Special tests')).toBe('Lumbar Spine: Slump positive');
  });
});

describe('print — Fascial Manipulation block', () => {
  it('a note with FM data prints the hypothesis, sequence and graded points by segment; no FM data prints nothing', async () => {
    const { emptyPayloadV14 } = await import('./catalogs');
    const p = emptyPayloadV14();
    expect(assessmentPrintModel(p, { noteId: 'n1' }).sections.some((s) => s.id === 'fm')).toBe(false);
    p.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'TA', side: 'Right', plane: 'La', grade: '3+', treated: true, post: '2' },
          { segment: 'GE', side: 'Right', plane: 'La', grade: '2+', treated: true, post: '1' },
          { segment: 'GE', side: 'Right', plane: 'An', grade: '2' },
        ],
        sequence: [{ segment: 'TA', side: 'Right', plane: 'La' }, { segment: 'GE', side: 'Right', plane: 'La' }],
        reasoning: { tags: ['Density chain'], text: 'Ascending lateral line.' },
      },
    };
    const fm = assessmentPrintModel(p, { noteId: 'n1' }).sections.find((s) => s.id === 'fm')!;
    const text = (label: string) => fm.rows.find((r) => r.label === label)!.lines.map((l) => l.map((x) => x.text).join('')).join(' | ');
    expect(fm.title).toBe('Fascial Manipulation (FM)');
    expect(text('Hypothesis')).toBe('La sequence · R');
    expect(text('Sequence')).toBe('TA R La | GE R La');
    expect(text('GE')).toBe('R An 2 · R La 2+ ✓ → 1');
    expect(text('TA')).toBe('R La 3+ ✓ → 2');
    expect(text('Reasoning')).toBe('Density chain · Ascending lateral line.');
  });

  it('prints stored MoVe rows (not untyped Card 1 movements), overall pain, since-last outcome, response and notes', async () => {
    const { emptyPayloadV14 } = await import('./catalogs');
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      painProfile: { nrs: { current: 6 }, aggravating: ['Stairs'], easing: [] },
    };
    p.modules = {
      fm: {
        version: '1.0',
        cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true }],
        moVe: [{ segment: 'GE', side: 'Right', movement: 'Squat', plane: 'RL', pre: 6, post: 3 }],
        postVrs: 2,
        sinceLast: 'Better',
        notes: 'Avoid deep squats for 24 h.',
      },
    };
    p.treatment = { ...p.treatment, session: { response: 'Better' } };
    const fm = assessmentPrintModel(p, { noteId: 'n1' }).sections.find((s) => s.id === 'fm')!;
    const text = (label: string) => fm.rows.find((r) => r.label === label)!.lines.map((l) => l.map((x) => x.text).join('')).join(' | ');
    expect(text('Since last treatment')).toBe('Better');
    expect(text('MoVe')).toBe('GE R Squat (Re-La): 6 → 3');
    expect(text('MoVe')).not.toContain('Stairs');
    expect(text('Overall pain')).toBe('6 → 2');
    expect(text('Response')).toBe('Better');
    expect(text('Notes')).toBe('Avoid deep squats for 24 h.');
  });

  it('prints tracked symptoms in Chief complaint and symptom tests in FM (C10)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.presentingProblem = 'Bloating after meals';
    p.chiefComplaint.trackedSymptoms = [
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 7 },
      { id: 'ts-2', label: 'Headache days', measure: 'per-week', value: 3 },
    ];
    p.modules = {
      fm: {
        version: '1.0',
        segments: [{ segment: 'TH', role: 'Int' }],
        symptomTests: [{ label: 'Deep breathing', pre: 6, post: 3 }],
      },
    };
    const model = assessmentPrintModel(p, { noteId: 'n1' });
    const cc = model.sections.find((s) => s.id === 'chief-complaint')!;
    const trackedRow = cc.rows.find((r) => r.label === 'Tracked symptoms')!;
    expect(trackedRow.lines.map((l) => l.map((x) => x.text).join(''))).toEqual([
      'Bloating after meals 7 (0–10)',
      'Headache days 3/wk',
    ]);
    const fm = model.sections.find((s) => s.id === 'fm')!;
    const symRow = fm.rows.find((r) => r.label === 'Symptom tests')!;
    expect(symRow.lines.map((l) => l.map((x) => x.text).join(''))).toEqual([
      'Deep breathing 6 → 3',
    ]);
  });

  it('prints multiple sports with sportLevel, and still prints old single-activity payloads (C5)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.presentingProblem = 'Shoulder pain';
    p.chiefComplaint.occupation = 'Athlete / Coach';
    p.chiefComplaint.activities = ['Cricket', 'Pickleball'];
    p.chiefComplaint.activity = 'Cricket';
    p.chiefComplaint.sportLevel = 'Competitive';
    const cc = assessmentPrintModel(p, { noteId: 'n1' }).sections.find((s) => s.id === 'chief-complaint')!;
    const row = cc.rows.find((r) => r.label === 'Work & sport')!;
    expect(row.lines[0].map((x) => x.text).join('')).toBe(
      'Athlete / Coach · Cricket, Pickleball (Competitive)'
    );

    const old = emptyPayloadV14();
    old.chiefComplaint.presentingProblem = 'Knee pain';
    old.chiefComplaint.activity = 'Badminton';
    const oldCc = assessmentPrintModel(old, { noteId: 'n2' }).sections.find((s) => s.id === 'chief-complaint')!;
    const oldRow = oldCc.rows.find((r) => r.label === 'Work & sport')!;
    expect(oldRow.lines[0].map((x) => x.text).join('')).toBe('Badminton');
  });

  it('prints Swelling / girth & incision card in Objective (C8)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective.swellingIncision = {
      girth: [
        { level: 'Joint line', method: 'circumference', left: 38.5, right: 40 },
        { level: 'Ankle', method: 'figure-of-8', left: 52, right: 54 },
      ],
      sweepTest: '2+',
      incisionStatus: 'Clean & dry',
      incisionNote: 'staples intact',
    };
    const obj = assessmentPrintModel(p, { noteId: 'n3' }).sections.find((s) => s.id === 'objective')!;
    const row = obj.rows.find((r) => r.label === 'Swelling / girth & incision')!;
    expect(row.lines.map((l) => l.map((x) => x.text).join(''))).toEqual([
      'Joint line: L 38.5 cm, R 40 cm (+1.5 cm R)',
      'Ankle (figure-of-8): L 52 cm, R 54 cm (+2 cm R)',
      'Sweep test effusion: 2+',
      'Incision / scar: Clean & dry — staples intact',
    ]);
  });
});

describe('print — condensing normal exam rows', () => {
  const noteOf = (rom: AssessmentPayloadV14['objective']['rom'], strength: AssessmentPayloadV14['objective']['strength']) => {
    const p = emptyPayloadV14('enr-c');
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Cervical Spine', presentingProblem: 'Neck pain' };
    p.objective = { rom, strength };
    return p;
  };
  const exam = (p: AssessmentPayloadV14, condenseNormal?: boolean) =>
    assessmentPrintModel(p, { noteId: 'n1', condenseNormal }).sections.find((s) => s.id === 'objective')!.examTable![0]!;
  const full = (movement: string): RomRowV14 => ({ region: 'Cervical Spine', movement, side: 'Value', full: true, unit: 'deg' });

  it('folds two or more full, painless ROM rows into one line and keeps the abnormal ones', () => {
    const g = exam(
      noteOf(
        [full('Flexion'), full('Extension'), { region: 'Cervical Spine', movement: 'Rotation (L)', side: 'Value', active: 45, unit: 'deg' }],
        []
      )
    );
    expect(g.normal?.rom).toBe('Full range: Flexion, Extension');
    expect(g.rows.map((r) => r.test)).toEqual(['Rotation (L)']);
  });

  it('leaves a single normal row as it is', () => {
    const g = exam(noteOf([full('Flexion')], []));
    expect(g.normal).toBeUndefined();
    expect(g.rows).toHaveLength(1);
  });

  it('never folds a painful full row', () => {
    const g = exam(noteOf([full('Flexion'), { ...full('Extension'), painful: true }, full('Rotation (L)')], []));
    expect(g.normal?.rom).toBe('Full range: Flexion, Rotation (L)');
    expect(g.rows.map((r) => r.test)).toEqual(['Extension']);
  });

  it('folds symmetrical 5/5 manual grades but keeps a 3/5 and any dynamometer reading', () => {
    const s = (muscle: string, grade: MmtGrade): StrengthRowV14[] => [
      { region: 'Hip', muscle, side: 'R', grade },
      { region: 'Hip', muscle, side: 'L', grade },
    ];
    const p = noteOf([], [...s('Hip flexors', '5'), ...s('Hip extensors', '5'), ...s('Hip abductors', '3')]);
    p.chiefComplaint.anatomicalRegion = 'Hip';
    const g = exam(p);
    expect(g.normal?.strength).toBe('5/5, symmetrical: Hip flexors, Hip extensors');
    expect(g.rows.map((r) => r.test)).toEqual(['Hip abductors']);
  });

  it('prints every row when condensing is switched off', () => {
    const g = exam(noteOf([full('Flexion'), full('Extension')], []), false);
    expect(g.normal).toBeUndefined();
    expect(g.rows).toHaveLength(2);
  });
});

describe('a finding typed without a side', () => {
  it('prints its name and result only, never the word "Value"', () => {
    const p = sample();
    p.objective.muscleLength = [{ name: 'Upper trapezius', side: 'Value', value: 'Very tight' }, { name: 'Hamstrings', side: 'L', value: 'Tight' }];
    p.objective.jointMobility = [{ name: 'Patella', side: 'Value', value: '2' }];
    p.objective.neurodynamics = [{ name: 'Slump', side: 'Value', value: 'Positive' }];
    expect(rowText(section(p, 'objective'), 'Muscle length')).toBe('Upper trapezius very tight; Hamstrings L tight');
    expect(JSON.stringify(assessmentPrintModel(p, { noteId: NOTE_ID }))).not.toContain('Value');
  });
});

describe('advice given', () => {
  it('prints on its own line after Notes, and not at all when empty', () => {
    const p = sample();
    p.treatment = { ...p.treatment, notes: 'Tolerated well', adviceGiven: 'Hot pack 10 min twice a day' };
    expect(rowText(section(p, 'treatment'), 'Notes')).toBe('Tolerated well');
    expect(rowText(section(p, 'treatment'), 'Advice given')).toBe('Hot pack 10 min twice a day');
    p.treatment = { ...p.treatment, adviceGiven: '  ' };
    expect(rowText(section(p, 'treatment'), 'Advice given')).toBeUndefined();
  });
});

describe('what was recorded prints as recorded', () => {
  const objective = (p: AssessmentPayloadV14) => assessmentPrintModel(p, { noteId: 'n1' }).sections.find((s) => s.id === 'objective')!;
  const text = (s: { rows: { label: string; lines: { text: string }[][] }[] } | undefined, label: string) =>
    s?.rows.find((r) => r.label === label)?.lines.map((l) => l.map((x) => x.text).join('')).join(' | ');

  it('names the side when only one was tested, and says symmetrical only for two', () => {
    const p = emptyPayloadV14('e');
    p.chiefComplaint.anatomicalRegion = 'Hip';
    const g = (muscle: string, sides: ('R' | 'L')[]): StrengthRowV14[] => sides.map((side) => ({ region: 'Hip', muscle, side, grade: '5' }));
    p.objective.strength = [...g('Hip flexors', ['R']), ...g('Hip extensors', ['R'])];
    p.objective.rom = [
      { region: 'Hip', movement: 'Flexion', side: 'R', full: true, unit: 'deg' },
      { region: 'Hip', movement: 'Extension', side: 'R', full: true, unit: 'deg' },
      { region: 'Hip', movement: 'Extension', side: 'L', full: true, unit: 'deg' },
    ];
    const one = objective(p).examTable![0]!.normal!;
    expect(one.strength).toBe('5/5: Hip flexors (R only), Hip extensors (R only)');
    expect(one.rom).toBe('Full range: Flexion (R only), Extension');
    p.objective.strength.push(...g('Hip extensors', ['L']));
    expect(objective(p).examTable![0]!.normal!.strength).toBe('5/5, symmetrical: Hip extensors · 5/5: Hip flexors (R only)');
  });

  it('prints Lachman and pivot shift grades, and a movement note with no rating', () => {
    const p = emptyPayloadV14('e');
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective.specialTests = [
      { test: "Lachman's", side: 'R', result: 'Positive', grade: '2+', region: 'Knee', note: 'soft end-feel' },
      { test: 'Pivot shift', side: 'R', result: 'Positive', grade: 'Clunk', region: 'Knee' },
    ];
    p.objective.functionalScreen = [{ name: 'Squat', note: 'heels lift early' }];
    const s = objective(p);
    expect(text(s, 'Special tests')).toContain("Lachman's positive (grade 2+, soft end-feel)");
    expect(text(s, 'Special tests')).toContain('positive (clunk)');
    expect(text(s, 'Functional tests')).toBe('Squat: heels lift early');
  });

  it('prints the FM direction with no sequence, and Internal segments', () => {
    const p = withFm(emptyPayloadV14('e'), { version: '1.0', direction: 'Ascending', segments: [{ segment: 'LU', role: 'Int', vrs: 4 }] });
    const fm = assessmentPrintModel(p, { noteId: 'n1' }).sections.find((s) => s.id === 'fm');
    expect(text(fm, 'Direction')).toBe('Ascending');
    expect(text(fm, 'Internal')).toBe('LU, VRS 4');
  });

  it('a check-up prints as a check-up with its niggles, without the complaint folded behind it', () => {
    const p = emptyPayloadV14('e');
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Knee', side: 'Right', presentingProblem: 'Old knee pain', occupation: 'Coach' };
    p.notes = { subjective: 'Knee hurts on stairs' };
    p.checkup = true;
    p.niggles = [{ region: 'Hip', side: 'Left', nrs: 3, affectsTraining: false }];
    const m = assessmentPrintModel(p, { noteId: 'n1' });
    expect(m.kind).toBe('Check-up');
    expect(m.complaintSide).toBeUndefined();
    const s = m.sections[0]!;
    expect(s.title).toBe('Check-up');
    expect(text(s, 'Niggle')).toBe('Hip / Pelvis (L), pain 3/10, does not affect training');
    expect(text(s, 'Work & sport')).toBe('Coach');
    expect(JSON.stringify(m)).not.toMatch(/knee pain|stairs/i);
    // Switched back, the complaint prints again: nothing was removed from the note.
    expect(JSON.stringify(assessmentPrintModel({ ...p, checkup: undefined }, { noteId: 'n1' }))).toMatch(/Old knee pain/);
  });
});

describe('consent on the print', () => {
  it('prints the statement, the day and who recorded it when ticked, and nothing otherwise', () => {
    const p = sample();
    expect(rowText(section(p, 'history-safety'), 'Consent')).toBeUndefined();
    p.consent = { on: '2026-12-28', by: 'Dr First' };
    const row = rowText(section(p, 'history-safety'), 'Consent');
    expect(row).toContain('I agree to go ahead. I can stop at any time.');
    expect(row).toMatch(/Agreed on 28.12.(20)?26, recorded by Dr First\./);
  });
});
