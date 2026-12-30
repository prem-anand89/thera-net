import { describe, expect, it } from 'vitest';
import { emptyPayloadV14, computeDerivedFieldsV14 } from '../catalogs';
import { assessmentPrintModel } from '../printModel';
import { chiefComplaintSentence } from '../sentences/chiefComplaint';
import {
  carryOutcomes,
  getOutcomeScale,
  measureChange,
  otherScales,
  outcomeLine,
  outcomesFoldText,
  scoreQuestionnaire,
  suggestedScales,
  entryScore,
  psfsMean,
} from './index';
import type { OutcomeEntryV14 } from './types';

const lefs = getOutcomeScale('lefs')!;
const spadi = getOutcomeScale('spadi')!;
const groc = getOutcomeScale('groc')!;
const koosJr = getOutcomeScale('koos-jr')!;
const hoosJr = getOutcomeScale('hoos-jr')!;
const odi = getOutcomeScale('odi')!;
const ndi = getOutcomeScale('ndi')!;
const rmdq = getOutcomeScale('rmdq')!;
const quickdash = getOutcomeScale('quickdash')!;
const prtee = getOutcomeScale('prtee')!;
const oks = getOutcomeScale('oks')!;

const all = (ids: string[], v: number) => Object.fromEntries(ids.map((i) => [i, v]));
const allBool = (ids: string[], v: boolean) => Object.fromEntries(ids.map((i) => [i, v]));
const itemIds = (s: { items?: readonly { id: string }[] }) => (s.items ?? []).map((i) => i.id);
const lefsIds = itemIds(lefs);
const spadiIds = itemIds(spadi);

const EXPECTED_KOOS_JR_TABLE = [
  100.0, 91.975, 84.6, 79.914, 76.332, 73.342, 70.704, 68.284, 65.994, 63.776, 61.583, 59.381,
  57.14, 54.84, 52.465, 50.012, 47.487, 44.905, 42.281, 39.625, 36.931, 34.174, 31.307, 28.251,
  24.875, 20.941, 15.939, 8.291, 0.0,
];

const EXPECTED_HOOS_JR_TABLE = [
  100.0, 92.34, 85.257, 80.55, 76.776, 73.472, 70.426, 67.516, 64.664, 61.815, 58.93, 55.985,
  52.965, 49.858, 46.652, 43.335, 39.902, 36.363, 32.735, 29.009, 25.103, 20.805, 15.633, 8.104,
  0.0,
];

describe('scoring', () => {
  it('LEFS: 20 items, sum 0–80; valid with 16+, prorated; invalid below', () => {
    expect(lefs.items).toHaveLength(20);
    expect(scoreQuestionnaire(lefs, all(lefsIds, 4)).score).toBe(80);
    expect(scoreQuestionnaire(lefs, all(lefsIds, 0)).score).toBe(0);
    const sixteen = all(lefsIds.slice(0, 16), 2);
    expect(scoreQuestionnaire(lefs, sixteen)).toMatchObject({ score: 40, complete: true });
    expect(scoreQuestionnaire(lefs, all(lefsIds.slice(0, 15), 2))).toMatchObject({
      score: null,
      complete: false,
    });
    expect(scoreQuestionnaire(lefs, undefined).score).toBeNull();
  });

  it('SPADI: pain 5 + disability 8, each as % of max, total pooled over all answered items', () => {
    expect(spadi.items).toHaveLength(13);
    const a: Record<string, number> = {};
    spadiIds.forEach((id) => (a[id] = id.startsWith('p') ? 5 : 10));
    const r = scoreQuestionnaire(spadi, a);
    expect(r.subscores).toEqual({ pain: 50, disability: 100 });
    expect(r.score).toBe(80.8);
  });

  it('SPADI: missing items allowed within each subscale, denominator adjusts', () => {
    const a: Record<string, number> = {};
    ['p1', 'p2', 'p3'].forEach((id) => (a[id] = 10)); // 3 of 5 pain answered
    ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].forEach((id) => (a[id] = 0)); // 6 of 8
    const r = scoreQuestionnaire(spadi, a);
    expect(r.subscores).toEqual({ pain: 100, disability: 0 });
    expect(r.score).toBe(33.3);
    delete a.p3; // only 2 pain answers → invalid
    expect(scoreQuestionnaire(spadi, a).score).toBeNull();
  });

  it('KOOS-JR: 7 items, all required, HSS lookup table matches value for value', () => {
    const ids = itemIds(koosJr);
    expect(ids).toHaveLength(7);
    expect(koosJr.scoring).toEqual({ method: 'lookup', table: EXPECTED_KOOS_JR_TABLE });
    expect(scoreQuestionnaire(koosJr, all(ids, 0))).toMatchObject({ score: 100, complete: true });
    expect(scoreQuestionnaire(koosJr, all(ids, 4))).toMatchObject({ score: 0, complete: true });
    // Raw 14 (e.g. all 2s) -> 52.465 -> rounded 52.5
    expect(scoreQuestionnaire(koosJr, all(ids, 2))).toMatchObject({ score: 52.5, complete: true });
    // Missing one item -> incomplete
    expect(scoreQuestionnaire(koosJr, all(ids.slice(0, 6), 1))).toMatchObject({
      score: null,
      complete: false,
    });
  });

  it('HOOS-JR: 6 items, all required, HSS lookup table matches value for value', () => {
    const ids = itemIds(hoosJr);
    expect(ids).toHaveLength(6);
    expect(hoosJr.scoring).toEqual({ method: 'lookup', table: EXPECTED_HOOS_JR_TABLE });
    expect(scoreQuestionnaire(hoosJr, all(ids, 0))).toMatchObject({ score: 100, complete: true });
    expect(scoreQuestionnaire(hoosJr, all(ids, 4))).toMatchObject({ score: 0, complete: true });
    // Raw 12 (all 2s) -> 52.965 -> rounded 53
    expect(scoreQuestionnaire(hoosJr, all(ids, 2))).toMatchObject({ score: 53, complete: true });
    // Missing one item -> incomplete
    expect(scoreQuestionnaire(hoosJr, all(ids.slice(0, 5), 1))).toMatchObject({
      score: null,
      complete: false,
    });
  });

  it('ODI: 10 sections (0–5), 0–100%, allows skipping sex life (9 of 10)', () => {
    const ids = itemIds(odi);
    expect(ids).toHaveLength(10);
    for (const item of odi.items!) expect(item.options).toHaveLength(6);
    expect(scoreQuestionnaire(odi, all(ids, 0))).toMatchObject({ score: 0, complete: true });
    expect(scoreQuestionnaire(odi, all(ids, 5))).toMatchObject({ score: 100, complete: true });
    // Skip s8 (Sex Life): 9 items × 2 = 18 / 45 = 40%
    const withoutSex = all(
      ids.filter((id) => id !== 's8'),
      2
    );
    expect(scoreQuestionnaire(odi, withoutSex)).toMatchObject({
      score: 40,
      answered: 9,
      complete: true,
    });
    // 8 items -> invalid
    expect(scoreQuestionnaire(odi, all(ids.slice(0, 8), 2)).complete).toBe(false);
  });

  it('NDI: 10 sections (0–5), 0–100%, allows 9 of 10', () => {
    const ids = itemIds(ndi);
    expect(ids).toHaveLength(10);
    for (const item of ndi.items!) expect(item.options).toHaveLength(6);
    expect(scoreQuestionnaire(ndi, all(ids, 0))).toMatchObject({ score: 0, complete: true });
    expect(scoreQuestionnaire(ndi, all(ids, 5))).toMatchObject({ score: 100, complete: true });
    // 9 sections with total 16 -> 16/45 * 100 = 35.6% (matches source example)
    const nine = { s1: 2, s2: 2, s3: 2, s4: 2, s5: 2, s6: 2, s7: 2, s8: 1, s9: 1 };
    expect(scoreQuestionnaire(ndi, nine)).toMatchObject({ score: 35.6, complete: true });
    expect(scoreQuestionnaire(ndi, all(ids.slice(0, 8), 1)).complete).toBe(false);
  });

  it('RMDQ: 24 yes/no statements, countYes 0–24', () => {
    const ids = itemIds(rmdq);
    expect(ids).toHaveLength(24);
    // Untouched, or only some answered No: not a perfect result.
    expect(scoreQuestionnaire(rmdq, {})).toMatchObject({ score: null, complete: false });
    expect(scoreQuestionnaire(rmdq, { q1: false })).toMatchObject({ score: null, complete: false });
    // Saved as 0 by the old form without a single answer.
    expect(entryScore(rmdq, { id: 'rmdq', score: 0 })).toBeNull();
    expect(entryScore(rmdq, { id: 'rmdq', score: 0, entered: 'total' })).toBe(0);
    expect(scoreQuestionnaire(rmdq, allBool(ids, false))).toMatchObject({
      score: 0,
      complete: true,
    });
    expect(scoreQuestionnaire(rmdq, allBool(ids, true))).toMatchObject({
      score: 24,
      complete: true,
    });
    expect(scoreQuestionnaire(rmdq, { q1: true, q9: true, q24: true })).toMatchObject({
      score: 3,
      complete: true,
    });
  });

  it('QuickDASH: 11 items (1–5), ((mean - 1) × 25), allows 1 missing (10 of 11)', () => {
    const ids = itemIds(quickdash);
    expect(ids).toHaveLength(11);
    for (const item of quickdash.items!) expect(item.options).toHaveLength(5);
    expect(scoreQuestionnaire(quickdash, all(ids, 1))).toMatchObject({ score: 0, complete: true });
    expect(scoreQuestionnaire(quickdash, all(ids, 5))).toMatchObject({
      score: 100,
      complete: true,
    });
    // 10 items all rated 3 -> (3 - 1) * 25 = 50
    expect(scoreQuestionnaire(quickdash, all(ids.slice(0, 10), 3))).toMatchObject({
      score: 50,
      answered: 10,
      complete: true,
    });
    // 9 items -> invalid
    expect(scoreQuestionnaire(quickdash, all(ids.slice(0, 9), 3)).complete).toBe(false);
  });

  it('PRTEE: 15 items (5 pain + 10 function), weighted sections 0–100', () => {
    const ids = itemIds(prtee);
    expect(ids).toHaveLength(15);
    expect(scoreQuestionnaire(prtee, all(ids, 0))).toMatchObject({
      score: 0,
      subscores: { pain: 0, function: 0 },
      complete: true,
    });
    expect(scoreQuestionnaire(prtee, all(ids, 10))).toMatchObject({
      score: 100,
      subscores: { pain: 50, function: 50 },
      complete: true,
    });
    // Missing 1 pain item (4 of 5 at 4 -> filled 20) + missing 2 function items (8 of 10 at 6 -> filled 60 * 0.5 = 30) -> total 50
    const partial = {
      ...all(['p1', 'p2', 'p3', 'p4'], 4),
      ...all(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'], 6),
    };
    expect(scoreQuestionnaire(prtee, partial)).toMatchObject({
      score: 50,
      subscores: { pain: 20, function: 30 },
      complete: true,
    });
    // Below pain minAnswered (3 of 5) -> invalid
    expect(
      scoreQuestionnaire(prtee, {
        ...all(['p1', 'p2', 'p3'], 4),
        ...all(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'], 6),
      }).complete
    ).toBe(false);
  });

  it('OKS: 12 items (4 best to 0 worst), sum 0–48, missing filled with mean (min 10)', () => {
    const ids = itemIds(oks);
    expect(ids).toHaveLength(12);
    for (const item of oks.items!) {
      expect(item.options).toHaveLength(5);
      expect(item.options!.map((o) => o.value)).toEqual([4, 3, 2, 1, 0]);
    }
    expect(scoreQuestionnaire(oks, all(ids, 4))).toMatchObject({ score: 48, complete: true });
    expect(scoreQuestionnaire(oks, all(ids, 0))).toMatchObject({ score: 0, complete: true });
    // 11 answered at 3 -> sum 33, mean 3 -> 36
    expect(scoreQuestionnaire(oks, all(ids.slice(0, 11), 3))).toMatchObject({
      score: 36,
      answered: 11,
      complete: true,
    });
    // 9 answered -> invalid
    expect(scoreQuestionnaire(oks, all(ids.slice(0, 9), 3)).complete).toBe(false);
  });

  it('PSFS mean of rated activities only, one decimal', () => {
    const e: OutcomeEntryV14 = {
      id: 'psfs',
      psfs: [
        { activity: 'Stairs', score: 6 },
        { activity: 'Squat', score: 5 },
        { activity: 'Walk', score: 8 },
        { activity: 'Run' },
      ],
    };
    expect(psfsMean(e)).toBe(6.3);
    expect(psfsMean({ id: 'psfs', psfs: [{ activity: 'x' }] })).toBeNull();
  });

  it('entryScore recomputes from answers when present, else uses the typed total', () => {
    expect(entryScore(lefs, { id: 'lefs', answers: all(lefsIds, 4), score: 10 })).toBe(80);
    expect(entryScore(lefs, { id: 'lefs', score: 52, entered: 'total' })).toBe(52);
    expect(entryScore(groc, { id: 'groc', groc: -3 })).toBe(-3);
  });
});

describe('measureChange', () => {
  it('higher-is-better: +14 on LEFS is a meaningful improvement', () => {
    expect(measureChange(lefs, 52, 38)).toMatchObject({
      delta: 14,
      improved: true,
      meaningful: true,
      tone: 'clear',
    });
    expect(measureChange(lefs, 40, 38)).toMatchObject({
      delta: 2,
      meaningful: false,
      tone: 'neutral',
    });
  });
  it('lower-is-better: SPADI falling is improvement; rising past MCID is a decline', () => {
    expect(measureChange(spadi, 30, 50)).toMatchObject({
      delta: -20,
      improved: true,
      tone: 'clear',
    });
    expect(measureChange(spadi, 70, 50)).toMatchObject({
      worsened: true,
      meaningful: true,
      tone: 'concern',
    });
  });
  it('no last value or no score → null', () => {
    expect(measureChange(lefs, null, 38)).toBeNull();
    expect(measureChange(lefs, 52, undefined)).toBeNull();
  });
});

describe('suggestions and carry-forward', () => {
  it("all scales are on; PSFS first, then the region's scales, GROC on follow-up", () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    expect(suggestedScales(p).map((s) => s.id)).toEqual(['psfs', 'lefs', 'koos-jr', 'oks']);
    expect(suggestedScales(p, { followUp: true }).map((s) => s.id)).toEqual([
      'psfs',
      'groc',
      'lefs',
      'koos-jr',
      'oks',
    ]);
    expect(suggestedScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual([
      'psfs',
      'lefs',
      'koos-jr',
      'oks',
    ]);
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    expect(suggestedScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual([
      'psfs',
      'spadi',
      'quickdash',
    ]);
    expect(otherScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual([
      'lefs',
      'koos-jr',
      'hoos-jr',
      'odi',
      'ndi',
      'rmdq',
      'prtee',
      'oks',
      'aclrsi',
      'tsk11',
      'koos',
      'ikdc',
    ]);
  });
  it('recorded scales are not suggested again', () => {
    const p = emptyPayloadV14();
    p.outcomes = [{ id: 'psfs', psfs: [{ activity: 'x', score: 3 }] }];
    expect(suggestedScales(p).map((s) => s.id)).not.toContain('psfs');
  });
  it('carry: score scales come back empty with last; PSFS keeps activities with last ratings; GROC not carried', () => {
    const carried = carryOutcomes([
      { id: 'lefs', score: 38, entered: 'total' },
      {
        id: 'psfs',
        psfs: [
          { activity: 'Stairs', score: 6 },
          { activity: 'Squat', score: 4 },
        ],
      },
      { id: 'groc', groc: 3 },
      { id: 'spadi' },
    ]);
    expect(carried).toEqual([
      { id: 'lefs', last: { score: 38 } },
      {
        id: 'psfs',
        psfs: [
          { activity: 'Stairs', last: 6 },
          { activity: 'Squat', last: 4 },
        ],
        last: { score: 5 },
      },
    ]);
  });
});

describe('wording', () => {
  it('outcomeLine, fold text and print row share one wording', () => {
    const entries: OutcomeEntryV14[] = [
      { id: 'lefs', score: 52, entered: 'total', last: { score: 38 } },
      {
        id: 'psfs',
        psfs: [
          { activity: 'Stairs', score: 6 },
          { activity: 'Squat', score: 5 },
        ],
      },
      { id: 'groc', groc: 4 },
    ];
    expect(outcomeLine(entries[0])).toMatchObject({
      head: 'LEFS 52/80',
      tail: 'last 38, +14 · meaningful improvement',
      tone: 'clear',
    });
    expect(outcomeLine(entries[1])?.detail).toBe('stairs 6, squat 5');
    expect(outcomesFoldText(entries)).toBe('LEFS 52/80 · PSFS 5.5/10 · GROC +4');

    const p = emptyPayloadV14();
    p.chiefComplaint.presentingProblem = 'Knee pain';
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.outcomes = entries;
    expect(chiefComplaintSentence(p, 'fold')).toContain('LEFS 52/80 · PSFS 5.5/10 · GROC +4');
    expect(chiefComplaintSentence(p, 'print')).not.toContain('LEFS');

    const cc = assessmentPrintModel(p, { noteId: 'n1' }).sections.find(
      (s) => s.id === 'chief-complaint'
    );
    const row = cc?.rows.find((r) => r.label === 'Outcome measures');
    expect(row?.lines.map((l) => l.map((s) => s.text).join(''))).toEqual([
      'LEFS 52/80 (last 38, +14 · meaningful improvement)',
      'PSFS 5.5/10 — stairs 6, squat 5',
      'GROC +4/0'.replace('/0', ''),
    ]);
    expect(row?.lines[0].find((s) => s.text.startsWith('last'))?.flag).toBe('clear');
  });
  it('psfsMean is mirrored into the derived fields', () => {
    const p = emptyPayloadV14();
    p.outcomes = [
      {
        id: 'psfs',
        psfs: [
          { activity: 'a', score: 4 },
          { activity: 'b', score: 7 },
        ],
      },
    ];
    expect(computeDerivedFieldsV14(p).psfsMean).toBe(5.5);
    expect(computeDerivedFieldsV14(emptyPayloadV14()).psfsMean).toBeNull();
  });
});

describe('sports scales (total entry)', () => {
  const pathwayPayload = () => {
    const p = emptyPayloadV14();
    p.pathway = { kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', attachedAt: '2026-12-01', milestones: [], events: [] } as never;
    return p;
  };
  it('are suggested on an ACL pathway, and not otherwise', () => {
    expect(suggestedScales(pathwayPayload()).map((s) => s.id)).toEqual(expect.arrayContaining(['aclrsi', 'tsk11', 'koos', 'ikdc']));
    expect(suggestedScales(emptyPayloadV14()).some((s) => s.lens === 'sports')).toBe(false);
  });
  it('read the athlete form total against the cut-offs, with no question wording stored', () => {
    for (const id of ['aclrsi', 'tsk11', 'koos', 'ikdc']) expect(getOutcomeScale(id)!.items).toBeUndefined();
    expect(outcomeLine({ id: 'aclrsi', score: 50, entered: 'total' })!.tail).toBe('low confidence');
    expect(outcomeLine({ id: 'aclrsi', score: 68, entered: 'total' })!.tail).toBe('moderate confidence');
    expect(outcomeLine({ id: 'aclrsi', score: 80, entered: 'total' })!.tail).toBe('good confidence');
    expect(outcomeLine({ id: 'tsk11', score: 19, entered: 'total' })!.tail).toBe('high fear of movement');
    expect(outcomeLine({ id: 'tsk11', score: 18, entered: 'total' })!.tail).toBe('low fear of movement');
  });
  it('count ACL-RSI as a real change at 12 points, with the band beside it', () => {
    const l = outcomeLine({ id: 'aclrsi', score: 68, entered: 'total', last: { score: 54 } })!;
    expect(l.tail).toBe('moderate confidence · last 54, +14 · meaningful improvement');
    expect(outcomeLine({ id: 'aclrsi', score: 60, entered: 'total', last: { score: 54 } })!.tail).not.toContain('meaningful');
  });
});
