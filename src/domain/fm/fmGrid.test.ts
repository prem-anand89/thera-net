import { describe, expect, it } from 'vitest';
import {
  clearCell,
  gradeTone,
  hiddenCfCount,
  layoutPlanes,
  orderEarlierVisits,
  setGrade,
  setPost,
  sideCounts,
  todayGridSegments,
  toggleTreated,
} from './fmGrid';
import type { FmCell } from './fmPayload';

const P = { segment: 'GE' as const, side: 'Right' as const, plane: 'La' as const };

describe('layouts (the prototype order, unchanged)', () => {
  it('CF · CC, Ante · Retro, CCs only', () => {
    expect(layoutPlanes('cf-cc')).toEqual(['AL', 'AM', 'RL', 'RM', 'An', 'Re', 'Me', 'La', 'Ir', 'Er']);
    expect(layoutPlanes('ante-retro')).toEqual(['AL', 'AM', 'An', 'Ir', 'Me', 'RL', 'RM', 'Re', 'Er', 'La']);
    expect(layoutPlanes('cc-only')).toEqual(['An', 'Re', 'Me', 'La', 'Ir', 'Er']);
  });
});

describe('rows', () => {
  it("today's rows: Card 1 + graded + added, head to foot, once each", () => {
    expect(todayGridSegments(['TA', 'GE'], [{ ...P, segment: 'LU', grade: '2' }], ['TA', 'CP2'])).toEqual(['CP2', 'LU', 'GE', 'TA']);
  });
  it('earlier visits: oldest first; assessment before session note on one date; empty visits dropped', () => {
    const fm = (g?: '2') => ({ version: '1.0' as const, cells: g ? [{ ...P, grade: g }] : [] });
    const order = orderEarlierVisits([
      { date: '2026-11-20', kind: 'session', fm: fm('2') },
      { date: '2026-11-12', kind: 'assessment', fm: fm('2') },
      { date: '2026-11-20', kind: 'assessment', fm: fm('2') },
      { date: '2026-11-25', kind: 'session', fm: fm() },
    ]);
    expect(order.map((v) => `${v.date}:${v.kind}`)).toEqual(['2026-11-12:assessment', '2026-11-20:assessment', '2026-11-20:session']);
  });
  it('side counts and hidden CF warning', () => {
    const cells: FmCell[] = [{ ...P, grade: '2' }, { ...P, side: 'Left', plane: 'AL', grade: '1' }, { ...P, plane: 'Re' }];
    expect(sideCounts(cells)).toEqual({ Right: 1, Left: 1 });
    expect(hiddenCfCount(cells, 'cc-only')).toBe(1);
    expect(hiddenCfCount(cells, 'cf-cc')).toBe(0);
  });
});

describe('cell edits', () => {
  it('grade, ✓, after-grade, un-tick removes the after-grade, ⌫ clears', () => {
    let fm = setGrade(undefined, P, '3');
    expect(fm.cells).toEqual([{ ...P, grade: '3' }]);
    expect(setPost(fm, P, '1').cells).toEqual([{ ...P, grade: '3' }]); // not treated yet: no after-grade
    fm = toggleTreated(fm, P);
    fm = setPost(fm, P, '1');
    expect(fm.cells).toEqual([{ ...P, grade: '3', treated: true, post: '1' }]);
    fm = setGrade(fm, P, '2+');
    expect(fm.cells).toEqual([{ ...P, grade: '2+', treated: true, post: '1' }]);
    expect(toggleTreated(fm, P).cells).toEqual([{ ...P, grade: '2+' }]);
    expect(setPost(fm, P, undefined).cells).toEqual([{ ...P, grade: '2+', treated: true }]);
    expect('cells' in clearCell(fm, P)).toBe(false);
  });
  it('✓ on an ungraded point does nothing', () => {
    expect(toggleTreated(undefined, P)).toEqual({ version: '1.0' });
  });
  it('tones', () => {
    expect(gradeTone('3+')).toBe('g5');
    expect(gradeTone('0')).toBe('g0');
    expect(gradeTone(undefined)).toBe('');
  });
});

describe('gridSuggestions — what to palpate next', () => {
  it('History first (surgery, injury, ongoing pain) with the reason; then neighbours of the rows; nothing twice', async () => {
    const { gridSuggestions } = await import('./fmGrid');
    const s = gridSuggestions(
      {
        traumas: [{ date: '2022-04', region: 'Elbow', side: 'Right', recovery: 'Partial', residual: ['Weakness'] }],
        surgeries: [{ date: '2019-03', region: 'Knee', recovery: 'Full', adherentScar: true }],
        previousPainHistory: [{ region: 'Lumbar Spine', status: 'Resolved' }],
      },
      ['CL', 'SC', 'HU'],
    );
    expect(s.fromHistory).toEqual([
      { segment: 'CU', why: 'old injury 2022 · residual issues' },
      { segment: 'GE', why: 'surgery 2019 · adherent scar' },
    ]);
    // TH touches CL, SC and HU; CP touches CL; CU is already offered from History.
    expect(s.neighbours).toEqual([
      { segment: 'TH', why: 'next to CL, SC, HU' },
      { segment: 'CP', why: 'next to CL' },
    ]);
  });
  it('segments already in the grid are never offered; CP1 counts as the head', async () => {
    const { gridSuggestions } = await import('./fmGrid');
    const s = gridSuggestions({ traumas: [{ region: 'Head / Face' }] }, ['CP2', 'CL']);
    expect(s.fromHistory).toEqual([]);
    expect(s.neighbours.map((n) => n.segment)).toEqual(['TH', 'SC', 'HU']);
  });
});
