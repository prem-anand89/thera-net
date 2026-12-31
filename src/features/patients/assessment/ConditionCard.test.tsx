// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { emptySessionPayload } from '@/domain/sessionNote';
import { setClinicSports } from '@/domain/sports/aclSwitch';
import type { EpisodeNote } from '@/domain/sports/episode';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { ConditionCard } from './ConditionCard';

beforeEach(() => setClinicSports(true));
afterEach(() => { cleanup(); window.localStorage.clear(); });

function record(over: Partial<PathwayRecord> = {}): PathwayRecord {
  return {
    kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', graft: 'hamstring', surgeon: 'Dr Iyer',
    surgeryDate: '2026-05-12', attachedAt: '2026-12-01T00:00:00Z', milestones: [], events: [], ...over,
  };
}
/** Moved on here from phase 1, then 2. */
const MOVED_ON: PathwayRecord['events'] = [{ type: 'phase_confirmed', date: '2026-07-10', phase: 2 }, { type: 'phase_confirmed', date: '2026-09-10', phase: 3 }];
function payloadWith(p?: PathwayRecord): AssessmentPayloadV14 {
  const x = emptyPayloadV14();
  if (p) x.pathway = p;
  return x;
}

function Harness({ initial, readOnly = false, episode }: { initial: AssessmentPayloadV14; readOnly?: boolean; episode?: EpisodeNote[] }) {
  const [payload, setPayload] = useState(initial);
  return (
    <>
      <ConditionCard payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} episode={episode} today="2026-12-10" by="AK" />
      <pre data-testid="pathway-json">{JSON.stringify(payload.pathway ?? null)}</pre>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </>
  );
}
const whole = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
const more = () => fireEvent.click(screen.getByTestId('open-more'));
const saved = () => JSON.parse(screen.getByTestId('pathway-json').textContent!) as PathwayRecord;

describe('Goals on the card', () => {
  const week2 = () => payloadWith(record({ phase: 1, surgeryDate: '2026-11-26' }));
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const state = (id: string) => screen.getByTestId(`goal-${id}`).getAttribute('data-state');

  it('results are typed into the goals, land on the objective cards, and Move on appears when all are met', () => {
    render(<Harness initial={week2()} />);
    expect(screen.getByTestId('goals-count')).toHaveTextContent('0 of 4 goals met.');
    expect(screen.queryByTestId('move-on')).toBeNull();
    type('Full knee extension, healthy leg', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Healthy leg: short of straight. Change to past straight' }));
    expect(screen.getByText('Type the injured leg too.')).toBeTruthy();
    type('Full knee extension, injured leg', '1.5');
    expect(state('extension')).toBe('met');
    expect(whole().objective.rom).toContainEqual({ region: 'Knee', movement: 'Extension', side: 'L', unit: 'deg', passive: 1 });
    expect(whole().objective.rom).toContainEqual({ region: 'Knee', movement: 'Extension', side: 'R', unit: 'deg', passive: -1.5 });
    type('Knee flexion, injured leg', '85');
    expect(state('flexion')).toBe('not_yet');
    type('Knee flexion, injured leg', '95');
    fireEvent.click(screen.getByRole('button', { name: '1+' }));
    type('Quad lag, injured leg', '0');
    expect(screen.getByTestId('goals-count')).toHaveTextContent('Ready for Strength and control. All 4 goals met.');
    fireEvent.click(screen.getByTestId('move-on'));
    expect(saved().phase).toBe(2);
    // The new phase's goals show at once; this note offers no second move, only Undo.
    expect(screen.getByTestId('moved-line')).toHaveTextContent('Moved on to Strength and control');
    expect(screen.getByTestId('goal-endurance')).toBeTruthy();
    expect(screen.queryByTestId('move-anyway')).toBeNull();
    fireEvent.click(screen.getByTestId('undo-move'));
    expect(saved().phase).toBe(1);
    expect(screen.getByTestId('move-on')).toBeTruthy();
  });

  it('quad lag is asked in phase 2 as well', () => {
    render(<Harness initial={payloadWith(record({ phase: 2, surgeryDate: '2026-11-19' }))} />);
    expect(state('quadlag')).toBe('todo');
    type('Quad lag, injured leg', '5');
    expect(state('quadlag')).toBe('not_yet');
    type('Quad lag, injured leg', '0');
    expect(state('quadlag')).toBe('met');
  });

  it('a single-leg squat rating shows on the goal and decides it', () => {
    render(<Harness initial={payloadWith(record({ phase: 2, surgeryDate: '2026-10-20' }))} />);
    const squat = within(screen.getByTestId('goal-squat'));
    expect(state('squat')).toBe('todo');
    fireEvent.click(squat.getByRole('button', { name: 'Good' }));
    expect(state('squat')).toBe('met');
    expect(squat.getByRole('button', { name: 'Good' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(squat.getByRole('button', { name: 'Fair' }));
    expect(state('squat')).toBe('not_yet');
    expect(squat.getByRole('button', { name: 'Fair' })).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    [1, 'flexion', 'Knee flexion, injured leg', ['95', '950'], '0 to 160'],
    [4, 'rsi', 'Confidence (ACL-RSI)', ['76', '760'], '0 to 100'],
    [4, 'tsk11', 'Fear of movement (TSK-11)', ['5'], '11 to 44'],
    [1, 'extension', 'Full knee extension, injured leg', ['6', '65'], '0 to 60'],
  ] as const)('phase %i %s: an impossible figure is refused with the range, never Met', (phase, id, label, typed, range) => {
    render(<Harness initial={payloadWith(record({ phase, surgeryDate: '2026-11-26' }))} />);
    if (id === 'extension') type('Full knee extension, healthy leg', '0');
    for (const v of typed) type(label, v);
    fireEvent.blur(screen.getByLabelText(label));
    expect(state(id)).not.toBe('met');
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(typed.at(-1));
    expect(within(screen.getByTestId(`goal-${id}`)).getByRole('alert')).toHaveTextContent(range);
    expect(JSON.stringify(whole())).not.toMatch(/950|760|"score":5|:-?65\b/);
  });

  it('an impossible figure already in the note does not count, and is shown so it can be put right', () => {
    const p = week2();
    p.objective.rom = [{ region: 'Knee', movement: 'Flexion', side: 'R', unit: 'deg', passive: 950 }];
    render(<Harness initial={p} />);
    expect(state('flexion')).toBe('todo');
    expect((screen.getByLabelText('Knee flexion, injured leg') as HTMLInputElement).value).toBe('950');
    expect(within(screen.getByTestId('goal-flexion')).getByRole('alert')).toHaveTextContent('0 to 160');
    type('Knee flexion, injured leg', '95');
    expect(state('flexion')).toBe('met');
  });

  it('an emptied box clears the result; a half-typed figure stays on screen', () => {
    render(<Harness initial={week2()} />);
    type('Knee flexion, injured leg', '9.');
    expect((screen.getByLabelText('Knee flexion, injured leg') as HTMLInputElement).value).toBe('9.');
    type('Knee flexion, injured leg', '');
    expect(state('flexion')).toBe('todo');
    expect(whole().objective.rom ?? []).toEqual([]);
  });

  it('Move on anyway saves with one tap on a reason; Other needs a few words', () => {
    render(<Harness initial={week2()} />);
    fireEvent.click(screen.getByTestId('move-anyway'));
    fireEvent.click(screen.getByRole('button', { name: 'Other (say why)' }));
    fireEvent.click(screen.getByTestId('move-other'));
    expect(screen.getByRole('alert')).toHaveTextContent('Say why in a few words');
    fireEvent.click(screen.getByRole('button', { name: 'Surgeon agreed' }));
    expect(saved()).toMatchObject({ phase: 2, confirmations: [{ kind: 'phase_change', reasonCode: 'surgeon_agreed' }] });
    expect(screen.getByTestId('moved-line')).toHaveTextContent('Surgeon agreed. 4 goals to keep working on.');
  });

  it('a result from an earlier visit counts, with its date; its boxes open on Check again', () => {
    const episode: EpisodeNote[] = [{ date: '2026-12-05', note: { id: 'n1', updatedAt: '2026-12-05T09:00:00Z', assessmentPayload: { kind: 'session', tests: [{ measureId: 'knee.flex.rom', right: { value: 100 } }] } } }];
    render(<Harness initial={week2()} episode={episode} />);
    const goal = within(screen.getByTestId('goal-flexion'));
    expect(goal.getByText('100°')).toBeTruthy();
    expect(goal.getByText('05/12')).toBeTruthy();
    expect(screen.queryByLabelText('Knee flexion, injured leg')).toBeNull();
    fireEvent.click(screen.getByTestId('goal-check-flexion'));
    type('Knee flexion, injured leg', '104');
    expect(goal.getByText('today, was 100°')).toBeTruthy();
  });

  it('shows every goal of the phase, the earlier ones included, and none of the old wording', () => {
    render(<Harness initial={payloadWith(record())} />);
    expect(within(screen.getByTestId('goals-list')).getAllByRole('listitem')).toHaveLength(9);
    expect(screen.getByText('Earlier goals that still have to hold')).toBeTruthy();
    expect(screen.getByTestId('condition-card').textContent).not.toMatch(/gate|hurdle|phase check|criteria/i);
  });

  it('a note from before, with a phase check in it, still opens and can move on', () => {
    const p = payloadWith(record({ phase: 1 }));
    p.phaseCheck = { phase: 1, startedOn: '2026-12-10', by: 'AK' };
    render(<Harness initial={p} />);
    expect(screen.getByTestId('move-anyway')).toBeTruthy();
  });
});

describe('ConditionCard joined mid-rehab', () => {
  it('marks earlier phases as not seen here and explains the missing baseline', () => {
    render(<Harness initial={payloadWith(record({ events: [{ type: 'joined', date: '2026-12-01', phase: 3, note: 'Joined mid-rehab' }] }))} />);
    expect(screen.getByTestId('phase-step-1').textContent).toContain('not seen here');
    expect(screen.getByTestId('phase-step-2').textContent).toContain('not seen here');
    expect(screen.getByTestId('condition-joined').textContent).toContain('Joined at Running and landing on 01/12/26');
  });
  it('lists outside results and can remove one without touching the other rows', () => {
    const p = payloadWith(record({ events: [{ type: 'joined', date: '2026-12-01', phase: 3 }] }));
    p.objective.tests = [
      { measureId: 'acl.hop.single', unit: 'cm', right: { trials: [150] } },
      { measureId: 'acl.hop.single', unit: 'cm', source: 'external', date: '2026-11-20', right: { value: 140 }, left: { value: 160 } },
    ];
    function H() {
      const [x, setX] = useState(p);
      return (<><ConditionCard payload={x} onChange={(u) => setX(u)} readOnly={false} today="2026-12-10" by="AK" /><pre data-testid="tests-json">{JSON.stringify(x.objective.tests ?? null)}</pre></>);
    }
    render(<H />);
    expect(screen.getByTestId('condition-outside').textContent).toContain('Single hop for distance · 20/11/26 · R 140 · L 160 cm · external');
    fireEvent.click(screen.getByRole('button', { name: 'Remove outside Single hop for distance result' }));
    expect(screen.queryByTestId('condition-outside')).toBeNull();
    expect(JSON.parse(screen.getByTestId('tests-json').textContent!)).toEqual([{ measureId: 'acl.hop.single', unit: 'cm', right: { trials: [150] } }]);
  });
  it('shows nothing extra when the pathway began here', () => {
    render(<Harness initial={payloadWith(record({ events: MOVED_ON }))} />);
    expect(screen.queryByTestId('condition-joined')).toBeNull();
    expect(screen.getByTestId('phase-step-2').textContent).not.toContain('not seen here');
  });
});

describe('ConditionCard', () => {
  it('renders nothing without a pathway; an existing one stays visible with the switch off', () => {
    render(<Harness initial={payloadWith()} />);
    expect(screen.queryByTestId('condition-card')).toBeNull();
    cleanup();
    setClinicSports(false);
    render(<Harness initial={payloadWith(record())} />);
    expect(screen.getByTestId('condition-card')).toBeTruthy();
  });

  it('shows the condition, weeks since surgery, the stepper and the phase summary', () => {
    render(<Harness initial={payloadWith(record({ events: MOVED_ON }))} />);
    const card = screen.getByTestId('condition-card');
    expect(card.textContent).toContain('Primary ACL reconstruction · Right knee');
    expect(card.textContent).toContain('hamstring graft');
    expect(card.textContent).toContain('30 wk');
    expect(within(screen.getByRole('list', { name: 'Pathway phases' })).getAllByRole('listitem').length).toBe(6);
    expect(screen.getByTestId('phase-step-3').getAttribute('aria-current')).toBe('step');
    expect(screen.getByTestId('phase-step-2').textContent).toContain('✓');
    expect(screen.getByTestId('phase-step-3').textContent).toContain('0 of 9 goals');
  });

  it('a non-operative pathway has no pre-op step', () => {
    render(<Harness initial={payloadWith(record({ kind: 'nonop', surgeryDate: undefined, phase: 1 }))} />);
    expect(screen.queryByTestId('phase-step-0')).toBeNull();
  });

  it('step back asks why, then moves a phase back and saves the snapshot', () => {
    render(<Harness initial={payloadWith(record())} />);
    more();
    fireEvent.click(screen.getByTestId('step-back'));
    fireEvent.click(screen.getByTestId('step-back-confirm'));
    expect(screen.getByRole('alert').textContent).toBe('Pick a reason');
    expect(saved().phase).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'Effusion flare' }));
    fireEvent.click(screen.getByTestId('step-back-confirm'));
    const p = saved();
    expect(p.phase).toBe(2);
    expect(p.confirmations![0]).toMatchObject({ kind: 'step_back', reasonCode: 'effusion_flare', by: 'AK' });
    expect(p.events!.at(-1)).toMatchObject({ type: 'step_back' });
    expect(screen.queryByTestId('step-back-panel')).toBeNull();
  });

  it('"Other" needs a note', () => {
    render(<Harness initial={payloadWith(record())} />);
    more();
    fireEvent.click(screen.getByTestId('step-back'));
    fireEvent.click(screen.getByRole('button', { name: 'Other (say why)' }));
    fireEvent.click(screen.getByTestId('step-back-confirm'));
    expect(screen.getByRole('alert').textContent).toBe('Say why in a few words');
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'New pain on stairs' } });
    fireEvent.click(screen.getByTestId('step-back-confirm'));
    expect(saved().phase).toBe(2);
  });

  it('the status can be changed; leaving before clearance asks why', () => {
    render(<Harness initial={payloadWith(record())} />);
    more();
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'paused' } });
    expect(saved().status).toBe('paused');
    expect(saved().events!.at(-1)).toMatchObject({ type: 'status_change' });
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'discharged' } });
    fireEvent.change(screen.getByTestId('discharge-reason'), { target: { value: 'cost' } });
    expect(saved()).toMatchObject({ status: 'discharged', dischargeReason: 'cost' });
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'active' } });
    expect(saved().dischargeReason).toBeUndefined();
  });

  it('a read-only note has no actions', () => {
    render(<Harness initial={payloadWith(record())} readOnly />);
    for (const id of ['open-more', 'move-anyway', 'open-test-day', 'goal-test-quad']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a non-operative pathway cannot step back below phase 1', () => {
    render(<Harness initial={payloadWith(record({ kind: 'nonop', surgeryDate: undefined, phase: 1 }))} />);
    more();
    expect(screen.queryByTestId('step-back')).toBeNull();
  });

  it('pre-op moves on once the surgery date has passed, whatever the status; not before', () => {
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'planned_surgery' }))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Surgery done: start Recovery' }));
    expect(saved().phase).toBe(1);
    expect(saved().status).toBe('active');
    cleanup();
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'paused', surgeryDate: '2027-01-20' }))} />);
    expect(screen.queryByTestId('move-on')).toBeNull();
    expect(screen.getByTestId('goals-count')).toHaveTextContent('0 of 5 targets met.');
  });

  it('planned surgery stays selectable in pre-op', () => {
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'active', surgeryDate: '2027-01-20' }))} />);
    more();
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'planned_surgery' } });
    expect(saved().status).toBe('planned_surgery');
  });

  it('phase 4 has no Move on: it ends with the return-to-sport decision', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    expect(screen.queryByTestId('move-anyway')).toBeNull();
    expect(screen.getByTestId('open-clearance')).toHaveTextContent('Record decision');
  });

  it('leaving before clearance saves nothing until a reason; a changed reason adds no second event', () => {
    render(<Harness initial={payloadWith(record())} />);
    more();
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'discharged' } });
    expect(saved().status).toBe('active');
    fireEvent.change(screen.getByTestId('discharge-reason'), { target: { value: 'cost' } });
    expect(saved()).toMatchObject({ status: 'discharged', dischargeReason: 'cost' });
    const events = saved().events!.length;
    fireEvent.change(screen.getByTestId('discharge-reason'), { target: { value: 'moved' } });
    expect(saved()).toMatchObject({ status: 'discharged', dischargeReason: 'moved' });
    expect(saved().events!.length).toBe(events);
  });
});

describe('Timeline and milestones', () => {
  it('opens from the card, lists what happened and records a milestone with its date', () => {
    const calls: AssessmentPayloadV14[] = [];
    function Wrap() {
      const [p, setP] = useState(payloadWith(record({
        phase: 2, surgeryDate: '2026-05-12',
        events: [{ type: 'phase_confirmed', date: '2026-06-16', phase: 2 }],
      })));
      calls.push(p);
      return <ConditionCard payload={p} onChange={(u) => setP(u)} readOnly={false} today="2026-12-10" by="AK" />;
    }
    render(<Wrap />);
    fireEvent.click(screen.getByTestId('open-timeline'));
    const sheet = within(screen.getByTestId('timeline-sheet'));
    expect(sheet.getByTestId('timeline-list')).toHaveTextContent('Moved to phase 2');
    fireEvent.click(sheet.getByTestId('milestone-return_to_running'));
    fireEvent.change(sheet.getByLabelText('Milestone date'), { target: { value: '2026-07-14' } });
    expect(sheet.getByTestId('milestone-early')).toHaveTextContent('12 weeks');
    fireEvent.click(sheet.getByTestId('milestone-save'));
    expect(sheet.getByTestId('timeline-milestones')).toHaveTextContent('Return to running · 14/07/26');
    expect(calls.at(-1)!.pathway!.milestones).toEqual([{ kind: 'return_to_running', date: '2026-07-14' }]);
    expect(sheet.getByTestId('timeline-list')).toHaveTextContent('Return to running');
  });

  it('a read-only note shows the timeline but cannot record or remove a milestone', () => {
    render(<ConditionCard payload={payloadWith(record({ milestones: [{ kind: 'first_match', date: '2026-11-01' }] }))} onChange={() => {}} readOnly today="2026-12-10" by="AK" />);
    fireEvent.click(screen.getByTestId('open-timeline'));
    expect(screen.getByTestId('timeline-milestones')).toHaveTextContent('First match · 01/11/26');
    expect(screen.queryByTestId('milestone-first_match')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove First match' })).toBeNull();
  });
});

describe('ConditionCard due lines', () => {
  function Due({ followUpOn = null, readOnly = false, onSuggest }: { followUpOn?: string | null; readOnly?: boolean; onSuggest?: (s: { on: string; note: string }) => void }) {
    return (
      <ConditionCard payload={payloadWith(record())} onChange={() => {}} readOnly={readOnly} today="2026-12-10" by="AK" followUpOn={followUpOn} onSuggestFollowUp={onSuggest} />
    );
  }

  it('lists what is due and offers the soonest date as a follow-up, to be saved by the physio', () => {
    const got: { on: string; note: string }[] = [];
    render(<Due onSuggest={(s) => got.push(s)} />);
    const box = screen.getByTestId('condition-due');
    expect(within(box).getByText(/KOOS due \(6 months\) · 30 days overdue/)).toBeTruthy();
    expect(within(box).getByText(/Next: Testing · in 19 days/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('suggest-follow-up'));
    expect(got).toHaveLength(1);
    expect(got[0]!.on >= '2026-12-10').toBe(true);
    expect(got[0]!.note.startsWith('ACL rehab:')).toBe(true);
  });

  it('does not offer a later follow-up over one already set sooner; a signed note shows no due lines', () => {
    const { unmount } = render(<Due followUpOn="2026-12-10" onSuggest={() => {}} />);
    expect(screen.queryByTestId('suggest-follow-up')).toBeNull();
    expect(screen.getByText(/Follow-up already set/)).toBeTruthy();
    unmount();
    render(<Due readOnly onSuggest={() => {}} />);
    expect(screen.queryByTestId('condition-due')).toBeNull();
  });

  it('testing done on the open note moves "Testing due" on', () => {
    const p = payloadWith(record());
    p.objective.tests = [{ measureId: 'acl.hop.single', right: { trials: [100] }, left: { trials: [120] } }];
    render(<ConditionCard payload={p} onChange={() => {}} readOnly={false} today="2026-12-10" by="AK" />);
    expect(screen.getByText(/Next: Testing · in 28 days/)).toBeTruthy();
  });
});

describe('ConditionCard clearance', () => {
  /** Both reasons: the goals not met, and the time before the usual 9 months. */
  const giveReasons = () => {
    fireEvent.click(within(screen.getByTestId('clearance-reasons')).getByRole('button', { name: 'Surgeon agreed' }));
    fireEvent.click(within(screen.getByTestId('clearance-early')).getByRole('button', { name: 'Surgeon agreed' }));
  };

  it('shows the time since surgery and asks why when it is early, but not for participation', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    expect(screen.getByTestId('clearance-time')).toHaveTextContent('months since surgery');
    fireEvent.click(screen.getByTestId('clearance-cleared'));
    fireEvent.click(screen.getByTestId('clearance-level-participation'));
    expect(screen.queryByTestId('clearance-early')).toBeNull();
    fireEvent.click(screen.getByTestId('clearance-level-sport'));
    expect(screen.getByTestId('clearance-early')).toHaveTextContent('before the usual 9 months');
    fireEvent.click(within(screen.getByTestId('clearance-reasons')).getByRole('button', { name: 'Surgeon agreed' }));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Say why it is before the usual time');
    fireEvent.click(screen.getByRole('button', { name: 'Athlete knows the higher risk and chooses to return' }));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(saved().clearance!.early).toMatchObject({ floorMonths: 9, reasonCode: 'risk_explained' });
    expect(screen.getByTestId('clearance-line')).toHaveTextContent('before the usual 9');
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-not_yet'));
    expect(screen.queryByTestId('clearance-early')).toBeNull();
  });

  it('says so when no surgery date is recorded, and asks no time reason', () => {
    render(<Harness initial={payloadWith(record({ phase: 4, surgeryDate: undefined }))} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    expect(screen.getByTestId('clearance-time')).toHaveTextContent('Surgery date not recorded');
    fireEvent.click(screen.getByTestId('clearance-cleared'));
    fireEvent.click(screen.getByTestId('clearance-level-sport'));
    expect(screen.queryByTestId('clearance-early')).toBeNull();
  });

  it('phase 4: record "cleared with limits" and land in phase 5', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a decision');
    fireEvent.click(screen.getByTestId('clearance-cleared_with_limits'));
    fireEvent.click(screen.getByTestId('clearance-level-sport'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Say what the limits are');
    fireEvent.change(screen.getByLabelText('Limits'), { target: { value: 'no pivoting until 20 Jan' } });
    giveReasons();
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.queryByTestId('clearance-sheet')).toBeNull();
    const p = saved();
    expect(p).toMatchObject({ status: 'cleared', phase: 5, clearance: { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting until 20 Jan', by: 'AK' } });
    const line = screen.getByTestId('clearance-line');
    expect(line).toHaveTextContent('Return to sport: Cleared with limits · return to sport · limits: no pivoting until 20 Jan');
    expect(screen.getByTestId('open-clearance')).toHaveTextContent('Edit clearance');
    expect(screen.queryByTestId('step-back')).toBeNull();
  });

  const clear = () => {
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-cleared'));
    fireEvent.click(screen.getByTestId('clearance-level-performance'));
    fireEvent.click(screen.getByTestId('clearance-save'));
  };

  it('clearing with goals not met asks for a reason, and keeps it with the decision', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    clear();
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a reason');
    expect(saved()).toMatchObject({ status: 'active', phase: 4 });
    expect(screen.getByTestId('clearance-reasons')).toHaveTextContent('11 of 11 goals are not met');
    giveReasons();
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(saved()).toMatchObject({ status: 'cleared', phase: 5, clearance: { outcome: 'cleared', reasonCode: 'surgeon_agreed', goalsOpen: 11 } });
    expect(screen.getByTestId('clearance-line')).toHaveTextContent('11 goals not met (surgeon agreed)');
  });

  it('a clearance made by mistake can be undone, or changed to Not yet, in the same note', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    const before = saved();
    clear();
    giveReasons();
    fireEvent.click(screen.getByTestId('clearance-save'));
    fireEvent.click(screen.getByTestId('undo-clearance'));
    expect(saved()).toEqual(before);
    clear();
    giveReasons();
    fireEvent.click(screen.getByTestId('clearance-save'));
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-not_yet'));
    fireEvent.change(screen.getByLabelText('Next step'), { target: { value: 'Test hops first' } });
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(saved()).toMatchObject({ status: 'active', phase: 4, clearance: { outcome: 'not_yet', note: 'Test hops first' } });
    expect(saved().events!.some((e) => e.type === 'clearance')).toBe(false);
  });

  it('a clearance from an earlier note cannot be undone or turned into Not yet', () => {
    const at = '2026-12-01T09:00:00Z';
    const p = record({ phase: 5, status: 'cleared', clearance: { outcome: 'cleared', level: 'sport', date: '2026-12-01', by: 'AK', at },
      confirmations: [{ kind: 'clearance', phase: 4, toPhase: 5, gates: [], thresholdVersion: 'aclTemplate@1', by: 'AK', at }] });
    render(<Harness initial={payloadWith(p)} episode={[{ date: '2026-12-01', note: { id: 'n1', updatedAt: at, assessmentPayload: { pathway: p } } }]} />);
    expect(screen.queryByTestId('undo-clearance')).toBeNull();
    fireEvent.click(screen.getByTestId('open-clearance'));
    expect(screen.queryByTestId('clearance-not_yet')).toBeNull();
  });

  it('"not yet" needs a date or a next step and keeps phase 4; a read-only note shows the decision but no button', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-not_yet'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Say when to test again, or the next step');
    fireEvent.change(screen.getByLabelText('Next step'), { target: { value: 'Re-test hops on 20 Dec' } });
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(saved()).toMatchObject({ status: 'active', phase: 4, clearance: { outcome: 'not_yet' } });
    expect(screen.getByTestId('clearance-line')).toHaveTextContent('Not yet · Re-test hops on 20 Dec');
    cleanup();
    render(<Harness readOnly initial={payloadWith(record({ phase: 5, status: 'cleared', clearance: { outcome: 'cleared', level: 'sport', date: '2026-12-01', by: 'AK', at: '2026-12-01T09:00:00Z' } }))} />);
    expect(screen.getByTestId('clearance-line')).toHaveTextContent('Return to sport: Cleared · return to sport');
    expect(screen.queryByTestId('open-clearance')).toBeNull();
  });
});

describe('ConditionCard report link', () => {
  it('offers the phase report only when the page passes it (a completed note)', () => {
    let opened = 0;
    const { unmount } = render(<ConditionCard payload={payloadWith(record())} onChange={() => {}} readOnly today="2026-12-10" by="AK" onOpenReport={() => { opened += 1; }} />);
    fireEvent.click(screen.getByTestId('open-report'));
    expect(opened).toBe(1);
    unmount();
    render(<ConditionCard payload={payloadWith(record())} onChange={() => {}} readOnly={false} today="2026-12-10" by="AK" />);
    expect(screen.queryByTestId('open-report')).toBeNull();
  });
});

describe('ConditionCard re-injury', () => {
  const clearance = { outcome: 'cleared' as const, level: 'sport' as const, date: '2026-10-01', by: 'AK', at: '2026-10-01T09:00:00Z' };
  it('closes the clearance, restarts in the picked phase and keeps the old decision on the card', () => {
    render(<Harness initial={payloadWith(record({ phase: 5, status: 'cleared', clearance }))} />);
    more();
    fireEvent.click(screen.getByTestId('open-reinjury'));
    const sheet = within(screen.getByRole('dialog', { name: 'Record re-injury' }));
    fireEvent.change(sheet.getByLabelText('Date of the re-injury'), { target: { value: '2026-12-03' } });
    fireEvent.change(sheet.getByLabelText('What happened'), { target: { value: 'twisted on landing' } });
    fireEvent.click(sheet.getByRole('button', { name: 'No' }));
    fireEvent.click(sheet.getByTestId('reinjury-save'));
    expect(sheet.getByRole('alert')).toHaveTextContent('Pick the phase to start again from');
    fireEvent.click(sheet.getByRole('button', { name: '2 · Strength and control' }));
    fireEvent.click(sheet.getByTestId('reinjury-save'));
    expect(screen.queryByTestId('reinjury-sheet')).toBeNull();
    expect(saved()).toMatchObject({ status: 'active', phase: 2 });
    expect(saved().clearance).toBeUndefined();
    expect(screen.queryByTestId('clearance-line')).toBeNull();
    expect(screen.getByTestId('reinjury-line')).toHaveTextContent('Re-injury on 03/12/26, previously cleared 01/10/26');
    expect(screen.getByTestId('previous-clearance')).toHaveTextContent('Earlier decision: Cleared · return to sport · AK, 01/10/26 · closed 03/12/26');
  });
  it('new surgery starts a revision at pre-op and lists the earlier pathway', () => {
    render(<Harness initial={payloadWith(record({ phase: 5, status: 'cleared', clearance }))} />);
    more();
    fireEvent.click(screen.getByTestId('open-reinjury'));
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 're-tear' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(screen.getByTestId('reinjury-new-pathway')).toHaveTextContent('A new pathway starts for the right knee at pre-op');
    fireEvent.click(screen.getByTestId('reinjury-save'));
    expect(saved()).toMatchObject({ kind: 'revision', status: 'planned_surgery', phase: 0 });
    expect(screen.getByTestId('previous-pathway')).toHaveTextContent('Earlier pathway: Primary ACL reconstruction · Right knee');
  });
  it('is not offered on a signed note or before the first surgery', () => {
    const { unmount } = render(<Harness readOnly initial={payloadWith(record())} />);
    expect(screen.queryByTestId('open-reinjury')).toBeNull();
    unmount();
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'planned_surgery', surgeryDate: '2027-01-12' }))} />);
    expect(screen.queryByTestId('open-reinjury')).toBeNull();
  });
});

describe('Limits on the card', () => {
  const week2 = (over: Partial<PathwayRecord> = {}) => payloadWith(record({ phase: 1, surgeryDate: '2026-11-26', procedures: ['meniscus_repair'], ...over }));
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

  it('a common limit opens filled in, so its end can be changed, and shows beside its goal', () => {
    render(<Harness initial={week2()} />);
    click('+ Knee flexion up to 90°, to week 6');
    expect(screen.getByLabelText('Limit')).toHaveValue('Up to 90°');
    expect(screen.getByRole('button', { name: 'Week 6' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Root, radial and bucket-handle/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('save-limit'));
    expect(saved().limits).toMatchObject([{ kind: 'flexion', until: '2027-01-07', setBy: 'protocol', setOn: '2026-12-10' }]);
    expect(saved().events).toMatchObject([{ type: 'limit' }]);
    expect(screen.getByTestId('limit')).toHaveTextContent('Until 07/01/27, week 6 · Usual protocol, not confirmed');
    expect(screen.getByTestId('goal-limit-flexion')).toHaveTextContent('Knee flexion up to 90° until 07/01/27');
    expect(screen.queryByRole('button', { name: '+ Knee flexion up to 90°, to week 6' })).toBeNull();
    // Past the limit: said beside the result, which still counts.
    fireEvent.change(screen.getByLabelText('Knee flexion, injured leg'), { target: { value: '100' } });
    expect(screen.getByTestId('goal-past-limit-flexion')).toHaveTextContent('100° is past the limit: knee flexion up to 90°, until 07/01/27');
    expect(screen.getByTestId('goal-flexion')).toHaveAttribute('data-state', 'met');
    fireEvent.change(screen.getByLabelText('Knee flexion, injured leg'), { target: { value: '90' } });
    expect(screen.queryByTestId('goal-past-limit-flexion')).toBeNull();
    click('Surgeon confirmed: Knee flexion up to 90°');
    expect(screen.getByTestId('limit')).toHaveTextContent('Until 07/01/27, week 6 · Surgeon');
    expect(screen.queryByRole('button', { name: /^Surgeon confirmed/ })).toBeNull();
  });

  it('a new limit needs its words and an end, and can wait for the surgeon', () => {
    render(<Harness initial={week2()} />);
    fireEvent.click(screen.getByTestId('add-limit'));
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: 'Partial, two crutches' } });
    expect(screen.getByTestId('save-limit')).toBeDisabled();
    click('Surgeon review');
    fireEvent.click(screen.getByTestId('save-limit'));
    expect(screen.getByTestId('limit')).toHaveTextContent('Weight-bearing: partial, two crutches');
    expect(screen.getByTestId('limit')).toHaveTextContent('Until surgeon review · Surgeon');
    expect(screen.queryByTestId('add-limit-form')).toBeNull();
  });

  it('on its last day the limit asks; lifting can be put back at the same visit', () => {
    const limits = [{ id: 'a', kind: 'flexion' as const, text: 'Up to 90°', until: '2026-12-10', setBy: 'surgeon' as const, setOn: '2026-11-26' }];
    render(<Harness initial={week2({ limits })} />);
    expect(screen.getByTestId('limit')).toHaveTextContent('Ends today, week 2');
    expect(screen.queryByTestId('goal-limit-flexion')).toBeNull();
    click(/^Lift it/);
    expect(screen.getByTestId('limit-lifted')).toHaveTextContent('Lifted today: Knee flexion up to 90°.');
    click(/^Put back/);
    click(/^Extend 2 weeks/);
    expect(screen.getByTestId('limit')).toHaveTextContent('Until 24/12/26, week 4');
  });

  it('a signed note shows its limits and offers nothing', () => {
    render(<Harness readOnly initial={week2({ limits: [{ id: 'a', kind: 'other', text: 'No kneeling', setBy: 'clinic', setOn: '2026-12-01' }] })} />);
    expect(screen.getByTestId('limit')).toHaveTextContent('No kneeling');
    expect(within(screen.getByTestId('limits')).queryByRole('button')).toBeNull();
  });
});

describe('Return-to-sport targets on the card', () => {
  it('are one folded line before the last phase, and gone in it', () => {
    render(<Harness initial={payloadWith(record())} />);
    const box = screen.getByTestId('rts-targets');
    expect(box).toHaveTextContent('0 of 8 at target');
    expect(screen.queryByTestId('rts-quad')).toBeNull();
    fireEvent.click(within(box).getByRole('button'));
    expect(screen.getByTestId('rts-quad')).toHaveTextContent('ready to test');
    expect(screen.getByTestId('rts-fitness')).toHaveTextContent('in Return to sport');
    cleanup();
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    expect(screen.queryByTestId('rts-targets')).toBeNull();
  });
});

describe('Pace notes beside Move on', () => {
  const step = { kind: 'phase_change', phase: 2, toPhase: 3, at: '2026-12-04T05:00:00Z', by: 'AK', gates: [], thresholdVersion: 'aclTemplate@1' } as unknown as NonNullable<PathwayRecord['confirmations']>[number];
  const swollen = (id: string, date: string, sweepTest: string): EpisodeNote => ({ note: { id, updatedAt: `${date}T10:00:00Z`, assessmentPayload: { objective: { swellingIncision: { sweepTest } } } }, date });

  it('an early stage is said once moving on is on the table, and Move on still works', () => {
    // Week 8 after surgery, phase 2 goals open.
    render(<Harness initial={payloadWith(record({ phase: 2, surgeryDate: '2026-10-15' }))} />);
    expect(screen.queryByTestId('pace-note')).toBeNull();
    fireEvent.click(screen.getByTestId('move-anyway'));
    expect(screen.getByTestId('pace-note')).toHaveTextContent('Earlier than usual. Running and landing usually starts around week 13. This is week 8.');
    fireEvent.click(screen.getByRole('button', { name: 'Surgeon agreed' }));
    expect(saved().phase).toBe(3);
    expect(screen.queryByTestId('pace-note')).toBeNull();
  });

  it('a session note brings its own answers: a knee still sore the next morning', () => {
    const p = payloadWith(record({ surgeryDate: '2026-08-20', events: [{ type: 'phase_confirmed', date: '2026-12-04', phase: 3 }], confirmations: [step] }));
    const session = { ...emptySessionPayload('e1'), morningAfter: 'sore' as const };
    render(<ConditionCard place="session" payload={p} inherited={p.pathway} session={session} onChange={() => {}} readOnly={false} today="2026-12-10" by="AK" />);
    expect(screen.getByTestId('pace-note')).toHaveTextContent('The knee has stayed sore the next morning since moving to Running and landing 6 days ago.');
  });

  it('says nothing from week 10 on', () => {
    render(<Harness initial={payloadWith(record({ phase: 2, surgeryDate: '2026-10-01' }))} />);
    fireEvent.click(screen.getByTestId('move-anyway'));
    expect(screen.queryByTestId('pace-note')).toBeNull();
  });

  it('swelling up since the move is linked to it; never on a signed note', () => {
    const p = payloadWith(record({ surgeryDate: '2026-08-20', events: [{ type: 'phase_confirmed', date: '2026-12-04', phase: 3 }], confirmations: [step] }));
    p.objective.swellingIncision = { ...p.objective.swellingIncision, sweepTest: '2+' } as never;
    const episode = [swollen('a', '2026-12-04', 'Trace')];
    // The move was made in that note.
    episode[0]!.note.assessmentPayload!.pathway = p.pathway;
    render(<Harness initial={p} episode={episode} />);
    expect(screen.getByTestId('pace-note')).toHaveTextContent(/^Knee swelling has gone up since moving to Running and landing 6 days ago\. Hold the load, step back, or carry on\.$/);
    // Both reasons share one line.
    fireEvent.click(screen.getByTestId('move-anyway'));
    expect(screen.getAllByTestId('pace-note')).toHaveLength(1);
    expect(screen.getByTestId('pace-note')).toHaveTextContent(/carry on\. Earlier than usual\. Return to sport usually starts around week 39\. This is week 16\.$/);
    cleanup();
    render(<Harness initial={p} episode={episode} readOnly />);
    expect(screen.queryByTestId('pace-note')).toBeNull();
  });
});
