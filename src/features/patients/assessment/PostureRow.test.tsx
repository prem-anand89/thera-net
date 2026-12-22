// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { faultsForTask, FUNC_SCREEN_BY_REGION } from './objectiveCatalogs';
import { ObjectiveSection } from './ObjectiveSection';

afterEach(cleanup);

function Harness({ initial }: { initial: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState(initial);
  return (
    <div>
      <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
      <pre data-testid="payload-json">{JSON.stringify(payload.objective)}</pre>
    </div>
  );
}
const objective = () =>
  JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14['objective'];

function shoulderNote(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Shoulder';
  p.chiefComplaint.side = 'Right';
  return p;
}
function row(): HTMLElement {
  return screen.getByTestId('posture-row');
}
function click(text: string) {
  const b = Array.from(row().querySelectorAll('button')).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`"${text}" not found`);
  fireEvent.click(b);
}

describe('Posture row', () => {
  it('shows the complaint region groups first and the rest behind + More', () => {
    render(<Harness initial={shoulderNote()} />);
    expect(row().querySelector('[data-testid="posture-group-Shoulder & scapula"]')).toBeTruthy();
    expect(row().querySelector('[data-testid="posture-group-Feet & ankles"]')).toBeNull();
    click('+ More');
    expect(row().querySelector('[data-testid="posture-group-Feet & ankles"]')).toBeTruthy();
  });

  it('keeps Normal and a finding together', () => {
    render(<Harness initial={shoulderNote()} />);
    fireEvent.click(screen.getByLabelText('Posture normal'));
    const first = row().querySelector('[data-testid^="posture-group-"] button')!;
    fireEvent.click(first);
    const posture = objective().posture!;
    expect(posture.normal).toBe(true);
    expect(posture.findings?.length ?? 0).toBeGreaterThan(0);
  });

  it('records a measure and the sitting choice, and drops them when cleared', () => {
    render(<Harness initial={shoulderNote()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sitting' }));
    fireEvent.change(screen.getByLabelText('CVA degrees'), { target: { value: '48' } });
    expect(objective().posture).toMatchObject({ seen: 'Sitting', measures: { cva: 48 } });
    fireEvent.change(screen.getByLabelText('CVA degrees'), { target: { value: '' } });
    expect(objective().posture?.measures).toBeUndefined();
  });

  it('adds a typed Other… posture finding', () => {
    render(<Harness initial={shoulderNote()} />);
    click('+ Other…');
    fireEvent.change(screen.getByLabelText('Other posture finding text'), { target: { value: 'Left rib flare' } });
    fireEvent.keyDown(screen.getByLabelText('Other posture finding text'), { key: 'Enter' });
    expect(objective().posture?.findings).toEqual([{ item: 'Left rib flare', other: true, side: 'R' }]);
  });

  it('shows an old posture item from Observation and moves it into posture on the first edit', () => {
    const p = shoulderNote();
    p.objective.observation = [{ finding: 'Forward head posture' }];
    render(<Harness initial={p} />);
    expect(row().textContent).toContain('Forward head posture');
    fireEvent.click(screen.getByLabelText('Posture relevant to the complaint'));
    const o = objective();
    expect(o.observation).toBeUndefined();
    expect(o.posture?.findings).toEqual([{ item: 'Forward head posture' }]);
    expect(o.posture?.relevant).toBe(true);
  });
});

describe('Posture summary and open chip', () => {
  it('shows how the posture will read, including an old item not yet moved', () => {
    const p = shoulderNote();
    p.objective.observation = [{ finding: 'Forward head posture' }];
    render(<Harness initial={p} />);
    expect(screen.getByTestId('posture-summary').textContent).toContain('Forward head posture');
    fireEvent.click(screen.getByLabelText('Posture normal'));
    expect(screen.getByTestId('posture-summary').textContent).toContain('except');
  });

  it('marks a chip that is waiting for its side as open, not selected', () => {
    render(<Harness initial={shoulderNote()} />);
    const chip = Array.from(row().querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Shoulder elevated');
    expect(chip).toBeTruthy();
    fireEvent.click(chip!);
    expect(chip!.getAttribute('aria-expanded')).toBe('true');
    expect(chip!.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('Posture measures', () => {
  it('says which leg is shorter and flags an implausible value', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    render(<Harness initial={p} />);
    fireEvent.change(screen.getByLabelText('Leg length (true) R'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Leg length (true) L'), { target: { value: '91.5' } });
    expect(screen.getByTestId('posture-leg-difference').textContent).toBe('R leg shorter by 1.5 cm');
    fireEvent.change(screen.getByLabelText('Leg length (true) R'), { target: { value: '900' } });
    expect(screen.getByLabelText('Leg length (true) R').className).toContain('amber');
  });
});

describe('Scapular control in Functional screening', () => {
  it('is a shoulder task with its own faults', () => {
    expect(FUNC_SCREEN_BY_REGION.Shoulder).toContain('Scapular control (arm raise)');
    const faults = faultsForTask('Scapular control (arm raise)');
    expect(faults).toContain('Dyskinesis type II');
    expect(faults).toContain('Winging');
  });
});
