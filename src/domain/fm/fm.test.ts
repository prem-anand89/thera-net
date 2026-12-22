import { describe, expect, it } from 'vitest';
import { AGGRAVATING_BY_REGION, emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import {
  addConcurrentArea,
  addPrimaryArea,
  fmComplaintGroups,
  fmSegmentRows,
  painfulSuggestionGroups,
  segmentAreaOptions,
  setGroupPain,
  setGroupPainMax,
  setGroupPainful,
  setGroupRecCon,
  setGroupSeverity,
  setRowDuration,
  setRowFirstEpisode,
  setRowOnset,
  setRowSide,
  unconfirmCarried,
} from './fmBridge';
import { fmHistoryRows } from './fmHistory';
import { detectPairs, detectPatterns, hypothesisLabel, sequenceOnOneSegment, strongestCandidate, topFindings } from './fmPatterns';
import { cleanFm, fmShowsAutomatically, hasFmData, readFm, restoreFmKeys, withFm, type FmCell, type FmModuleV1 } from './fmPayload';
import { cellText, fmPrintBlock, fmSummaryLine } from './fmPrint';
import { fmCounts, isCleared, remainingPoints } from './fmRemaining';

const cell = (segment: FmCell['segment'], plane: FmCell['plane'], grade: FmCell['grade'], extra: Partial<FmCell> = {}): FmCell => ({
  segment, side: 'Right', plane, grade, ...extra,
});
const ankle: FmCell[] = [
  cell('TA', 'La', '3+', { post: '0', treated: true }),
  cell('GE', 'La', '2+', { post: '1', treated: true }),
  cell('CX', 'La', '2', { treated: true }),
  cell('LU', 'La', '2'),
  cell('PE', 'An', '2'),
  cell('TA', 'AL', '2'),
  cell('PE', 'AL', '2'),
  cell('LU', 'Re', '1'),
];

describe('payload', () => {
  it('cleanFm keeps valid data, drops junk, and returns undefined for non-objects', () => {
    expect(cleanFm(undefined)).toBeUndefined();
    const fm = cleanFm({
      version: '9',
      cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', post: '0', treated: true }, { segment: 'ZZ', side: 'Right', plane: 'La' }, { segment: 'GE', side: 'Bilateral', plane: 'La' }],
      sequence: [{ segment: 'GE', side: 'Left', plane: 'Er' }, { segment: 'GE', side: 'Left', plane: 'XX' }],
      moVe: [{ segment: 'LU', movement: 'Flexion', pre: 3 }, { segment: 'LU', movement: ' ' }],
    });
    expect(fm).toEqual({
      version: '1.0',
      cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', post: '0', treated: true }],
      sequence: [{ segment: 'GE', side: 'Left', plane: 'Er' }],
      moVe: [{ segment: 'LU', movement: 'Flexion', pre: 3 }],
    });
  });
  it('withFm stores and removes modules.fm without touching other modules', () => {
    const p = emptyPayloadV14();
    const fm: FmModuleV1 = { version: '1.0', cells: [cell('GE', 'La', '2')] };
    const a = withFm(p, fm);
    expect(readFm(a)).toEqual(fm);
    expect(hasFmData(a)).toBe(true);
    const b = withFm({ ...a, modules: { ...a.modules, vm: { version: '1' } } }, undefined);
    expect(b.modules).toEqual({ vm: { version: '1' } });
    expect('modules' in withFm(a, undefined)).toBe(false);
    expect(hasFmData(emptyPayloadV14())).toBe(false);
  });
});

describe('patterns read the grade BEFORE treatment', () => {
  it('La sequence (R) and AL diagonal (R) are found; grade 1 does not count; order is plane order', () => {
    const pats = detectPatterns(ankle);
    expect(pats.map((p) => p.text)).toEqual(['AL diagonal (R)', 'La sequence (R)']);
    expect(pats[1].segments).toEqual(['TA', 'GE', 'CX', 'LU']);
    expect(pats[0].kind).toBe('diagonal');
  });
  it('treating a point down to 0 does not remove the pattern', () => {
    const treatedAll = ankle.map((c) => ({ ...c, post: '0' as const, treated: true }));
    expect(detectPatterns(treatedAll).map((p) => p.text)).toEqual(['AL diagonal (R)', 'La sequence (R)']);
  });
  it('the two sides are separate lines', () => {
    const cells = [cell('TA', 'La', '2'), { ...cell('GE', 'La', '2'), side: 'Left' as const }];
    expect(detectPatterns(cells)).toEqual([]);
  });
  it('topFindings: the highest grade only, and only 2 or higher', () => {
    expect(topFindings(ankle).map((c) => `${c.segment}${c.plane}`)).toEqual(['TALa']);
    expect(topFindings([cell('GE', 'La', '1')])).toEqual([]);
  });
  it('hypothesisLabel derives from the sequence; mixed planes read "Mixed"; none → null', () => {
    const seq = (p: string, s: 'Left' | 'Right' = 'Right') => ({ segment: 'GE' as const, side: s, plane: p as FmCell['plane'] });
    expect(hypothesisLabel([seq('La'), seq('La')])).toBe('La sequence · R');
    expect(hypothesisLabel([seq('AL')])).toBe('AL diagonal · R');
    expect(hypothesisLabel([seq('La'), seq('La', 'Left')])).toBe('La sequence · R + L');
    expect(hypothesisLabel([seq('La'), seq('An')])).toBe('Mixed');
    expect(hypothesisLabel(undefined)).toBeNull();
    expect(sequenceOnOneSegment([seq('La'), seq('An')])).toBe('GE');
  });
});

describe('remaining and cleared read the grade AFTER treatment', () => {
  it('cleared = post ?? grade ≤ 1', () => {
    expect(isCleared({ grade: '3', post: '0' })).toBe(true);
    expect(isCleared({ grade: '3', post: '1' })).toBe(true);
    expect(isCleared({ grade: '3', post: '2' })).toBe(false);
    expect(isCleared({ grade: '1' })).toBe(true);
    expect(isCleared({})).toBe(false);
  });
  it('remaining = untreated sequence points; a point brought to 1 drops off', () => {
    const seq = ['TA', 'GE', 'CX', 'LU'].map((segment) => ({ segment: segment as FmCell['segment'], side: 'Right' as const, plane: 'La' as const }));
    expect(remainingPoints({ cells: ankle, sequence: seq })).toEqual([seq[3]]);
    const next = ankle.map((c) => (c.segment === 'LU' && c.plane === 'La' ? { ...c, post: '1' as const } : c));
    expect(remainingPoints({ cells: next, sequence: seq })).toEqual([]);
  });
  it('with no sequence: graded 2+ cells not treated and not cleared', () => {
    expect(remainingPoints({ cells: ankle }).map((p) => `${p.segment}${p.plane}`)).toEqual(['LULa', 'PEAn', 'TAAL', 'PEAL']);
    expect(remainingPoints(undefined)).toEqual([]);
  });
  it('fmCounts', () => {
    expect(fmCounts({ cells: ankle })).toEqual({ graded: 8, treated: 3, untreatedHigh: 4 });
  });
});

function withComplaint(patch: Partial<AssessmentPayloadV14['chiefComplaint']>): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, ...patch };
  return p;
}

describe('Card 1 rows are read from the Chief complaint', () => {
  it('Primary rows first (main first), Concurrent after; duration and trauma from the complaint', () => {
    const p = withComplaint({
      complaintAreas: ['ankle', 'knee'],
      anatomicalRegion: 'Ankle / Foot',
      side: 'Right',
      since: '6+ months',
      onset: 'Sudden',
      painProfile: { nrs: { current: 6 }, aggravating: ['Single-leg hop'], easing: [] },
      secondaryComplaints: [{ id: 's1', complaintAreas: ['lowBack'], side: 'Central', since: '1-3 months', onset: 'Insidious', aggravating: ['Flexion'], severity: 'Mild' }],
    });
    const rows = fmSegmentRows(p);
    expect(rows.map((r) => `${r.role}:${r.segment}:${r.side ?? ''}`)).toEqual(['SiPa:TA:Right', 'SiPa:GE:Right', 'PaConc:LU:']);
    expect(rows[0]).toMatchObject({ main: true, duration: 'over 6 months', trauma: 'Yes', fromCore: true });
    expect(rows[2]).toMatchObject({ duration: '1–3 months', trauma: 'No', complaintId: 's1' });
  });
  it('one group per complaint: the segments share the complaint\'s pain and movements (owner, 2026-12-03)', () => {
    const p = withComplaint({
      complaintAreas: ['ankle', 'knee'],
      anatomicalRegion: 'Ankle / Foot',
      side: 'Right',
      painProfile: { nrs: { current: 6 }, aggravating: ['Single-leg hop'], easing: [] },
      secondaryComplaints: [{ id: 's1', complaintAreas: ['lowBack'], side: 'Central', aggravating: ['Flexion'], severity: 'Mild' }],
    });
    const groups = fmComplaintGroups(withFm(p, { version: '1.0', segments: [{ segment: 'TH', role: 'Int', vrs: 2 }] }));
    expect(groups.map((g) => `${g.role}:${g.rows.map((r) => r.segment).join('+')}`)).toEqual(['SiPa:TA+GE', 'PaConc:LU', 'Int:TH']);
    expect(groups[0]).toMatchObject({ pain: 6, painful: ['Single-leg hop'] });
    expect(groups[0].main.segment).toBe('TA');
    expect(groups[0].sideRow?.side).toBe('Right');
    expect(groups[1]).toMatchObject({ complaintId: 's1', severity: 'Mild', painful: ['Flexion'] });
    expect(groups[1].sideRow).toBeUndefined(); // the low back is midline
    expect(groups[2]).toMatchObject({ pain: 2 });
  });
  it('pain, severity and movements written in FM are the complaint\'s own fields', () => {
    let p = withComplaint({ complaintAreas: ['knee'], side: 'Left', secondaryComplaints: [{ id: 's1', complaintAreas: ['lowBack'] }] });
    const [pri, con] = fmComplaintGroups(p);
    p = setGroupPain(p, pri, 7);
    expect(p.chiefComplaint.painProfile).toEqual({ nrs: { current: 7 }, aggravating: [], easing: [] });
    p = setGroupPainful(p, pri, ['Squat', 'Flexion']);
    expect(p.chiefComplaint.painProfile?.aggravating).toEqual(['Squat', 'Flexion']);
    p = setGroupPain(p, fmComplaintGroups(p)[0], null);
    expect(p.chiefComplaint.painProfile?.nrs).toEqual({});
    p = setGroupSeverity(p, con, 'Severe');
    p = setGroupPainful(p, con, ['Lifting']);
    expect(p.chiefComplaint.secondaryComplaints?.[0]).toMatchObject({ severity: 'Severe', aggravating: ['Lifting'] });
    p = setGroupPainful(setGroupSeverity(p, con, null), con, []);
    expect(p.chiefComplaint.secondaryComplaints?.[0]).toEqual({ id: 's1', complaintAreas: ['lowBack'] });
  });
  it('old per-segment extras on complaint rows are ignored; Int rows and the head refinement are kept', () => {
    let p = withComplaint({ complaintAreas: ['knee'], side: 'Left', painProfile: { nrs: { current: 5 }, aggravating: [], easing: [] } });
    p = withFm(p, { version: '1.0', segments: [{ segment: 'GE', side: 'Left', vrs: 3, painful: ['Squat'] }, { segment: 'TH', role: 'Int' }] });
    const groups = fmComplaintGroups(p);
    expect(groups[0]).toMatchObject({ pain: 5, painful: [] });
    expect(groups[1].main).toMatchObject({ segment: 'TH', role: 'Int', fromCore: false });
  });
  it('a head complaint seeds CP; one tap (CP2 stored) refines it', () => {
    let p = withComplaint({ complaintAreas: ['head'], side: 'Bilateral' });
    expect(fmSegmentRows(p)[0]).toMatchObject({ segment: 'CP' });
    expect(fmSegmentRows(p)[0].side).toBeUndefined(); // the head is midline
    p = withFm(p, { version: '1.0', segments: [{ segment: 'CP2' }] });
    expect(fmSegmentRows(p)[0].segment).toBe('CP2');
  });
  it('movement suggestions: the region\'s list (as Core offers it), then painful Objective rows in any of the complaint\'s segments', () => {
    const p = withComplaint({ complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' });
    p.objective.rom = [{ movement: 'Flexion', region: 'Knee', side: 'R', painful: true, unit: 'deg' }];
    p.objective.strength = [{ muscle: 'Quadriceps', region: 'Knee', painful: true }, { muscle: 'Biceps', region: 'Elbow', painful: true }];
    const groups = painfulSuggestionGroups(p, fmComplaintGroups(p)[0]);
    expect(groups.map((g) => g.label)).toEqual(['Common for knee', 'From the exam']);
    expect(groups[0].items).toEqual([...AGGRAVATING_BY_REGION.Knee]);
    expect(groups[1].items).toEqual(['Flexion', 'Quadriceps'].filter((m) => !AGGRAVATING_BY_REGION.Knee.includes(m))); // never listed twice
    p.chiefComplaint.painProfile = { nrs: {}, aggravating: [AGGRAVATING_BY_REGION.Knee[0]], easing: [] };
    expect(painfulSuggestionGroups(p, fmComplaintGroups(p)[0])[0].items).not.toContain(AGGRAVATING_BY_REGION.Knee[0]); // chosen ones are left out
  });
  it('onset and duration are written back to the complaint the row came from', () => {
    const p = withComplaint({ complaintAreas: ['knee'], side: 'Right', onset: 'Insidious', since: '1-3 months', sinceExact: { n: 2, unit: 'months' } });
    const row = fmSegmentRows(p)[0];
    expect(row.onset).toBe('Insidious');
    expect(row.trauma).toBe('No');
    const sudden = setRowOnset(p, row, 'Sudden');
    expect(sudden.chiefComplaint.onset).toBe('Sudden');
    expect(fmSegmentRows(sudden)[0].trauma).toBe('Yes');
    const six = setRowDuration(p, row, { n: 6, unit: 'weeks' });
    expect(six.chiefComplaint.sinceExact).toEqual({ n: 6, unit: 'weeks' });
    expect(six.chiefComplaint.since).toBe('1-3 months');
    expect(setRowDuration(six, fmSegmentRows(six)[0], null).chiefComplaint.sinceExact).toBeUndefined();
    // Clearing drops the band worked out from it too, so the cleared duration no longer prints.
    expect(setRowDuration(six, fmSegmentRows(six)[0], null).chiefComplaint.since).toBeUndefined();
    // A duration worked out from a date is not editable here, and a changed onset drops it as in the Chief complaint.
    const derived = withComplaint({ complaintAreas: ['knee'], side: 'Right', onset: 'Sudden', injuryDate: '2026-10-01', since: '1-3 months', sinceExact: { n: 9, unit: 'weeks' }, sinceDerivedFrom: 'injuryDate' });
    expect(setRowDuration(derived, fmSegmentRows(derived)[0], { n: 3, unit: 'days' })).toBe(derived);
    expect(setRowOnset(derived, fmSegmentRows(derived)[0], 'Insidious').chiefComplaint.sinceDerivedFrom).toBeUndefined();
  });
});

describe('write-backs go through the complaint rules', () => {
  it('segmentAreaOptions: one area is direct, several are a choice', () => {
    expect(segmentAreaOptions('GE')).toEqual(['knee']);
    expect(segmentAreaOptions('CL')).toEqual(['neck']);
    expect(segmentAreaOptions('CX')).toEqual(['hip', 'groin', 'buttock', 'thigh']);
    expect(segmentAreaOptions('CP2')).toEqual(['head', 'face']);
  });
  it('adding under Primary: neighbouring segments join; an off-chain or 4th segment is refused with the reason', () => {
    const cc = withComplaint({ complaintAreas: ['ankle'], anatomicalRegion: 'Ankle / Foot', side: 'Right' }).chiefComplaint;
    const ok = addPrimaryArea(cc, 'knee');
    expect(ok.ok && ok.chiefComplaint.complaintAreas).toEqual(['ankle', 'knee']);
    expect(addPrimaryArea(cc, 'shoulder')).toEqual({ ok: false, why: 'chain', area: 'shoulder' });
    const three = withComplaint({ complaintAreas: ['ankle', 'knee', 'hip'] }).chiefComplaint;
    expect(addPrimaryArea(three, 'lowBack')).toEqual({ ok: false, why: 'cap', area: 'lowBack' });
  });
  it('adding under Concurrent creates a secondary complaint on that area', () => {
    const cc = addConcurrentArea(withComplaint({}).chiefComplaint, 'lowBack', 's9');
    expect(cc.secondaryComplaints).toEqual([{ id: 's9', complaintAreas: ['lowBack'], region: 'Lumbar Spine' }]);
  });
  it('FM changing a confirmed carried complaint flips it to "from the last assessment"', () => {
    const p = { ...emptyPayloadV14(), chiefComplaintCarried: { from: '2026-11-01', confirmed: true } };
    expect(unconfirmCarried(p).chiefComplaintCarried?.confirmed).toBe(false);
    expect(unconfirmCarried(emptyPayloadV14()).chiefComplaintCarried).toBeUndefined();
  });
});

describe('Card 2 history rows', () => {
  it('tones: still symptomatic rust, residual or scar amber, recovered quiet; two-segment regions list both segments; newest first', () => {
    const rows = fmHistoryRows({
      surgeries: [{ date: '2019-03', region: 'Knee', side: 'Left', detail: 'Arthroscopy', recovery: 'Full', adherentScar: true }],
      traumas: [
        { date: '2023-06', region: 'Ankle / Foot', side: 'Right', detail: 'Inversion sprain', recovery: 'Partial', residual: ['Stiffness'] },
        { date: '2021', region: 'Shoulder', recovery: 'Ongoing' },
      ],
      previousPainHistory: [{ date: '2024', region: 'Hip', status: 'Resolved' }],
    });
    expect(rows.map((r) => `${r.kind}:${r.tone}`)).toEqual(['Past pain:quiet', 'Injury:amber', 'Injury:rust', 'Surgery:amber']);
    expect(rows[1]).toMatchObject({ status: 'Residual issues', residual: ['Stiffness'], segments: ['TA', 'PE'] });
    expect(rows[3]).toMatchObject({ status: 'Recovered', scar: true, segments: ['GE'] });
  });
});

describe('print', () => {
  const fm: FmModuleV1 = {
    version: '1.0',
    cells: ankle,
    sequence: ['TA', 'GE', 'CX', 'LU'].map((segment) => ({ segment: segment as FmCell['segment'], side: 'Right' as const, plane: 'La' as const })),
    moVe: [{ segment: 'TA', side: 'Right', movement: 'Single-leg hop', pre: 6, post: 3 }, { segment: 'LU', movement: 'Flexion', pre: 3, post: 3 }],
  };
  it('cell text shows both grades', () => {
    expect(cellText(cell('GE', 'La', '2+', { post: '1', treated: true }))).toBe('GE R La 2+ ✓ → 1');
    expect(cellText(cell('GE', 'La', '2'))).toBe('GE R La 2');
  });
  it('summary line and block list graded points by segment, never the grid', () => {
    expect(fmSummaryLine(fm)).toBe('FM: La sequence · R — 8 points, 3 treated');
    expect(fmSummaryLine(undefined)).toBe('');
    expect(fmSummaryLine({ version: '1.0' })).toBe('');
    const block = fmPrintBlock(fm)!;
    expect(block.hypothesis).toBe('La sequence · R');
    expect(block.sequence[0]).toBe('1. TA R La');
    expect(block.points.map((g) => g.segment)).toEqual(['LU', 'CX', 'GE', 'TA', 'PE']);
    expect(block.points.find((g) => g.segment === 'TA')!.points).toEqual(['R AL 2', 'R La 3+ ✓ → 0']);
    expect(block.moVe).toEqual(['TA R Single-leg hop: 6 → 3', 'LU Flexion: 3 → 3']);
    expect(fmPrintBlock({ version: '1.0' })).toBeNull();
  });
});

describe('Card 1 edits', () => {
  it('removing a Primary row uses the area picker rules; Concurrent removes the secondary', async () => {
    const { removeSegmentFromComplaint } = await import('./fmBridge');
    const cc = withComplaint({
      complaintAreas: ['head', 'neck', 'shoulder'],
      secondaryComplaints: [{ id: 's1', complaintAreas: ['lowBack'] }, { id: 's2', complaintAreas: ['knee', 'lowBack'] }],
    }).chiefComplaint;
    expect(removeSegmentFromComplaint(cc, 'CL', 'SiPa')).toEqual({ ok: false, bridge: 'neck' });
    const a = removeSegmentFromComplaint(cc, 'HU', 'SiPa');
    expect(a.ok && a.chiefComplaint.complaintAreas).toEqual(['head', 'neck']);
    const b = removeSegmentFromComplaint(cc, 'LU', 'PaConc');
    expect(b.ok && b.chiefComplaint.secondaryComplaints).toEqual([{ id: 's2', complaintAreas: ['knee'] }]);
  });
  it('setHeadSegment stores CP1..CP3 as an extra and CP clears it', async () => {
    const { setHeadSegment } = await import('./fmBridge');
    const a = setHeadSegment(undefined, 'CP2');
    expect(a.segments).toEqual([{ segment: 'CP2' }]);
    expect(setHeadSegment(a, 'CP3').segments).toEqual([{ segment: 'CP3' }]);
    expect('segments' in setHeadSegment(a, 'CP')).toBe(false);
  });
  it('patchSegmentExtra: typed VRS and painful movements; empty drops the extra; an Int row stays', async () => {
    const { patchSegmentExtra } = await import('./fmBridge');
    const row = { segment: 'GE' as const, side: 'Left' as const, role: 'SiPa' as const };
    const a = patchSegmentExtra(undefined, row, { vrs: 12, painful: ['Squat'] });
    expect(a.segments).toEqual([{ segment: 'GE', side: 'Left', vrs: 10, painful: ['Squat'] }]);
    expect('segments' in patchSegmentExtra(patchSegmentExtra(a, row, { vrs: null }), row, { painful: [] })).toBe(false);
    const int = patchSegmentExtra(undefined, { segment: 'TH', role: 'Int' }, {});
    expect(int.segments).toEqual([{ segment: 'TH', role: 'Int' }]);
  });
});

describe('Card 4 sequence edits', () => {
  const pts = (...xs: [FmCell['segment'], FmCell['plane']][]) => xs.map(([segment, plane]) => ({ segment, side: 'Right' as const, plane }));
  it('adds points in order without duplicates; remove and move; empty sequence is dropped', async () => {
    const { addToSequence, moveInSequence, removeFromSequence } = await import('./fmSequence');
    let fm = addToSequence(undefined, pts(['TA', 'La'], ['GE', 'La'], ['TA', 'La']));
    expect(fm.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE']);
    fm = addToSequence(fm, pts(['CX', 'La'], ['GE', 'La']));
    expect(fm.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    fm = moveInSequence(fm, 2, -1);
    expect(fm.sequence?.map((p) => p.segment)).toEqual(['TA', 'CX', 'GE']);
    expect(moveInSequence(fm, 0, -1).sequence?.map((p) => p.segment)).toEqual(['TA', 'CX', 'GE']); // ends stay put
    fm = removeFromSequence(removeFromSequence(removeFromSequence(fm, 0), 0), 0);
    expect('sequence' in fm).toBe(false);
  });
  it('a detected pattern and "Apply top findings" add their points', async () => {
    const { addPattern, applyTopFindings } = await import('./fmSequence');
    const { detectPatterns } = await import('./fmPatterns');
    const cells: FmCell[] = [cell('TA', 'La', '3+'), cell('GE', 'La', '2+'), cell('CX', 'La', '2')];
    const la = detectPatterns(cells)[0];
    expect(addPattern({ version: '1.0', cells }, la).sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    expect(applyTopFindings({ version: '1.0', cells }).sequence?.map((p) => p.segment)).toEqual(['TA']);
  });
  it('reasoning: tags and text; empty removes it', async () => {
    const { setReasoning } = await import('./fmSequence');
    let fm = setReasoning(undefined, { tags: ['Density chain'] });
    fm = setReasoning(fm, { text: 'Ascending lateral line.' });
    expect(fm.reasoning).toEqual({ tags: ['Density chain'], text: 'Ascending lateral line.' });
    fm = setReasoning(setReasoning(fm, { tags: [] }), { text: ' ' });
    expect('reasoning' in fm).toBe(false);
  });
});

describe('Card 3/6 MoVe rules', () => {
  it('stored rows only; Pre starts empty; typed numbers are clamped 0–10; change = post − pre', async () => {
    const { addMoVe, moVeRows, moVeChange, removeMoVe, setMoVe } = await import('./fmMoVe');
    let fm = addMoVe(undefined, { segment: 'LU', movement: ' Flexion ' });
    expect(addMoVe(fm, { segment: 'LU', movement: 'flexion' }).moVe).toHaveLength(1); // no duplicate
    const p = withFm(withComplaint({}), fm);
    const row = moVeRows(p)[0];
    expect(row).toMatchObject({ segment: 'LU', movement: 'Flexion' });
    expect(row.pre).toBeUndefined();
    fm = setMoVe(fm, row, { pre: 14, post: -2 });
    expect(fm.moVe?.[0]).toMatchObject({ pre: 10, post: 0 });
    expect(moVeChange(fm.moVe![0])).toBe(-10);
    expect(removeMoVe(fm, row.key).moVe).toBeUndefined();
  });
});

describe('Card 2 editing in place', () => {
  it('rows know where they live; status, residual tags and area are patched in place; Recovered clears the tags', async () => {
    const { patchHistoryRow, recoveryPatch, areaPatch, removeHistoryRow, addHistoryEvent } = await import('./fmHistoryEdit');
    const h = { traumas: [{ date: '2023-06', region: 'Ankle / Foot', recovery: 'Partial' as const, residual: ['Stiffness' as const] }], surgeries: [{ date: '2019', region: 'Knee' }] };
    const rows = fmHistoryRows(h);
    expect(rows.map((r) => r.ref)).toEqual([{ list: 'traumas', index: 0 }, { list: 'surgeries', index: 0 }]);
    const t = rows[0].ref;
    expect(patchHistoryRow(h, t, recoveryPatch('Full', 'Partial')).traumas?.[0]).toMatchObject({ recovery: 'Full', residual: undefined });
    expect(patchHistoryRow(h, t, recoveryPatch('Partial', 'Partial')).traumas?.[0].recovery).toBeUndefined(); // tap again clears
    expect(patchHistoryRow(h, t, areaPatch('heel')).traumas?.[0]).toMatchObject({ area: 'heel', region: 'Ankle / Foot' });
    expect('traumas' in removeHistoryRow(h, t)).toBe(false);
    const added = addHistoryEvent(h, { kind: 'Injury', area: 'foot', side: 'Left', date: ' 2024 ', detail: 'Stress fracture' });
    expect(added.traumas?.[1]).toEqual({ area: 'foot', region: 'Ankle / Foot', side: 'Left', date: '2024', detail: 'Stress fracture' });
    expect(addHistoryEvent({}, { kind: 'Past pain', area: 'abdomen' }).previousPainHistory).toEqual([{ area: 'abdomen' }]);
  });
});

describe('FM log', () => {
  it('lists treated segments only (no grades), once per segment and side, newest visit first', async () => {
    const { fmLog, treatedSegments } = await import('./fmLog');
    const fm: FmModuleV1 = {
      version: '1.0',
      cells: [cell('TA', 'La', '2', { treated: true, post: '0' }), cell('GE', 'La', '3', { treated: true }), cell('GE', 'Re', '2', { treated: true }), cell('CX', 'La', '2')],
    };
    expect(treatedSegments(fm)).toEqual(['GE R', 'TA R']);
    expect(treatedSegments(undefined)).toEqual([]);
    const rows = fmLog([
      { date: '2026-11-21', kind: 'assessment', fm: { version: '1.0', cells: [cell('GE', 'La', '3', { treated: true })] } },
      { date: '2026-11-25', kind: 'session', fm: { version: '1.0', cells: [cell('CX', 'La', '2')] } },
      { date: '2026-11-28', kind: 'session', fm },
    ]);
    expect(rows.map((r) => r.date)).toEqual(['2026-11-28', '2026-11-21']);
    expect(rows[0].segments).toEqual(['GE R', 'TA R']);
  });
});

describe('hypothesis label — antagonist pairs', () => {
  const pt = (plane: FmCell['plane'], side: 'Left' | 'Right' = 'Right', segment: FmCell['segment'] = 'GE') => ({ segment, side, plane });
  it('names an exact antagonist pair as balance, keeps Mixed for anything else', async () => {
    const { hypothesisLabel } = await import('./fmPatterns');
    expect(hypothesisLabel([pt('An'), pt('Re')])).toBe('Sagittal balance (An + Re) · R');
    expect(hypothesisLabel([pt('La'), pt('Me')])).toBe('Frontal balance (La + Me) · R');
    expect(hypothesisLabel([pt('Er'), pt('Ir')])).toBe('Horizontal balance (Ir + Er) · R');
    expect(hypothesisLabel([pt('AL'), pt('RM')])).toBe('Diagonal balance (AL + RM) · R');
    expect(hypothesisLabel([pt('AM'), pt('RL', 'Left'), pt('RL', 'Right')])).toBe('Diagonal balance (AM + RL) · R + L');
    expect(hypothesisLabel([pt('An'), pt('Me')])).toBe('Mixed');
    expect(hypothesisLabel([pt('An'), pt('Re'), pt('La')])).toBe('Mixed');
    expect(hypothesisLabel([pt('La'), pt('La', 'Right', 'TA')])).toBe('La sequence · R');
  });

describe('A / D, Rec / Con and MoVe planes', () => {
  it('cleanFm keeps a valid direction and converts legacy pair to plane, dropping junk', () => {
    const fm = cleanFm({ version: '1.0', direction: 'Ascending', moVe: [{ segment: 'GE', movement: 'Squat', pair: 'An-Me' }, { segment: 'GE', movement: 'Hop', pair: 'X' }] });
    expect(fm?.direction).toBe('Ascending');
    expect(fm?.moVe?.map((m) => m.plane)).toEqual(['AM', undefined]);
    expect(fm?.moVe?.map((m) => m.pair)).toEqual([undefined, undefined]);
    expect(cleanFm({ version: '1.0', direction: 'Sideways' })?.direction).toBeUndefined();
  });
  it('the print hypothesis carries the direction', () => {
    const fm = cleanFm({ version: '1.0', direction: 'Descending', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3' }], sequence: [{ segment: 'GE', side: 'Right', plane: 'La' }] });
    expect(fmPrintBlock(fm)?.hypothesis).toMatch(/· Descending$/);
  });
  it('Rec / Con reads the complaint pain pattern on Core rows only', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['ankle'], anatomicalRegion: 'Ankle / Foot', side: 'Right', primaryComplaint: ['Pain'], painProfile: { nrs: {}, aggravating: [], easing: [], pattern: 'Intermittent' } };
    expect(fmSegmentRows(p)[0].recCon).toBe('Rec');
    p.chiefComplaint.painProfile!.pattern = 'Constant';
    expect(fmSegmentRows(p)[0].recCon).toBe('Con');
  });
});

  it('a PV-only note (no complaint, no history) still prints and summarises', () => {
    const p = withFm(emptyPayloadV14(), { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' }] });
    expect(fmPrintBlock(readFm(p))?.points).toEqual([{ segment: 'GE', points: ['R La 3 ✓ → 1'] }]);
    expect(fmSummaryLine(readFm(p))).toContain('1 point, 1 treated');
  });

  it('detectPairs: both antagonist planes graded 2+ on one side; bothOn marks shared segments; the strongest is suggested', () => {
    const c = (segment: FmCell['segment'], plane: FmCell['plane'], grade: FmCell['grade'], side: FmCell['side'] = 'Right'): FmCell => ({ segment, side, plane, grade });
    const cells = [c('SC', 'An', '2'), c('HU', 'An', '2'), c('HU', 'Re', '3'), c('CL', 'Re', '1'), c('HU', 'La', '2')];
    const pairs = detectPairs(cells);
    expect(pairs).toHaveLength(1); // La has no Me; CL Re 1 is too faint
    expect(pairs[0]).toMatchObject({ text: 'Sagittal balance (An + Re) (R)', segments: ['SC', 'HU'], bothOn: ['HU'] });
    expect(detectPairs([c('HU', 'An', '2'), c('HU', 'Re', '2', 'Left')])).toEqual([]); // different sides do not pair
    expect(strongestCandidate([{ score: 3 }, { score: 7 }, { score: 7 }])).toEqual({ score: 7 });
    expect(strongestCandidate([])).toBeUndefined();
  });

  it('restoreFmKeys puts back only the named parts and removes parts that were empty', () => {
    const before: FmModuleV1 = { version: '1.0', sequence: [{ segment: 'GE', side: 'Right', plane: 'La' }], notes: 'old' };
    const cur: FmModuleV1 = { version: '1.0', notes: 'new', moVe: [{ segment: 'GE', movement: 'Squat' }] };
    expect(restoreFmKeys(cur, before, ['sequence'])).toEqual({ version: '1.0', notes: 'new', moVe: [{ segment: 'GE', movement: 'Squat' }], sequence: before.sequence });
    expect(restoreFmKeys({ ...cur, sequence: before.sequence }, { version: '1.0' }, ['sequence']).sequence).toBeUndefined();
  });

  it('two concurrent complaints on the same segment stay distinct and edit independently', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.secondaryComplaints = [
      { id: 'left-knee', complaintAreas: ['knee'], region: 'Knee', side: 'Left' },
      { id: 'right-knee', complaintAreas: ['knee'], region: 'Knee', side: 'Right' },
    ];
    const groups = fmComplaintGroups(p).filter((g) => g.role === 'PaConc');
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.complaintId)).toEqual(['left-knee', 'right-knee']);

    let next = setRowDuration(p, groups[1].main, { n: 4, unit: 'weeks', to: 6 });
    expect(next.chiefComplaint.secondaryComplaints?.[0].sinceExact).toBeUndefined();
    expect(next.chiefComplaint.secondaryComplaints?.[1].sinceExact).toEqual({ n: 4, unit: 'weeks', to: 6 });

    next = setRowFirstEpisode(next, groups[1].main, { n: 2, unit: 'years' });
    expect(next.chiefComplaint.secondaryComplaints?.[0].firstEpisode).toBeUndefined();
    expect(next.chiefComplaint.secondaryComplaints?.[1].firstEpisode).toEqual({ n: 2, unit: 'years' });

    next = setGroupRecCon(next, groups[1], 'Con');
    expect(next.chiefComplaint.secondaryComplaints?.[0].pattern).toBeUndefined();
    expect(next.chiefComplaint.secondaryComplaints?.[1].pattern).toBe('Constant');

    next = setRowSide(next, groups[0].main, 'Bilateral');
    expect(next.chiefComplaint.secondaryComplaints?.[0].side).toBe('Bilateral');
    expect(next.chiefComplaint.secondaryComplaints?.[1].side).toBe('Right');
  });

  it('setGroupPainMax writes primary nrs.worst and clears on null', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.complaintAreas = ['knee'];
    const pri = fmComplaintGroups(p)[0];
    let next = setGroupPainMax(p, pri, 8);
    expect(next.chiefComplaint.painProfile?.nrs.worst).toBe(8);
    next = setGroupPainMax(next, pri, null);
    expect(next.chiefComplaint.painProfile?.nrs.worst).toBeUndefined();
  });
});

describe('fmShowsAutomatically (C6)', () => {
  const base = { noteMode: 'followup' as const, readOnly: false, earlierFmVisitCount: 1 };
  it('is true only for an editable re-assessment with earlier FM visits and no dismissal', () => {
    expect(fmShowsAutomatically(base)).toBe(true);
    expect(fmShowsAutomatically({ ...base, noteMode: 'initial' })).toBe(false);
    expect(fmShowsAutomatically({ ...base, readOnly: true })).toBe(false);
    expect(fmShowsAutomatically({ ...base, earlierFmVisitCount: 0 })).toBe(false);
    expect(fmShowsAutomatically({ ...base, fmDismissed: true })).toBe(false);
  });
});

describe('non-mechanical triggers stay out of FM Card 1 (C1)', () => {
  it('fmComplaintGroups reads aggravating only and never leaks aggravatingNonMechanical into painful movements', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['head'],
      anatomicalRegion: 'Head / Face',
      headFaceProblems: ['Headache'],
      primaryComplaint: ['Pain'],
      painProfile: {
        nrs: { current: 6 },
        aggravating: ['Looking down'],
        easing: [],
        aggravatingNonMechanical: ['Stress', 'Poor sleep', 'Weather / cold / AC'],
      },
    };
    const groups = fmComplaintGroups(p);
    expect(groups[0].painful).toEqual(['Looking down']);
    expect(groups[0].painful).not.toContain('Stress');
    expect(groups[0].painful).not.toContain('Poor sleep');
  });
});

describe('FM traumaOf for Sudden Injury vs Medical (C3)', () => {
  it('returns trauma: No for suddenCause Medical and trauma: Yes for Injury', () => {
    const med = emptyPayloadV14();
    med.chiefComplaint = {
      ...med.chiefComplaint,
      complaintAreas: ['face'],
      anatomicalRegion: 'Head / Face',
      onset: 'Sudden',
      suddenCause: 'Medical',
      mechanism: "Bell's palsy",
    };
    expect(fmSegmentRows(med)[0].trauma).toBe('No');
    expect(fmSegmentRows(med)[0].suddenCause).toBe('Medical');

    const inj = emptyPayloadV14();
    inj.chiefComplaint = {
      ...inj.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      onset: 'Sudden',
    };
    expect(fmSegmentRows(inj)[0].trauma).toBe('Yes');
  });
});
