// @vitest-environment jsdom
/** One form: short to start with, everything one tap away, and the same data saved either way. */
import '@testing-library/jest-dom/vitest';
import { useState, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentPrintModel } from '@/domain/assessment/printModel';
import { testsHeldAfterRepair } from '@/domain/sports/limits';
import type { AthleteProfile } from '@/domain/athleteProfile';
import { setClinicSports } from '@/domain/sports/aclSwitch';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { AthleteBlock } from './AthleteBlock';
import { InterventionSection } from './InterventionSection';
import { MMT_BY_REGION, MMT_MORE_BY_REGION, ROM_BY_REGION, ROM_MORE_BY_REGION, SPECIAL_TESTS_BY_REGION, SPECIAL_TESTS_MORE_BY_REGION } from './objectiveCatalogs';
import { ObjectiveSection } from './ObjectiveSection';
import { QuickViewContext } from './QuickView';
import { SafetySection } from './SafetySection';

vi.mock('@/services', () => ({ patientService: { update: async () => ({}) } }));
beforeEach(() => setClinicSports(true));
afterEach(() => { cleanup(); window.localStorage.clear(); });

type Set = (u: (p: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
let latest: AssessmentPayloadV14;
function Harness({ initial, quick, children }: { initial: AssessmentPayloadV14; quick: boolean; children: (p: AssessmentPayloadV14, set: Set) => ReactNode }) {
  const [payload, setPayload] = useState(initial);
  latest = payload;
  return (
    <QuickViewContext.Provider value={quick}>
      <AssessmentUndoProvider>{children(payload, setPayload)}</AssessmentUndoProvider>
    </QuickViewContext.Provider>
  );
}
const forRegion = (region: AssessmentPayloadV14['chiefComplaint']['anatomicalRegion'], over: Partial<AssessmentPayloadV14['chiefComplaint']> = {}) => {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: region, side: 'Right', ...over };
  return p;
};
const objective = (p: AssessmentPayloadV14, quick = true) =>
  render(<Harness initial={p} quick={quick}>{(x, set) => <ObjectiveSection payload={x} onChange={set} readOnly={false} />}</Harness>);
const safety = (p: AssessmentPayloadV14, quick = true) =>
  render(<Harness initial={p} quick={quick}>{(x, set) => <SafetySection payload={x} onChange={set} readOnly={false} today="2026-12-31" />}</Harness>);
const printed = () => JSON.stringify(assessmentPrintModel(latest, { noteId: 'note-1' }));

describe('limits and precautions sit in Safety', () => {
  it('waits behind a +, and saves where it always did', () => {
    safety(forRegion('Knee'));
    expect(document.getElementById('lm-restrictions')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Limits & precautions' }));
    fireEvent.change(document.getElementById('lm-restrictions')!, { target: { value: 'No kneeling' } });
    expect(latest.treatment.loadManagement).toEqual({ restrictions: 'No kneeling' });
  });

  it('opens by itself after surgery, with a limit already saved, and with Expand all', () => {
    const operated = forRegion('Knee');
    operated.chiefComplaint.postSurgical = { ...operated.chiefComplaint.postSurgical, procedure: 'Meniscus repair' } as never;
    const limited = forRegion('Knee');
    limited.treatment.loadManagement = { restrictions: 'No kneeling' };
    for (const [p, quick] of [[operated, true], [limited, true], [forRegion('Knee'), false]] as const) {
      safety(p, quick);
      expect(screen.queryByRole('button', { name: '+ Limits & precautions' })).toBeNull();
      cleanup();
    }
  });

  it('Intervention repeats them in one line and has no boxes for them', () => {
    const p = forRegion('Knee');
    p.treatment.loadManagement = { weightBearing: 'PWB', restrictions: 'No kneeling' };
    render(<Harness initial={p} quick>{(x, set) => <InterventionSection payload={x} onChange={set} readOnly={false} />}</Harness>);
    expect(document.body).toHaveTextContent(/PWB.*No kneeling/);
    expect(document.getElementById('lm-restrictions')).toBeNull();
  });
});

describe('Objective: short first, all of it one tap away', () => {
  it('the rarer exams wait behind "+ More exams"; Expand all shows them', () => {
    objective(forRegion('Knee'));
    const more = () => within(screen.getByTestId('objective-block-more'));
    expect(more().queryByRole('button', { name: /Joint mobility/i })).toBeNull();
    fireEvent.click(more().getByRole('button', { name: '+ More exams' }));
    expect(more().getByRole('button', { name: /Joint mobility/i })).toBeInTheDocument();
    cleanup();
    objective(forRegion('Knee'), false);
    expect(more().queryByRole('button', { name: '+ More exams' })).toBeNull();
    expect(more().getByRole('button', { name: /Joint mobility/i })).toBeInTheDocument();
  });

  it('muscle length: one list per region, a rating or a note, never mixed into joint range', () => {
    objective(forRegion('Hip'));
    fireEvent.click(screen.getByRole('button', { name: /^\+ Muscle length/ }));
    const card = within(screen.getByTestId('objective-block-muscle-length'));
    fireEvent.click(card.getByRole('button', { name: /Gluteus maximus/ }));
    const note = card.getAllByRole('textbox', { name: /Gluteus maximus.*measure or note/i })[0]!;
    fireEvent.change(note, { target: { value: '35°, hip at 90°' } });
    expect(latest.objective.muscleLength).toEqual([expect.objectContaining({ name: 'Gluteus maximus', note: '35°, hip at 90°' })]);
    expect(latest.objective.rom ?? []).toEqual([]);
    expect(printed()).toContain('35°, hip at 90°');
    // A rating, changed or taken off, leaves the note alone.
    const tight = within(card.getAllByRole('group', { name: /Gluteus maximus/ })[0]!).getByText('Mildly tight');
    fireEvent.click(tight);
    expect(latest.objective.muscleLength![0]).toMatchObject({ note: '35°, hip at 90°', value: expect.any(String) });
    fireEvent.click(tight);
    expect(latest.objective.muscleLength![0]).toMatchObject({ note: '35°, hip at 90°' });
    fireEvent.change(note, { target: { value: '' } });
    expect(latest.objective.muscleLength ?? []).toEqual([]);
  });

  it('why a movement is short: offered once it has a result, printed, and gone when the range is full', () => {
    const p = forRegion('Hip');
    p.objective.rom = [{ region: 'Hip', movement: 'External rotation', side: 'R', unit: 'deg', active: 30 }];
    objective(p);
    fireEvent.click(screen.getByRole('button', { name: /R limited by$/ }));
    const why = within(screen.getByRole('group', { name: /R likely limited by$/ }));
    fireEvent.click(why.getByText('Muscle tightness'));
    fireEvent.click(why.getByText('Spasm / guarding'));
    expect(latest.objective.rom![0]!.limitedBy).toEqual(['Muscle tightness', 'Spasm / guarding']);
    expect(printed()).toContain('likely limited by muscle tightness, spasm / guarding');
    fireEvent.click(within(screen.getByTestId('objective-block-rom')).getAllByRole('button', { name: /R.*Full/i })[0]!);
    expect(latest.objective.rom![0]!.limitedBy).toBeUndefined();
  });

  it('the longer lists wait behind "+ more" and repeat nothing already offered', () => {
    objective(forRegion('Ankle / Foot'));
    const rom = within(screen.getByTestId('objective-block-rom'));
    expect(rom.queryByRole('button', { name: /Knee to wall/ })).toBeNull();
    fireEvent.click(rom.getByRole('button', { name: `+ ${ROM_MORE_BY_REGION['Ankle / Foot']!.length} more` }));
    expect(rom.getByRole('button', { name: /Knee to wall/ })).toBeInTheDocument();
    for (const [first, more] of [[ROM_BY_REGION, ROM_MORE_BY_REGION], [MMT_BY_REGION, MMT_MORE_BY_REGION], [SPECIAL_TESTS_BY_REGION, SPECIAL_TESTS_MORE_BY_REGION]]) {
      for (const [region, items] of Object.entries(more)) {
        const all = [...((first as Record<string, readonly string[]>)[region] ?? []), ...items].map((x) => x.toLowerCase());
        expect(all.filter((x, i) => all.indexOf(x) !== i)).toEqual([]);
      }
    }
  });

  it('Thessaly waits after a meniscus repair, like McMurray', () => {
    const p = { kind: 'aclr', status: 'active', phase: 1, side: 'R', surgeryDate: '2026-12-10', procedures: ['meniscus_repair'], limits: [] } as never;
    expect(testsHeldAfterRepair(p, ['Thessaly', "McMurray's", 'Lachman'], '2026-12-31')).toEqual(['Thessaly', "McMurray's"]);
    expect(testsHeldAfterRepair(p, ['Thessaly'], '2027-04-01')).toEqual([]);
  });
});

describe('the athlete in one line', () => {
  const profile = (over: Partial<AthleteProfile> = {}): AthleteProfile => ({ sport: 'Cricket', level: 'state', position: 'Fast bowler', ...over }) as AthleteProfile;
  const athlete = (over: Partial<AthleteProfile> = {}, p = forRegion('Knee'), quick = true) =>
    render(<Harness initial={p} quick={quick}>{(x, set) => <AthleteBlock patient={{ id: 'p1', athleteProfile: profile(over) }} payload={x} onChange={set} readOnly={false} today="2026-12-31" />}</Harness>);

  it('asks only what changes: playing now', () => {
    athlete();
    expect(screen.getByTestId('athlete-block')).toHaveTextContent(/Cricket.*Fast bowler/);
    fireEvent.click(screen.getByRole('button', { name: 'Modified' }));
    expect(latest.participation).toBe('modified');
  });

  it('a target event before the usual return after surgery is said, never blocked', () => {
    const p = forRegion('Knee');
    p.pathway = { kind: 'aclr', status: 'active', phase: 1, side: 'R', surgeryDate: '2026-12-01', attachedAt: '2026-12-02T00:00:00Z', templateVersion: 'aclTemplate@1', milestones: [], events: [] };
    athlete({ targetEvent: { name: 'State trials', date: '2027-04-01' } }, p);
    expect(screen.getByTestId('athlete-target')).toHaveTextContent('Target: State trials, 01/04/27 (in 13 weeks), 4 months after surgery. The usual earliest is 9.');
  });
});
