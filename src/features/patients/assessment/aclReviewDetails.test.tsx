// @vitest-environment jsdom
/** ACL review, items 11 to 17: what the note already knows is not asked twice, and nothing unseen looks done. */
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { diagnosisChips } from '@/domain/assessment/diagnosisSuggestions';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { addLimit, testsHeldAfterRepair } from '@/domain/sports/limits';
import { markJoined, phasesSeen } from '@/domain/sports/join';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { complaintWithSurgery } from '@/domain/sports/pathwayComplaint';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { AttachPathwaySheet } from './AttachPathwaySheet';
import { ConditionCard } from './ConditionCard';
import { InterventionSection } from './InterventionSection';
import { ObjectiveSection } from './ObjectiveSection';

afterEach(cleanup);

const TODAY = '2026-12-10';
const THREE_WEEKS_AGO = '2026-11-19';
const rec = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 1, templateVersion: 'aclTemplate@1', graft: 'hamstring', procedures: ['meniscus_repair'],
  surgeryDate: THREE_WEEKS_AGO, attachedAt: `${TODAY}T08:00:00Z`, milestones: [], events: [], ...over,
});
const knee = (cc: Partial<AssessmentPayloadV14['chiefComplaint']> = {}, pathway?: PathwayRecord): AssessmentPayloadV14 => {
  const p = emptyPayloadV14();
  return { ...p, chiefComplaint: { ...p.chiefComplaint, anatomicalRegion: 'Knee', side: 'Right', ...cc }, ...(pathway ? { pathway } : {}) };
};

describe('11: the surgery typed on the form reaches Chief complaint', () => {
  const blank = emptyPayloadV14().chiefComplaint;
  it('fills the region, side, onset, operation, date and Since', () => {
    expect(complaintWithSurgery(blank, rec(), TODAY)).toMatchObject({
      anatomicalRegion: 'Knee', side: 'Right', onset: 'Post-Surgical', since: '1-4 weeks', sinceDerivedFrom: 'surgeryDate',
      postSurgical: { category: 'Knee', procedure: 'ACL Reconstruction', surgeryDate: THREE_WEEKS_AGO },
    });
  });
  it('keeps what the physio already wrote', () => {
    const cc = { ...blank, anatomicalRegion: 'Knee' as const, side: 'Right' as const, onset: 'Post-Surgical' as const, postSurgical: { category: 'Knee', procedure: 'ACL Reconstruction', surgeryDate: '2026-11-18', surgeon: 'Dr Rao' } };
    expect(complaintWithSurgery(cc as never, rec(), TODAY).postSurgical).toMatchObject({ surgeryDate: '2026-11-18', surgeon: 'Dr Rao' });
  });
  it('leaves another complaint, a planned surgery and a non-operative knee alone', () => {
    const shoulder = { ...blank, anatomicalRegion: 'Shoulder' as const };
    expect(complaintWithSurgery(shoulder, rec(), TODAY)).toBe(shoulder);
    expect(complaintWithSurgery(blank, rec({ status: 'planned_surgery', surgeryDate: '2027-01-10', phase: 0 }), TODAY)).toBe(blank);
    expect(complaintWithSurgery(blank, rec({ kind: 'nonop', surgeryDate: undefined }), TODAY)).toBe(blank);
  });
  it('a date corrected on the form is corrected in the complaint too', () => {
    const first = complaintWithSurgery(blank, rec(), TODAY);
    expect(complaintWithSurgery(first, rec({ surgeryDate: '2026-11-12' }), TODAY, rec()).postSurgical?.surgeryDate).toBe('2026-11-12');
  });
});

describe('12 and 14: the form', () => {
  const open = (payload: AssessmentPayloadV14) => {
    const onConfirm = vi.fn();
    render(<AttachPathwaySheet open payload={payload} patient={{ age: 24 }} today={TODAY} onClose={() => {}} onConfirm={onConfirm} />);
    return onConfirm;
  };
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it.each([
    ['After surgery chosen', { onset: 'Post-Surgical' as const }],
    ['the words say so', { presentingProblem: 'Right ACL reconstruction 3 weeks ago' }],
  ])('opens on Post-op: %s', (_n, cc) => {
    open(knee(cc));
    expect(pressed('Post-op')).toBe('true');
  });
  it.each(['ACL tear, reconstruction planned in 3 weeks', 'ACL tear 3 weeks ago, awaiting surgery', 'ACL injury 3 weeks ago'])('still opens on Planned surgery: %s', (presentingProblem) => {
    open(knee({ presentingProblem }));
    expect(pressed('Planned surgery')).toBe('true');
  });
  it('at 3 weeks it does not assume another clinic', () => {
    open(knee({ postSurgical: { procedure: 'ACL Reconstruction', surgeryDate: THREE_WEEKS_AGO } }));
    expect(pressed('Starting here')).toBe('true');
    expect(within(screen.getByTestId('phase-option-0')).getByText('Not seen here')).toBeTruthy();
  });
});

describe('14: a phase not seen here has no tick', () => {
  const step = (n: number) => screen.getByTestId(`phase-step-${n}`).textContent;
  const card = (p: PathwayRecord) => render(<ConditionCard payload={knee({}, p)} onChange={() => {}} readOnly={false} today={TODAY} by="AK" />);
  it('started here at phase 2: pre-op and phase 1 were not seen', () => {
    card(rec({ phase: 2 }));
    expect(step(0)).not.toContain('✓');
    expect(step(1)).not.toContain('✓');
    expect(step(1)).toContain('not seen here');
  });
  it('moved on here from phase 1: that phase is ticked', () => {
    card(rec({ phase: 2, events: [{ type: 'phase_confirmed', date: '2026-12-01', phase: 2 }] }));
    expect(step(1)).toContain('✓');
    expect(step(0)).toContain('not seen here');
  });
  it('knows the phases from earlier notes, the timeline and a pre-op start', () => {
    expect([...phasesSeen(rec({ phase: 3 }), [{ phase: 2 }])].sort()).toEqual([2, 3]);
    expect(phasesSeen(markJoined(rec({ phase: 3 }), TODAY)).has(2)).toBe(false);
    expect(phasesSeen(rec({ attachedAt: '2026-11-01T08:00:00Z' })).has(0)).toBe(true);
  });
});

describe('13: limits live on the ACL card', () => {
  function Tx({ initial }: { initial: AssessmentPayloadV14 }) {
    const [p, setP] = useState(initial);
    return <AssessmentUndoProvider><InterventionSection payload={p} onChange={setP} readOnly={false} /></AssessmentUndoProvider>;
  }
  const openPanel = () => {
    if (!screen.queryByTestId('load-management-panel')) fireEvent.click(screen.getByRole('button', { name: /Limits & precautions/ }));
  };
  const limits = [{ id: 'a', kind: 'flexion' as const, text: 'Up to 90°', until: '2026-12-31', setBy: 'surgeon' as const, setOn: TODAY }];

  it('lists them under Limits & precautions and does not ask for them again', () => {
    render(<Tx initial={knee({}, rec({ limits }))} />);
    openPanel();
    expect(screen.getByTestId('pathway-limits').textContent).toContain('Knee flexion up to 90°, until 31/12/26');
    expect(within(screen.getByTestId('load-management-panel')).queryByText('Weight-bearing status')).toBeNull();
  });
  it('an older entry stays visible, and a note without a pathway is unchanged', () => {
    const old = knee({}, rec());
    old.treatment.loadManagement = { weightBearing: 'WBAT' };
    render(<Tx initial={old} />);
    openPanel();
    expect(within(screen.getByTestId('load-management-panel')).getByText('Weight-bearing status')).toBeTruthy();
    cleanup();
    render(<Tx initial={knee()} />);
    openPanel();
    expect(screen.queryByTestId('pathway-limits')).toBeNull();
    expect(within(screen.getByTestId('load-management-panel')).getByText('Weight-bearing status')).toBeTruthy();
  });
});

describe('15: a limit can end on an exact date', () => {
  it('takes the date and shows it', () => {
    function Card() {
      const [p, setP] = useState(knee({}, rec()));
      return <ConditionCard payload={p} onChange={setP} readOnly={false} today={TODAY} by="AK" />;
    }
    render(<Card />);
    fireEvent.click(screen.getByTestId('add-limit'));
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: 'Partial, two crutches' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByTestId('save-limit'));
    expect(screen.getByTestId('limit').textContent).toContain('Until 22/12/26');
  });
  it('a date that has passed is refused', () => {
    expect(addLimit(rec(), { kind: 'brace', text: 'Locked', until: TODAY, setBy: 'surgeon' }, TODAY, 'x')).toMatchObject({ ok: false });
  });
});

describe('16: tests that load a fresh meniscus repair are not suggested', () => {
  const NAMES = ["McMurray's", 'Lachman', 'Valgus stress', 'Varus stress'];
  it('holds the two for 12 weeks after a repair only', () => {
    expect(testsHeldAfterRepair(rec(), NAMES, TODAY)).toEqual(["McMurray's", 'Valgus stress']);
    expect(testsHeldAfterRepair(rec({ surgeryDate: '2026-09-01' }), NAMES, TODAY)).toEqual([]);
    expect(testsHeldAfterRepair(rec({ procedures: [] }), NAMES, TODAY)).toEqual([]);
    expect(testsHeldAfterRepair(undefined, NAMES, TODAY)).toEqual([]);
  });
  it('the Special tests card says which and why', () => {
    render(<AssessmentUndoProvider><ObjectiveSection payload={knee({}, rec())} onChange={() => {}} readOnly={false} today={TODAY} /></AssessmentUndoProvider>);
    if (!screen.queryByTestId('held-tests')) for (const b of screen.getAllByRole('button', { name: /Special tests/ })) fireEvent.click(b);
    expect(screen.getByTestId('held-tests').textContent).toMatch(/12 weeks after a meniscus repair: .*McMurray/);
    expect(screen.queryByRole('button', { name: /McMurray/ })).toBeNull();
  });
});

describe('17: the diagnosis after the operation', () => {
  it('offers After ACL reconstruction first, not the injury', () => {
    const chips = diagnosisChips(knee({}, rec()));
    expect(chips[0]).toBe('After ACL reconstruction');
    expect(chips).not.toContain('ACL injury');
    expect(diagnosisChips(knee({}, rec({ kind: 'revision' })))[0]).toBe('After revision ACL reconstruction');
    expect(diagnosisChips(knee({ onset: 'Post-Surgical', postSurgical: { procedure: 'ACL Reconstruction' } }))[0]).toBe('After ACL reconstruction');
  });
  it('keeps ACL injury before surgery, without surgery and without a pathway', () => {
    for (const p of [rec({ phase: 0, status: 'planned_surgery', surgeryDate: '2027-01-10' }), rec({ kind: 'nonop', surgeryDate: undefined }), undefined]) {
      expect(diagnosisChips(knee({}, p))).toContain('ACL injury');
    }
  });
});
