import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import type { AssessmentPayloadV14 } from './payload';
import {
  buildPatientSummary,
  EXERCISES_IN_PROGRAM_TEXT,
  exerciseDetail,
  matchLibraryExercise,
  normalizeExerciseName,
  SUMMARY_FOOTER,
  type SummaryLibraryExercise,
} from './patientSummary';

function base(): AssessmentPayloadV14 {
  const p = emptyPayloadV14('enr-1');
  p.impression = { workingDiagnosis: 'Patellofemoral pain: the front of the knee is irritated by stairs and running.', precautions: 'No deep squats\nAvoid running on hills' };
  p.plan = {
    goals: [
      { description: 'Run 5 km without pain', term: 'Long-term', status: 'Active', targetDate: '2027-02-01' },
      { description: 'Climb stairs comfortably', term: 'Short-term', status: 'Active' },
      { description: 'Old goal', term: 'Short-term', status: 'Discontinued' },
      { description: 'Walk without a limp', term: 'Short-term', status: 'Met' },
    ],
    frequencyPerWeek: 3,
    durationWeeks: 4,
    nextReview: '2026-12-28',
    education: ['Apply ice for 10 minutes after exercise'],
    nextVisitMemo: 'Progress to single-leg squats',
  };
  p.treatment.interventionDosage = [
    {
      category: 'Therapeutic exercise',
      type: 'Strengthening (general)',
      exercises: [
        { name: 'Straight leg raise', sets: 3, reps: 10, home: { frequency: 'Daily' } },
        { name: 'Clamshell', sets: 2, reps: 15, hold: 5, home: { frequency: '2x/day', cue: 'Keep feet together' } },
      ],
    },
  ];
  return p;
}

const lib = (id: string, title: string, extra: Partial<SummaryLibraryExercise> = {}): SummaryLibraryExercise => ({
  id,
  title,
  otherNames: [],
  mediaType: 'stills',
  mediaKeys: ['k1', 'k2'],
  mediaCaptions: ['Start', 'End'],
  thumbKey: null,
  ...extra,
});

const keys = (p: ReturnType<typeof buildPatientSummary>) => p.blocks.map((b) => b.key);

describe('buildPatientSummary', () => {
  it('builds every block in page order with the plain wording', () => {
    const s = buildPatientSummary(base(), { phone: '+91 99999 00000' });
    expect(s.title).toBe('Visit Summary');
    expect(keys(s)).toEqual(['findings', 'goals', 'exercises', 'dos', 'donts', 'plan', 'contact']);
    expect(s.footer).toBe(SUMMARY_FOOTER);
    expect(s.blocks.find((b) => b.key === 'findings')?.lines[0]).toContain('Patellofemoral pain');
    expect(s.blocks.find((b) => b.key === 'donts')?.lines).toEqual(['No deep squats', 'Avoid running on hills']);
    expect(s.blocks.find((b) => b.key === 'dos')?.lines).toEqual(['Apply ice for 10 minutes after exercise']);
    expect(s.blocks.find((b) => b.key === 'contact')?.lines[0]).toContain('Clinic phone: +91 99999 00000.');
  });

  it('lists short-term goals first and leaves out met and discontinued ones', () => {
    const goals = buildPatientSummary(base(), {}).blocks.find((b) => b.key === 'goals')?.lines;
    expect(goals).toEqual(['Climb stairs comfortably', 'Run 5 km without pain (by 01/02/27)']);
  });

  it('writes the plan in plain words and hides the memo unless ticked', () => {
    const plan = (edits?: Parameters<typeof buildPatientSummary>[3]) =>
      buildPatientSummary(base(), {}, [], edits).blocks.find((b) => b.key === 'plan')?.lines;
    expect(plan()).toEqual(['3 visits a week for 4 weeks', 'Next review: 28/12/26']);
    expect(plan({ showMemo: true })).toEqual(['3 visits a week for 4 weeks', 'Next review: 28/12/26', 'Next visit: Progress to single-leg squats']);
  });

  it('leaves out blocks with nothing in them', () => {
    const p = emptyPayloadV14('enr-1');
    const s = buildPatientSummary(p, {});
    expect(keys(s)).toEqual(['contact']);
    expect(s.all.map((b) => b.key)).toHaveLength(7);
  });

  it('never prints clinical scores, red flags or psychosocial notes', () => {
    const p = base();
    p.chiefComplaint = { ...p.chiefComplaint, presentingProblem: 'SECRET-COMPLAINT' } as AssessmentPayloadV14['chiefComplaint'];
    p.notes = { subjective: 'SECRET-SUBJECTIVE', objective: 'SECRET-OBJECTIVE' };
    const all = JSON.stringify(buildPatientSummary(p, {}).blocks);
    expect(all).not.toContain('SECRET');
  });

  it('uses saved edits: replaced text, hidden blocks and removed exercises', () => {
    const s = buildPatientSummary(base(), {}, [], {
      blocks: { findings: { text: 'Your knee is irritated.' }, goals: { hidden: true } },
      excludeExercises: ['Clamshell'],
    });
    expect(s.blocks.find((b) => b.key === 'findings')).toMatchObject({ lines: ['Your knee is irritated.'], edited: true });
    expect(keys(s)).not.toContain('goals');
    expect(s.blocks.find((b) => b.key === 'exercises')?.exercises?.map((e) => e.name)).toEqual(['Straight leg raise']);
    // hidden blocks still show in the edit list
    expect(s.all.find((b) => b.key === 'goals')?.lines.length).toBeGreaterThan(0);
  });
});

describe('exercises and library pictures', () => {
  it('describes an exercise in plain words', () => {
    expect(exerciseDetail({ name: 'x', sets: 3, reps: 10, frequency: 'Daily' })).toBe('3 × 10, daily');
    expect(exerciseDetail({ name: 'x', reps: 12, hold: 5, load: '2 kg', frequency: 'EOD' })).toBe('12 repetitions, hold 5 s, 2 kg, every other day');
    expect(exerciseDetail({ name: 'x' })).toBe('');
  });

  it('matches by exact name, other name or id, and never by a near name', () => {
    const library = [lib('a', 'Straight Leg Raise', { otherNames: ['SLR'] }), lib('b', 'Clamshells')];
    expect(matchLibraryExercise({ name: ' straight  leg raise ' }, library)?.id).toBe('a');
    expect(matchLibraryExercise({ name: 'slr' }, library)?.id).toBe('a');
    expect(matchLibraryExercise({ name: 'Clamshell' }, library)).toBeNull();
    expect(matchLibraryExercise({ name: 'Anything typed', exerciseId: 'b' }, library)?.id).toBe('b');
    expect(matchLibraryExercise({ name: 'Anything', exerciseId: 'gone' }, library)).toBeNull();
    expect(normalizeExerciseName('Bridge (double-leg)')).toBe('bridge double leg');
  });

  it('gives a library exercise one picture and leaves the rest as text', () => {
    const library = [lib('a', 'Straight Leg Raise')];
    const rows = buildPatientSummary(base(), {}, library).blocks.find((b) => b.key === 'exercises')?.exercises;
    expect(rows?.[0]).toMatchObject({ name: 'Straight leg raise', libraryId: 'a', pictureKey: 'k2' });
    expect(rows?.[1]).toMatchObject({ name: 'Clamshell', note: 'Keep feet together' });
    expect(rows?.[1].pictureKey).toBeUndefined();
    expect(rows?.[1].libraryId).toBeUndefined();
  });

  it('still shows a picture when the library hides pictures in lists', () => {
    const library = [lib('a', 'Straight Leg Raise', { hidePicturesInLists: true } as Partial<SummaryLibraryExercise>)];
    const rows = buildPatientSummary(base(), {}, library).blocks.find((b) => b.key === 'exercises')?.exercises;
    expect(rows?.[0].pictureKey).toBe('k2');
  });

  it('an exercise with no pictures is matched but prints as text', () => {
    const library = [lib('a', 'Straight Leg Raise', { mediaType: 'none', mediaKeys: [], mediaCaptions: [], thumbKey: null })];
    const rows = buildPatientSummary(base(), {}, library).blocks.find((b) => b.key === 'exercises')?.exercises;
    expect(rows?.[0].libraryId).toBe('a');
    expect(rows?.[0].pictureKey).toBeUndefined();
  });
});

describe('buildPatientSummary: home program printed with the summary', () => {
  const payload = () => {
    const p = emptyPayloadV14('enr-1');
    p.treatment.interventionDosage = [
      {
        category: 'Therapeutic exercise',
        type: 'Strengthening (general)',
        exercises: [{ name: 'Clamshell', sets: 2, reps: 15, home: {} }],
      },
    ];
    return p;
  };

  it('replaces the exercise list with one pointer line', () => {
    const s = buildPatientSummary(payload(), {}, [], null, { exercisesInProgram: true });
    const block = s.blocks.find((b) => b.key === 'exercises');
    expect(block?.lines).toEqual([EXERCISES_IN_PROGRAM_TEXT]);
    expect(block?.exercises).toBeUndefined();
  });

  it('has no exercises block at all when the note has no home exercises, and lists them as before otherwise', () => {
    const none = buildPatientSummary(emptyPayloadV14('enr-1'), {}, [], null, { exercisesInProgram: true });
    expect(none.blocks.find((b) => b.key === 'exercises')).toBeUndefined();
    const listed = buildPatientSummary(payload(), {}, [], null);
    expect(listed.blocks.find((b) => b.key === 'exercises')?.exercises?.map((e) => e.name)).toEqual(['Clamshell']);
  });

  it('reads Restrictions & precautions from treatment.loadManagement.restrictions into donts', () => {
    const p = emptyPayloadV14('enr-1');
    p.treatment.loadManagement = { restrictions: 'No deep squats\nNo running for 4 weeks' };
    const s = buildPatientSummary(p, {}, []);
    expect(s.blocks.find((b) => b.key === 'donts')?.lines).toEqual([
      'No deep squats',
      'No running for 4 weeks',
    ]);
  });

  it('a therapist-typed exercises text still wins', () => {
    const s = buildPatientSummary(payload(), {}, [], { blocks: { exercises: { text: 'Do the sheet daily' } } }, { exercisesInProgram: true });
    expect(s.blocks.find((b) => b.key === 'exercises')?.lines).toEqual(['Do the sheet daily']);
  });
});
