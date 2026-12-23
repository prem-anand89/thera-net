// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EpisodeNote } from '@/domain/sports/episode';
import { ConditionCard } from './ConditionCard';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function aclPayload(phase: 0 | 1 | 2 | 3 | 4 | 5 = 3): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.pathway = {
    kind: 'aclr', status: 'active', side: 'R', phase, templateVersion: 'aclTemplate@1',
    surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z',
  };
  return p;
}

function Harness({ initial, episode }: { initial: AssessmentPayloadV14; episode?: EpisodeNote[] }) {
  const [payload, setPayload] = useState(initial);
  return (
    <>
      <ConditionCard payload={payload} onChange={(u) => setPayload(u)} readOnly={false} episode={episode} today="2026-12-10" by="AK" />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </>
  );
}
const out = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
const runner = () => within(screen.getByTestId('test-runner'));
const press = (digits: string) => {
  for (const d of digits) fireEvent.click(runner().getByRole('button', { name: d }));
};
const next = () => fireEvent.click(screen.getByTestId('runner-next'));
const openHop = () => {
  fireEvent.click(screen.getByTestId('open-test-day'));
  fireEvent.click(screen.getByTestId('runner-rail-acl.hop.single'));
};

describe('Test day', () => {
  it('lists what is left for the phase, and Test on a goal opens that test', () => {
    render(<Harness initial={aclPayload(3)} />);
    expect(screen.getByTestId('open-test-day')).toHaveTextContent('Start test day (7 left)');
    fireEvent.click(screen.getByTestId('goal-test-hops'));
    expect(screen.getByRole('dialog', { name: 'Test day' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Single hop for distance' })).toBeInTheDocument();
  });

  it('strength is typed here and saved on the Strength card, starting from last time\'s tool and unit', () => {
    const episode: EpisodeNote[] = [{ date: '2026-11-10', note: { id: 'n1', updatedAt: '2026-11-10T09:00:00Z', assessmentPayload: { objective: { strength: [
      { region: 'Knee', muscle: 'Quadriceps', side: 'R', peak: 20, unit: 'kg', tool: 'isokinetic' }, { region: 'Knee', muscle: 'Quadriceps', side: 'L', peak: 40, unit: 'kg', tool: 'isokinetic' },
    ] } } } }];
    render(<Harness initial={aclPayload(3)} episode={episode} />);
    fireEvent.click(screen.getByTestId('open-test-day'));
    expect(screen.getByRole('button', { name: 'Isokinetic' })).toHaveAttribute('aria-pressed', 'true');
    press('41'); next();
    press('30'); next();
    expect(out().objective.tests).toBeUndefined();
    expect(out().objective.strength).toEqual([
      expect.objectContaining({ muscle: 'Quadriceps', side: 'L', trials: [41], unit: 'kg', tool: 'isokinetic' }),
      expect.objectContaining({ muscle: 'Quadriceps', side: 'R', trials: [30], unit: 'kg', tool: 'isokinetic' }),
    ]);
    // Leaving and coming back continues where it stopped.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('open-test-day')).toHaveTextContent('Continue test day');
    expect(screen.getByTestId('goal-test-quad')).toHaveTextContent('Continue');
    fireEvent.click(screen.getByTestId('open-test-day'));
    expect(screen.getByTestId('runner-resumed')).toHaveTextContent('2 of 6 trials are saved');
    expect(runner().getByTestId('runner-leg-L')).toHaveTextContent('trial 2');
  });

  it('how the athlete was tired is asked once, for every fatigued test', () => {
    render(<Harness initial={aclPayload(4)} />);
    fireEvent.click(screen.getByTestId('goal-test-fatigued_hops'));
    fireEvent.click(within(screen.getByTestId('runner-fatigue-ask')).getByRole('button', { name: '2-minute block' }));
    fireEvent.click(screen.getByTestId('runner-start'));
    press('150'); next();
    expect(out().objective.tests![0]).toMatchObject({ measureId: 'acl.hop.single', fatigued: true, fatigueProtocol: 'two_min_block' });
    fireEvent.click(screen.getByTestId('runner-rail-acl.hop.triple-fatigued'));
    expect(screen.queryByTestId('runner-fatigue-ask')).toBeNull();
  });

  it('ends on the results, where the phase can be moved on', () => {
    render(<Harness initial={aclPayload(3)} />);
    fireEvent.click(screen.getByTestId('open-test-day'));
    fireEvent.click(screen.getByTestId('runner-rail-results'));
    const results = within(screen.getByTestId('runner-results'));
    expect(results.getAllByRole('listitem')).toHaveLength(9);
    fireEvent.click(results.getByTestId('move-anyway'));
    fireEvent.click(results.getByRole('button', { name: 'No device to test with' }));
    expect(out().pathway!.phase).toBe(4);
    expect(within(screen.getByTestId('runner-results')).getByTestId('moved-line')).toHaveTextContent('Moved on to Return to sport');
  });
});

describe('Running a hop test', () => {
  it('goes uninvolved leg first, a faulted trial keeps its slot, Back overwrites, and the row is saved with the note', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    expect(screen.getByTestId('runner-practice')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('runner-start'));

    // Right is involved, so left goes first.
    expect(runner().getByTestId('runner-leg-L')).toHaveTextContent('trial 1');
    press('150'); next();
    expect(runner().getByTestId('runner-leg-R')).toHaveTextContent('trial 1');
    press('130'); next();
    expect(runner().getByTestId('runner-leg-L')).toHaveTextContent('trial 2');
    fireEvent.click(screen.getByTestId('runner-nojump'));

    // Back to the faulted trial and replace it: one trial, not two.
    fireEvent.click(screen.getByTestId('runner-back'));
    expect(runner().getByTestId('runner-leg-L')).toHaveTextContent('trial 2');
    press('160'); next();

    fireEvent.click(runner().getByRole('button', { name: '← Back to the note' }));
    expect(screen.queryByTestId('test-runner')).toBeNull();
    const row = out().objective.tests!.find((r) => r.measureId === 'acl.hop.single')!;
    expect(row.left).toEqual({ trials: [150, 160] });
    expect(row.right).toEqual({ trials: [130] });
  });

  it('a faulted trial is stored in its slot', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    press('150'); next();
    press('130'); next();
    fireEvent.click(screen.getByTestId('runner-nojump'));
    press('140'); next(); // R2
    press('155'); next(); // L3
    const row = out().objective.tests!.find((r) => r.measureId === 'acl.hop.single')!;
    expect(row.left?.slots).toEqual([150, 'nojump', 155]);
    expect(row.left?.trials).toEqual([150, 155]);
  });

  it('shows the injured-versus-healthy percentage as the trials come in', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    press('200'); next();
    press('180'); next();
    expect(screen.getByTestId('runner-lsi')).toHaveTextContent('90%');
  });

  it('records landing per leg and then pain at the end of a test', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    for (let i = 0; i < 3; i++) { press('150'); next(); press('140'); next(); }
    expect(screen.getByTestId('runner-landing')).toHaveTextContent('left leg');
    fireEvent.click(runner().getByRole('button', { name: 'Good' }));
    fireEvent.click(screen.getByTestId('runner-landing-next'));
    expect(screen.getByTestId('runner-landing')).toHaveTextContent('right leg');
    fireEvent.click(runner().getByRole('button', { name: 'Fair' }));
    fireEvent.click(runner().getByRole('button', { name: 'Knee collapse' }));
    fireEvent.click(screen.getByTestId('runner-landing-next'));
    fireEvent.click(runner().getByRole('button', { name: '2' }));
    expect(screen.getByTestId('runner-done')).toBeInTheDocument();

    const row = out().objective.tests!.find((r) => r.measureId === 'acl.hop.single')!;
    expect(row.landing).toEqual({ L: { quality: 'good' }, R: { quality: 'fair', faults: ['knee_collapse'] } });
    expect(row.pain).toBe(2);
    expect(row.left?.trials).toEqual([150, 150, 150]);
  });
});

describe('Runner extras', () => {
  it('a held test shows a stopwatch', () => {
    render(<Harness initial={aclPayload(2)} />);
    fireEvent.click(screen.getByTestId('open-test-day'));
    fireEvent.click(screen.getByTestId('runner-rail-endurance.sidebridge'));
    expect(screen.getByTestId('runner-timer')).toHaveTextContent('Stopwatch');
  });

  it('the keypad never overlaps what is typed: Next with nothing typed stores nothing', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    next();
    expect(out().objective.tests).toBeUndefined();
    expect(runner().getByTestId('runner-leg-L')).toHaveTextContent('trial 1');
  });

  it('Save & next test keeps a number typed but not yet entered', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    press('152');
    fireEvent.click(screen.getByTestId('runner-save-next'));
    const row = out().objective.tests!.find((r) => r.measureId === 'acl.hop.single')!;
    expect(row.left).toEqual({ trials: [152] });
  });

  it('No jump is offered on distance hops only', () => {
    render(<Harness initial={aclPayload(2)} />);
    fireEvent.click(screen.getByTestId('open-test-day'));
    fireEvent.click(screen.getByTestId('runner-rail-endurance.calfraise'));
    expect(screen.getByTestId('runner-keypad')).toBeInTheDocument();
    expect(screen.queryByTestId('runner-nojump')).toBeNull();
  });

  it('a physical keyboard types into the keypad, and Escape goes back to the note', () => {
    render(<Harness initial={aclPayload(3)} />);
    openHop();
    fireEvent.click(screen.getByTestId('runner-start'));
    for (const k of ['1', '4', '5', 'Enter']) fireEvent.keyDown(window, { key: k });
    expect(out().objective.tests!.find((r) => r.measureId === 'acl.hop.single')!.left).toEqual({ trials: [145] });
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('test-runner')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });
});
