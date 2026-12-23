// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { ConditionCard } from './ConditionCard';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => { cleanup(); window.localStorage.clear(); });

function record(over: Partial<PathwayRecord> = {}): PathwayRecord {
  return {
    kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', graft: 'hamstring', surgeon: 'Dr Iyer',
    surgeryDate: '2026-05-12', attachedAt: '2026-12-01T00:00:00Z', milestones: [], events: [], ...over,
  };
}
/** Most tests are inside a phase check (the only place a phase moves forward); pass `check = false` for one outside it. */
function payloadWith(p?: PathwayRecord, check = true): AssessmentPayloadV14 {
  const x = emptyPayloadV14();
  if (p) {
    x.pathway = p;
    if (check) x.phaseCheck = { phase: p.phase, startedOn: '2026-12-10', by: 'AK' };
  }
  return x;
}

function Harness({ initial, readOnly = false }: { initial: AssessmentPayloadV14; readOnly?: boolean }) {
  const [payload, setPayload] = useState(initial);
  return (
    <>
      <ConditionCard payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} today="2026-12-10" by="AK" />
      <pre data-testid="pathway-json">{JSON.stringify(payload.pathway ?? null)}</pre>
    </>
  );
}
const saved = () => JSON.parse(screen.getByTestId('pathway-json').textContent!) as PathwayRecord;

describe('ConditionCard phase check', () => {
  it('outside a check there is no way to move forward, count a gate or proceed; step back stays', () => {
    render(<Harness initial={payloadWith(record(), false)} />);
    expect(screen.getByTestId('start-phase-check')).toBeTruthy();
    expect(screen.queryByTestId('advance-phase')).toBeNull();
    expect(screen.queryByTestId('tick-gate')).toBeNull();
    expect(screen.queryByTestId('phase-check-banner')).toBeNull();
    expect(screen.getByTestId('step-back')).toBeTruthy();
  });
  it('starting one marks carried sections Still the same, shows the banner and unlocks the actions', () => {
    const p = payloadWith(record(), false);
    p.chiefComplaintCarried = { from: '2026-11-20', confirmed: false };
    p.historyCarried = { from: '2026-11-20', confirmed: false };
    let seen: AssessmentPayloadV14 = p;
    let started = 0;
    function H() {
      const [x, setX] = useState(p);
      seen = x;
      return <ConditionCard payload={x} onChange={(u) => setX(u)} readOnly={false} today="2026-12-10" by="AK" onPhaseCheckStarted={() => { started += 1; }} />;
    }
    render(<H />);
    fireEvent.click(screen.getByTestId('start-phase-check'));
    expect(started).toBe(1);
    expect(seen.phaseCheck).toMatchObject({ phase: 3, startedOn: '2026-12-10', by: 'AK' });
    expect(seen.chiefComplaintCarried?.confirmed).toBe(true);
    expect(seen.historyCarried?.confirmed).toBe(true);
    expect(screen.queryByTestId('start-phase-check')).toBeNull();
    expect(screen.getByTestId('phase-check-banner').textContent).toContain('started at phase 3 on 10/12/26');
    expect(screen.getByTestId('tick-gate')).toBeTruthy();
  });
  it('Cancel check undoes a mistaken start', () => {
    const p = payloadWith(record(), false);
    p.chiefComplaintCarried = { from: '2026-11-20', confirmed: false };
    let seen: AssessmentPayloadV14 = p;
    function H() {
      const [x, setX] = useState(p);
      seen = x;
      return <ConditionCard payload={x} onChange={(u) => setX(u)} readOnly={false} today="2026-12-10" by="AK" />;
    }
    render(<H />);
    fireEvent.click(screen.getByTestId('start-phase-check'));
    fireEvent.click(screen.getByTestId('cancel-phase-check'));
    expect(seen.phaseCheck).toBeUndefined();
    expect(seen.chiefComplaintCarried?.confirmed).toBe(false);
    expect(screen.getByTestId('start-phase-check')).toBeTruthy();
  });
  it('is not offered for a read-only note, in Prevention, or after leaving', () => {
    render(<Harness initial={payloadWith(record(), false)} readOnly />);
    expect(screen.queryByTestId('start-phase-check')).toBeNull();
    cleanup();
    render(<Harness initial={payloadWith(record({ phase: 5 }), false)} />);
    expect(screen.queryByTestId('start-phase-check')).toBeNull();
    cleanup();
    render(<Harness initial={payloadWith(record({ status: 'discharged', dischargeReason: 'moved' }), false)} />);
    expect(screen.queryByTestId('start-phase-check')).toBeNull();
  });
});

describe('ConditionCard joined mid-rehab', () => {
  it('marks earlier phases as not seen here and explains the missing baseline', () => {
    render(<Harness initial={payloadWith(record({ events: [{ type: 'joined', date: '2026-12-01', phase: 3, note: 'Joined mid-rehab' }] }))} />);
    expect(screen.getByTestId('phase-step-1').textContent).toContain('not seen here');
    expect(screen.getByTestId('phase-step-2').textContent).toContain('not seen here');
    expect(screen.getByTestId('condition-joined').textContent).toContain('Joined at phase 3 on 01/12/26');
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
    render(<Harness initial={payloadWith(record())} />);
    expect(screen.queryByTestId('condition-joined')).toBeNull();
    expect(screen.getByTestId('phase-step-2').textContent).not.toContain('not seen here');
  });
});

describe('ConditionCard', () => {
  it('renders nothing without a pathway or with the beta switch off', () => {
    render(<Harness initial={payloadWith()} />);
    expect(screen.queryByTestId('condition-card')).toBeNull();
    cleanup();
    setAclPathwayEnabled(false);
    render(<Harness initial={payloadWith(record())} />);
    expect(screen.queryByTestId('condition-card')).toBeNull();
  });

  it('shows the condition, weeks since surgery, the stepper and the phase summary', () => {
    render(<Harness initial={payloadWith(record())} />);
    const card = screen.getByTestId('condition-card');
    expect(card.textContent).toContain('Primary ACL reconstruction · Right knee');
    expect(card.textContent).toContain('hamstring graft');
    expect(card.textContent).toContain('30 wk');
    expect(screen.getAllByRole('listitem').length).toBe(6);
    expect(screen.getByTestId('phase-step-3').getAttribute('aria-current')).toBe('step');
    expect(screen.getByTestId('phase-step-2').textContent).toContain('✓');
    expect(screen.getByTestId('condition-summary').textContent).toContain('Phase 3: 0 of 3 gates met');
  });

  it('a non-operative pathway has no pre-op step', () => {
    render(<Harness initial={payloadWith(record({ kind: 'nonop', surgeryDate: undefined, phase: 1 }))} />);
    expect(screen.queryByTestId('phase-step-0')).toBeNull();
  });

  it('step back asks why, then moves a phase back and saves the snapshot', () => {
    render(<Harness initial={payloadWith(record())} />);
    fireEvent.click(screen.getByTestId('step-back'));
    fireEvent.click(screen.getByTestId('override-confirm'));
    expect(screen.getByRole('alert').textContent).toBe('Pick a reason');
    expect(saved().phase).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'Effusion flare' }));
    fireEvent.click(screen.getByTestId('override-confirm'));
    const p = saved();
    expect(p.phase).toBe(2);
    expect(p.confirmations![0]).toMatchObject({ kind: 'step_back', reasonCode: 'effusion_flare', by: 'AK' });
    expect(p.events!.at(-1)).toMatchObject({ type: 'step_back' });
    expect(screen.queryByTestId('override-panel')).toBeNull();
  });

  it('"Other" needs a note', () => {
    render(<Harness initial={payloadWith(record())} />);
    fireEvent.click(screen.getByTestId('step-back'));
    fireEvent.click(screen.getByRole('button', { name: 'Other (say why)' }));
    fireEvent.click(screen.getByTestId('override-confirm'));
    expect(screen.getByRole('alert').textContent).toBe('Say why in a few words');
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'New pain on stairs' } });
    fireEvent.click(screen.getByTestId('override-confirm'));
    expect(saved().phase).toBe(2);
  });

  it('counts a gate by hand with a reason', () => {
    render(<Harness initial={payloadWith(record())} />);
    fireEvent.change(screen.getByTestId('tick-gate'), { target: { value: 'landing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fair landing accepted' }));
    fireEvent.click(screen.getByTestId('override-confirm'));
    expect(saved().confirmations![0]).toMatchObject({ kind: 'manual_tick', gateId: 'landing' });
    expect(screen.getByTestId('condition-summary').textContent).toContain('1 of 3 gates met');
  });

  it('proceed anyway is offered only while a hurdle is paused, and is remembered', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    fireEvent.click(screen.getByTestId('proceed-anyway'));
    fireEvent.click(screen.getByRole('button', { name: 'Surgeon agreed' }));
    fireEvent.click(screen.getByTestId('override-confirm'));
    expect(saved().confirmations![0]).toMatchObject({ kind: 'proceed_anyway' });
    expect(screen.queryByTestId('proceed-anyway')).toBeNull();
  });

  it('the status can be changed; leaving before clearance asks why', () => {
    render(<Harness initial={payloadWith(record())} />);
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
    expect(screen.queryByTestId('step-back')).toBeNull();
    expect((screen.getByTestId('pathway-status') as HTMLSelectElement).disabled).toBe(true);
  });

  it('a non-operative pathway cannot step back below phase 1', () => {
    render(<Harness initial={payloadWith(record({ kind: 'nonop', surgeryDate: undefined, phase: 1 }))} />);
    expect(screen.queryByTestId('step-back')).toBeNull();
  });

  it('pre-op moves on once the surgery date has passed, whatever the status; not before', () => {
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'planned_surgery' }))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Surgery done: move to phase 1' }));
    expect(saved().phase).toBe(1);
    // One move per check, and nothing left to cancel once a phase was confirmed.
    expect(screen.getByTestId('phase-check-banner').textContent).toContain('Now in phase 1; one phase move per check.');
    expect(screen.queryByTestId('cancel-phase-check')).toBeNull();
    cleanup();
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'paused', surgeryDate: '2027-01-20' }))} />);
    expect(screen.queryByTestId('advance-phase')).toBeNull();
  });

  it('planned surgery stays selectable in pre-op', () => {
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'active', surgeryDate: '2027-01-20' }))} />);
    fireEvent.change(screen.getByTestId('pathway-status'), { target: { value: 'planned_surgery' } });
    expect(saved().status).toBe('planned_surgery');
  });

  it('phase 4 never moves on with a plain phase change (clearance comes later)', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }))} />);
    expect(screen.queryByTestId('advance-phase')).toBeNull();
  });

  it('leaving before clearance saves nothing until a reason; a changed reason adds no second event', () => {
    render(<Harness initial={payloadWith(record())} />);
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
      <ConditionCard payload={payloadWith(record(), false)} onChange={() => {}} readOnly={readOnly} today="2026-12-10" by="AK" followUpOn={followUpOn} onSuggestFollowUp={onSuggest} />
    );
  }

  it('lists what is due and offers the soonest date as a follow-up, to be saved by the physio', () => {
    const got: { on: string; note: string }[] = [];
    render(<Due onSuggest={(s) => got.push(s)} />);
    const box = screen.getByTestId('condition-due');
    expect(within(box).getByText(/KOOS due \(6 months\) · 30 days overdue/)).toBeTruthy();
    expect(within(box).getByText(/Next: Phase check · in 19 days/)).toBeTruthy();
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

  it('a phase check started on the open note clears "Phase check due"', () => {
    const p = payloadWith(record(), true);
    render(<ConditionCard payload={p} onChange={() => {}} readOnly={false} today="2026-12-10" by="AK" />);
    expect(screen.queryByText(/Phase check due/)).toBeNull();
    expect(screen.getByText(/Next: Phase check · in 28 days/)).toBeTruthy();
  });
});

describe('ConditionCard clearance', () => {
  it('phase 4: outside a phase check there is no decision button; inside one, record "cleared with limits" and land in phase 5', () => {
    const { unmount } = render(<Harness initial={payloadWith(record({ phase: 4 }), false)} />);
    expect(screen.queryByTestId('open-clearance')).toBeNull();
    unmount();
    render(<Harness initial={payloadWith(record({ phase: 4 }), true)} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a decision');
    fireEvent.click(screen.getByTestId('clearance-cleared_with_limits'));
    fireEvent.click(screen.getByTestId('clearance-level-sport'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Say what the limits are');
    fireEvent.change(screen.getByLabelText('Limits'), { target: { value: 'no pivoting until 20 Jan' } });
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.queryByTestId('clearance-sheet')).toBeNull();
    const p = saved();
    expect(p).toMatchObject({ status: 'cleared', phase: 5, clearance: { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting until 20 Jan', by: 'AK' } });
    const line = screen.getByTestId('clearance-line');
    expect(line).toHaveTextContent('Return to sport: Cleared with limits · return to sport · limits: no pivoting until 20 Jan');
    expect(screen.getByTestId('open-clearance')).toHaveTextContent('Edit clearance');
    expect(screen.queryByTestId('step-back')).toBeNull();
  });

  it('"not yet" needs the next step and keeps phase 4; a read-only note shows the decision but no button', () => {
    render(<Harness initial={payloadWith(record({ phase: 4 }), true)} />);
    fireEvent.click(screen.getByTestId('open-clearance'));
    fireEvent.click(screen.getByTestId('clearance-not_yet'));
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Note the next step and test date');
    fireEvent.change(screen.getByLabelText('Next step'), { target: { value: 'Re-test hops on 20 Dec' } });
    fireEvent.click(screen.getByTestId('clearance-save'));
    expect(saved()).toMatchObject({ status: 'active', phase: 4, clearance: { outcome: 'not_yet' } });
    cleanup();
    render(<Harness readOnly initial={payloadWith(record({ phase: 5, status: 'cleared', clearance: { outcome: 'cleared', level: 'sport', date: '2026-12-01', by: 'AK', at: '2026-12-01T09:00:00Z' } }), false)} />);
    expect(screen.getByTestId('clearance-line')).toHaveTextContent('Return to sport: Cleared · return to sport');
    expect(screen.queryByTestId('open-clearance')).toBeNull();
  });
});

describe('ConditionCard report link', () => {
  it('offers the phase report only when the page passes it (a completed note)', () => {
    let opened = 0;
    const { unmount } = render(<ConditionCard payload={payloadWith(record(), false)} onChange={() => {}} readOnly today="2026-12-10" by="AK" onOpenReport={() => { opened += 1; }} />);
    fireEvent.click(screen.getByTestId('open-report'));
    expect(opened).toBe(1);
    unmount();
    render(<ConditionCard payload={payloadWith(record(), false)} onChange={() => {}} readOnly={false} today="2026-12-10" by="AK" />);
    expect(screen.queryByTestId('open-report')).toBeNull();
  });
});

describe('ConditionCard re-injury', () => {
  const clearance = { outcome: 'cleared' as const, level: 'sport' as const, date: '2026-10-01', by: 'AK', at: '2026-10-01T09:00:00Z' };
  it('closes the clearance, restarts in the picked phase and keeps the old decision on the card', () => {
    render(<Harness initial={payloadWith(record({ phase: 5, status: 'cleared', clearance }), false)} />);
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
    render(<Harness initial={payloadWith(record({ phase: 5, status: 'cleared', clearance }), false)} />);
    fireEvent.click(screen.getByTestId('open-reinjury'));
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 're-tear' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(screen.getByTestId('reinjury-new-pathway')).toHaveTextContent('A new pathway starts for the right knee at pre-op');
    fireEvent.click(screen.getByTestId('reinjury-save'));
    expect(saved()).toMatchObject({ kind: 'revision', status: 'planned_surgery', phase: 0 });
    expect(screen.getByTestId('previous-pathway')).toHaveTextContent('Earlier pathway: Primary ACL reconstruction · Right knee');
  });
  it('is not offered on a signed note or before the first surgery', () => {
    const { unmount } = render(<Harness readOnly initial={payloadWith(record(), false)} />);
    expect(screen.queryByTestId('open-reinjury')).toBeNull();
    unmount();
    render(<Harness initial={payloadWith(record({ phase: 0, status: 'planned_surgery', surgeryDate: '2027-01-12' }), false)} />);
    expect(screen.queryByTestId('open-reinjury')).toBeNull();
  });
});
