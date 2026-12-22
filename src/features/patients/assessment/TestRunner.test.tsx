// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { ObjectiveSection } from './ObjectiveSection';
import { AssessmentUndoProvider } from './AssessmentRefinements';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => {
  cleanup();
  setAclPathwayEnabled(false);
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

function Harness({ initial, readOnly = false }: { initial: AssessmentPayloadV14; readOnly?: boolean }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} today="2026-12-10" />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const out = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
const runner = () => within(screen.getByTestId('test-runner'));
const press = (digits: string) => {
  for (const d of digits) fireEvent.click(runner().getByRole('button', { name: d }));
};
const next = () => fireEvent.click(screen.getByTestId('runner-next'));
const openHop = () => {
  fireEvent.click(screen.getByTestId('battery-run-tests'));
  fireEvent.click(screen.getByTestId('runner-rail-acl.hop.single'));
};

describe('Test runner entry points', () => {
  it('the button opens the runner for the phase battery; the fatigued button only exists where a phase re-tests fatigued', () => {
    const { unmount } = render(<Harness initial={aclPayload(3)} />);
    expect(screen.queryByTestId('battery-run-fatigued')).toBeNull();
    fireEvent.click(screen.getByTestId('battery-run-tests'));
    expect(screen.getByRole('dialog', { name: 'Test runner' })).toBeInTheDocument();
    unmount();

    render(<Harness initial={aclPayload(4)} />);
    expect(screen.getByTestId('battery-run-fatigued')).toBeInTheDocument();
  });

  it('a read-only note has no runner button', () => {
    render(<Harness initial={aclPayload(3)} readOnly />);
    expect(screen.queryByTestId('battery-run-tests')).toBeNull();
  });

  it('a linked test (strength) points to its card instead of taking numbers', () => {
    render(<Harness initial={aclPayload(3)} />);
    fireEvent.click(screen.getByTestId('battery-run-tests'));
    fireEvent.click(screen.getByTestId('runner-rail-strength.quad'));
    expect(screen.getByTestId('runner-elsewhere')).toHaveTextContent('Record this on the Strength card');
    fireEvent.click(screen.getByTestId('runner-open-elsewhere'));
    expect(screen.queryByTestId('test-runner')).toBeNull();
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

    fireEvent.click(runner().getAllByRole('button', { name: '← Back to the form' })[0]!);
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
    fireEvent.click(screen.getByTestId('battery-run-tests'));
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
    fireEvent.click(screen.getByTestId('battery-run-tests'));
    fireEvent.click(screen.getByTestId('runner-rail-endurance.calfraise'));
    expect(screen.getByTestId('runner-keypad')).toBeInTheDocument();
    expect(screen.queryByTestId('runner-nojump')).toBeNull();
  });

  it('a physical keyboard types into the keypad, and Escape goes back to the form', () => {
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
