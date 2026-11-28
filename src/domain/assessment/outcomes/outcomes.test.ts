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

const all = (ids: string[], v: number) => Object.fromEntries(ids.map((i) => [i, v]));
const lefsIds = lefs.items!.map((i) => i.id);
const spadiIds = spadi.items!.map((i) => i.id);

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

  it('SPADI: pain 5 + disability 8, each as % of max, total = mean of the two', () => {
    expect(spadi.items).toHaveLength(13);
    const a: Record<string, number> = {};
    spadiIds.forEach((id) => (a[id] = id.startsWith('p') ? 5 : 10));
    const r = scoreQuestionnaire(spadi, a);
    expect(r.subscores).toEqual({ pain: 50, disability: 100 });
    expect(r.score).toBe(75);
  });

  it('SPADI: missing items allowed within each subscale, denominator adjusts', () => {
    const a: Record<string, number> = {};
    ['p1', 'p2', 'p3'].forEach((id) => (a[id] = 10)); // 3 of 5 pain answered
    ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].forEach((id) => (a[id] = 0)); // 6 of 8
    const r = scoreQuestionnaire(spadi, a);
    expect(r.subscores).toEqual({ pain: 100, disability: 0 });
    expect(r.score).toBe(50);
    delete a.p3; // only 2 pain answers → invalid
    expect(scoreQuestionnaire(spadi, a).score).toBeNull();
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
  it('unverified scales stay hidden by default; PSFS first, GROC on follow-up', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    expect(suggestedScales(p).map((s) => s.id)).toEqual(['psfs']);
    expect(suggestedScales(p, { followUp: true }).map((s) => s.id)).toEqual(['psfs', 'groc']);
    expect(suggestedScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual([
      'psfs',
      'lefs',
    ]);
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    expect(suggestedScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual([
      'psfs',
      'spadi',
    ]);
    expect(otherScales(p, { includeUnverified: true }).map((s) => s.id)).toEqual(['lefs']);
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
