// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { readMeasure } from '@/domain/sports/readMeasure';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ObjectiveSection } from './ObjectiveSection';

beforeEach(() => setAclPathwayEnabled(true));
afterEach(() => {
  cleanup();
  setAclPathwayEnabled(false);
  window.localStorage.clear();
});

function aclPayload(phase: 0 | 1 | 2 | 3 | 4 | 5 = 3, extra: Record<string, unknown> = {}): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.pathway = {
    kind: 'aclr', status: 'active', side: 'R', phase, templateVersion: 'aclTemplate@1',
    surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z', ...extra,
  };
  return p;
}

function Harness({ initial }: { initial: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} today="2026-12-10" />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const out = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
const type = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('trial slots', () => {
  it('keeps a "No jump" slot in place and reads only the valid trials', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single hop for distance/);
    type('Single hop for distance Right trial 1', '150');
    fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance Right trial 2 no jump' }));
    type('Single hop for distance Right trial 3', '160');
    const right = out().objective.tests![0]!.right!;
    expect(right.trials).toEqual([150, 160]);
    expect(right.slots).toEqual([150, 'nojump', 160]);
    // Trial 3 did not slide into slot 2.
    expect(screen.getByLabelText('Single hop for distance Right trial 3')).toHaveValue(160);
    expect(screen.getByLabelText('Single hop for distance Right trial 2')).toBeDisabled();
    expect(screen.getByTestId('mean-R')).toHaveTextContent('mean 155 · peak 160 cm');
    // Un-faulting frees the slot again.
    fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance Right trial 2 no jump' }));
    expect(screen.getByLabelText('Single hop for distance Right trial 2')).toHaveValue(null);
    expect(out().objective.tests![0]!.right!.slots).toEqual([150, null, 160]);
  });

  it('an empty middle slot stays empty and two trials give a valid mean', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single hop for distance/);
    type('Single hop for distance Right trial 1', '140');
    type('Single hop for distance Right trial 3', '150');
    expect(out().objective.tests![0]!.right).toEqual({ trials: [140, 150], slots: [140, null, 150] });
    expect(screen.getByLabelText('Single hop for distance Right trial 3')).toHaveValue(150);
  });

  it('a leg with only a "No jump" slot keeps it (not reset by the stored empty trials)', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single hop for distance/);
    fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance Right trial 1 no jump' }));
    expect(screen.getByLabelText('Single hop for distance Right trial 1')).toBeDisabled();
  });

  it('plain trials store no slots', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single hop for distance/);
    type('Single hop for distance Right trial 1', '140');
    type('Single hop for distance Right trial 2', '150');
    expect(out().objective.tests![0]!.right).toEqual({ trials: [140, 150] });
  });

  it('offers the "to 7/10 fatigue" protocol', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single hop for distance/);
    type('Single hop for distance Right trial 1', '140');
    fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance fatigued' }));
    fireEvent.click(screen.getByRole('button', { name: 'To 7/10 fatigue' }));
    expect(out().objective.tests![0]!.fatigueProtocol).toBe('to_7_10_fatigue');
  });
});

describe('strength LSI on the best trial', () => {
  it('the linked strength line compares peaks, like the Strength card', () => {
    const p = aclPayload(3);
    p.objective.strength = [
      { muscle: 'Quadriceps', region: 'Knee', side: 'R', trials: [200, 250, 300], unit: 'N', position: 'seated 90' },
      { muscle: 'Quadriceps', region: 'Knee', side: 'L', trials: [300, 300, 300], unit: 'N', position: 'seated 90' },
    ] as never;
    render(<Harness initial={p} />);
    expect(screen.getByTestId('linked-strength.quad')).toHaveTextContent('LSI 100%'); // mean 250 / 300 would be 83.3
  });
});

describe('SEBT row', () => {
  it('shows one best-reach box per direction per leg, and an old multi-trial row displays its best', () => {
    const p = aclPayload();
    p.objective.tests = [{
      measureId: 'balance.sebt', unit: 'cm',
      right: { directions: { ant: [60, 66, 64], pm: [90], pl: [80, 84] } },
    }] as never;
    render(<Harness initial={p} />);
    expect(screen.getAllByLabelText(/Star excursion balance \(SEBT\) (Right|Left) .* best reach/)).toHaveLength(6);
    expect(screen.getByLabelText('Star excursion balance (SEBT) Right Anterior best reach')).toHaveValue(66);
    expect(screen.getByLabelText('Star excursion balance (SEBT) Right Posterolateral best reach')).toHaveValue(84);
    expect(screen.getByTestId('sebt-composite-R')).toHaveTextContent('composite 240 cm');
    type('Star excursion balance (SEBT) Right Posteromedial best reach', '92');
    expect(out().objective.tests![0]!.right!.directions).toEqual({ ant: [66], pm: [92], pl: [84] });
    expect(out().objective.tests![0]!.right!.directionSlots).toBeUndefined();
  });
  it('records three directions per leg, shows composite, leg length percent and the anterior note', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Star excursion balance \(SEBT\)/);
    const t = (side: string, dir: string, _n: number, v: string) =>
      type(`Star excursion balance (SEBT) ${side} ${dir} best reach`, v);
    t('Right', 'Anterior', 1, '66'); t('Right', 'Posteromedial', 1, '90'); t('Right', 'Posterolateral', 1, '84');
    t('Left', 'Anterior', 1, '60'); t('Left', 'Posteromedial', 1, '95'); t('Left', 'Posterolateral', 1, '85');
    expect(screen.getByTestId('sebt-composite-R')).toHaveTextContent('composite 240 cm');
    expect(screen.getByTestId('sebt-composite-L')).toHaveTextContent('composite 240 cm');
    expect(screen.getByTestId('sebt-anterior-diff')).toHaveTextContent('right minus left: 6 cm');
    expect(screen.getByTestId('sebt-anterior-note')).toHaveTextContent('more than 4 cm');
    type('Star excursion balance (SEBT) leg length', '80');
    expect(screen.getByTestId('sebt-composite-R')).toHaveTextContent('100% of leg length');
    expect(screen.getByTestId('lsi-line')).toHaveTextContent('LSI 100%');
    const row = out().objective.tests![0]!;
    expect(row.right!.directions).toEqual({ ant: [66], pm: [90], pl: [84] });
    expect(row.legLengthCm).toBe(80);
    expect(readMeasure({ id: 'x', updatedAt: '2026-12-10', assessmentPayload: out() as never }, 'balance.sebt')!.right!.value).toBe(240);
  });
});

describe('SEBT reload', () => {
  it('a saved best reach reloads into its box, stored as a one-element array', () => {
    const { unmount } = render(<Harness initial={aclPayload()} />);
    open(/\+ Star excursion balance \(SEBT\)/);
    const L = 'Star excursion balance (SEBT) Right Anterior best reach';
    type(L, '60');
    expect(out().objective.tests![0]!.right!.directions).toEqual({ ant: [60] });
    const saved = out();
    unmount();
    render(<Harness initial={saved} />);
    expect(screen.getByLabelText(L)).toHaveValue(60);
  });
});

describe('head-turn stance row', () => {
  it('shows Pass or Fail per leg, a leg passes only when both items pass', () => {
    render(<Harness initial={aclPayload()} />);
    open(/\+ Single-leg stance with head turns/);
    const pick = (side: string, item: string, r: 'Pass' | 'Fail') =>
      fireEvent.click(screen.getByRole('button', { name: `Single-leg stance with head turns ${side} ${item} ${r}` }));
    pick('Right', 'Head turns side to side', 'Pass');
    expect(screen.queryByTestId('vestibular-R')).toBeNull(); // one item only
    pick('Right', 'Head nods up and down', 'Pass');
    expect(screen.getByTestId('vestibular-R')).toHaveTextContent('Right leg: Pass');
    pick('Left', 'Head turns side to side', 'Pass');
    pick('Left', 'Head nods up and down', 'Fail');
    expect(screen.getByTestId('vestibular-L')).toHaveTextContent('Left leg: Fail');
    expect(out().objective.tests![0]!.vestibular).toEqual({
      R: { sideToSide: 'pass', upDown: 'pass' }, L: { sideToSide: 'pass', upDown: 'fail' },
    });
    expect(readMeasure({ id: 'x', updatedAt: '2026-12-10', assessmentPayload: out() as never }, 'balance.vestibular')!.grades)
      .toEqual({ right: 'Pass', left: 'Fail' });
  });
});

describe('unipedal stance conditions and norms', () => {
  it('stores the conditions and shows the typical line with its source, uncoloured', () => {
    render(<Harness initial={aclPayload(2)} />);
    open(/\+ Unipedal stance/);
    const norms = screen.getByTestId('norms-line');
    expect(norms).toHaveTextContent('Typical: ages 18–39: about 43 s eyes open, about 9 s eyes closed (Springer et al. 2007, J Geriatr Phys Ther)');
    type('Unipedal stance Right trial 1', '8');
    type('Unipedal stance Left trial 1', '10');
    expect(out().objective.tests![0]!.conditions).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Eyes closed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Foam' }));
    expect(out().objective.tests![0]!.conditions).toEqual({ eyes: 'closed', surface: 'foam' });
    fireEvent.click(screen.getByRole('button', { name: 'Eyes open' }));
    fireEvent.click(screen.getByRole('button', { name: 'Firm surface' }));
    expect(out().objective.tests![0]!.conditions).toBeUndefined();
  });
});

describe('pathway LSI target', () => {
  it('the row target follows the pathway 95% setting', () => {
    render(<Harness initial={aclPayload(4, { lsiTarget: 95 })} />);
    open(/\+ Single hop for distance/);
    type('Single hop for distance Right trial 1', '92');
    type('Single hop for distance Left trial 1', '100');
    expect(screen.getByTestId('target-line')).toHaveTextContent('target ≥ 95%');
    expect(screen.getByTestId('target-state')).toHaveTextContent('Target not met');
  });
});
