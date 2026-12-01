// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PinnedMeasure } from '@/domain/assessment/pins';
import type { SessionMeasureEntry } from '@/domain/sessionNote';
import { SessionMeasuresCard } from './SessionMeasuresCard';

const romPin: PinnedMeasure = { id: 'rom:knee:flexion', kind: 'rom', name: 'Knee flexion', value: '100°' };
const cmPin: PinnedMeasure = { id: 'rom:lumbar:finger-floor', kind: 'rom', name: 'Finger to floor', value: '20 cm' };
const mmtPin: PinnedMeasure = { id: 'mmt:knee:quads', kind: 'mmt', name: 'Quadriceps', value: '4/5' };

function setup(over: Partial<React.ComponentProps<typeof SessionMeasuresCard>> = {}) {
  const onChangeMeasures = vi.fn();
  render(
    <SessionMeasuresCard
      pins={[romPin, mmtPin]}
      measures={[]}
      objectiveText="exam"
      outcomes={[]}
      assessmentRegion="Knee"
      isProgressReview={false}
      readOnly={false}
      onChangeMeasures={onChangeMeasures}
      onChangeObjective={() => {}}
      onChangeOutcomes={() => {}}
      {...over}
    />
  );
  return onChangeMeasures;
}

afterEach(cleanup);

describe('SessionMeasuresCard', () => {
  it('Repeat last values keeps what is already entered today (A3)', () => {
    const today: SessionMeasureEntry[] = [
      { findingId: romPin.id, name: romPin.name, value: '112°', afterValue: '120°', painful: true },
      { name: 'Balance', value: 'SLS 20 s' },
    ];
    const onChange = setup({
      measures: today,
      previousMeasures: [{ findingId: mmtPin.id, name: mmtPin.name, value: '4/5' }, { name: 'Tone', value: '1+' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Repeat last values' }));
    const next = onChange.mock.calls[0][0] as SessionMeasureEntry[];
    const rom = next.find((m) => m.findingId === romPin.id)!;
    expect(rom).toMatchObject({ value: '112°', afterValue: '120°', painful: true });
    expect(rom.carried).toBeUndefined();
    expect(next.find((m) => m.name === 'Balance')).toMatchObject({ value: 'SLS 20 s' });
    expect(next.find((m) => m.findingId === mmtPin.id)).toMatchObject({ value: '4/5', carried: true });
    expect(next.find((m) => m.name === 'Tone')).toMatchObject({ value: '1+', carried: true });
  });

  it('stepping a centimetre measure writes cm, not degrees (A9)', () => {
    const onChange = setup({ pins: [cmPin], assessmentRegion: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Finger to floor' }));
    const next = onChange.mock.calls[0][0] as SessionMeasureEntry[];
    expect(next[0].value).toBe('19 cm');
  });

  it('stepping a degree measure still writes degrees', () => {
    const onChange = setup({ pins: [romPin] });
    fireEvent.click(screen.getByRole('button', { name: 'Increase Knee flexion' }));
    expect((onChange.mock.calls[0][0] as SessionMeasureEntry[])[0].value).toBe('105°');
  });

  it('marking a carried measure Painful keeps it carried (A9)', () => {
    const onChange = setup({
      pins: [romPin],
      measures: [{ findingId: romPin.id, name: romPin.name, value: '100°', carried: true }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Painful' }));
    const next = onChange.mock.calls[0][0] as SessionMeasureEntry[];
    expect(next[0]).toMatchObject({ value: '100°', painful: true, carried: true });
  });

  it('changing a carried value clears carried', () => {
    const onChange = setup({
      pins: [romPin],
      measures: [{ findingId: romPin.id, name: romPin.name, value: '100°', carried: true }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Increase Knee flexion' }));
    expect((onChange.mock.calls[0][0] as SessionMeasureEntry[])[0]).toMatchObject({ value: '105°', carried: false });
  });
});
