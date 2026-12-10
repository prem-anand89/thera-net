// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PinnedMeasure } from '@/domain/assessment/pins';
import type { SessionMeasureEntry } from '@/domain/sessionNote';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { loadEpisodeNotes } from '@/domain/sports/episode';
import { note } from '@/domain/sports/__fixtures__/aclEpisode';
import { SessionMeasuresCard, type SessionSportsContext } from './SessionMeasuresCard';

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

afterEach(() => {
  cleanup();
  setAclPathwayEnabled(false);
});

const hopEntry: SessionMeasureEntry = {
  measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '151', right: '151', left: '168',
};
function sportsCtx(over: Partial<SessionSportsContext> = {}): SessionSportsContext {
  return { involved: 'R', episode: [], date: '2026-12-10', suggestedMeasureIds: [], ...over };
}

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

  describe('sports tests (beta)', () => {
    it('hides + Add test and R / L entry when the switch is off', () => {
      setup({ sports: sportsCtx(), measures: [hopEntry], pins: [] });
      expect(screen.queryByRole('button', { name: '+ Add test' })).toBeNull();
      expect(screen.queryByLabelText(/Single hop for distance right/)).toBeNull();
      expect(screen.getByLabelText('Single hop for distance')).toHaveValue('151');
    });

    it('hides + Add test when there is no sports context even with the switch on', () => {
      setAclPathwayEnabled(true);
      setup({ pins: [] });
      expect(screen.queryByRole('button', { name: '+ Add test' })).toBeNull();
    });

    it('adds a per-leg test from the library', () => {
      setAclPathwayEnabled(true);
      const onChange = setup({ sports: sportsCtx(), pins: [] });
      fireEvent.click(screen.getByRole('button', { name: '+ Add test' }));
      fireEvent.change(screen.getByLabelText('Search tests'), { target: { value: 'single hop' } });
      fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance' }));
      expect(onChange.mock.calls[0][0]).toEqual([
        { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' },
      ]);
    });

    it('records right and left, keeps the involved figure as the headline value', () => {
      setAclPathwayEnabled(true);
      const blank: SessionMeasureEntry = { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' };
      const onChange = setup({ sports: sportsCtx(), pins: [], measures: [blank] });
      fireEvent.change(screen.getByLabelText('Single hop for distance right (involved)'), { target: { value: '151' } });
      expect(onChange.mock.calls[0][0]).toEqual([{ ...blank, right: '151', value: '151', carried: false }]);
    });

    it('uses the left figure as the headline when the left leg is involved', () => {
      setAclPathwayEnabled(true);
      const blank: SessionMeasureEntry = { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' };
      const onChange = setup({ sports: sportsCtx({ involved: 'L' }), pins: [], measures: [blank] });
      fireEvent.change(screen.getByLabelText('Single hop for distance left (involved)'), { target: { value: '140' } });
      expect(onChange.mock.calls[0][0]).toEqual([{ ...blank, left: '140', value: '140', carried: false }]);
    });

    it('shows the live LSI as text with the percentage', () => {
      setAclPathwayEnabled(true);
      setup({ sports: sportsCtx(), pins: [], measures: [hopEntry] });
      expect(screen.getByText(/LSI 90%/)).toBeInTheDocument();
    });

    it('shows last from the latest earlier note of the episode', () => {
      setAclPathwayEnabled(true);
      const earlier = note('s0', '2026-12-01', {
        kind: 'session', objective: 'x',
        measures: [{ name: 'Hop', measureId: 'acl.hop.single', unit: 'cm', value: '120', right: '120', left: '160' }],
      }, { noteMode: 'session' });
      setup({
        sports: sportsCtx({ episode: loadEpisodeNotes([earlier], 'enr-1') }),
        pins: [], measures: [hopEntry],
      });
      expect(screen.getByText('R 120 · L 160 · 75%')).toBeInTheDocument();
    });

    it('offers phase tests as chips and does not offer one already added', () => {
      setAclPathwayEnabled(true);
      setup({
        sports: sportsCtx({ suggestedMeasureIds: ['acl.hop.single', 'acl.hop.triple'] }),
        pins: [], measures: [hopEntry],
      });
      expect(screen.queryByRole('button', { name: '+ Single hop for distance' })).toBeNull();
      expect(screen.getByRole('button', { name: '+ Triple hop for distance' })).toBeInTheDocument();
    });

    it('leaves old entries and pins unchanged when sports tests are on', () => {
      setAclPathwayEnabled(true);
      const onChange = setup({
        sports: sportsCtx(), pins: [romPin],
        measures: [{ findingId: romPin.id, name: romPin.name, value: '100°' }, { name: 'Tone', value: '1+' }],
      });
      expect(screen.getByLabelText('Knee flexion')).toHaveValue('100°');
      expect(screen.getByLabelText('Tone')).toHaveValue('1+');
      fireEvent.change(screen.getByLabelText('Tone'), { target: { value: '2' } });
      expect(onChange.mock.calls[0][0]).toContainEqual({ name: 'Tone', value: '2', carried: false });
    });

    it('turns a pinned knee strength finding into right / left entry', () => {
      setAclPathwayEnabled(true);
      const quad: PinnedMeasure = { id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps', value: 'R 198 N · L 268 N' };
      const onChange = setup({ sports: sportsCtx(), pins: [quad] });
      fireEvent.change(screen.getByLabelText('Quadriceps left'), { target: { value: '270' } });
      expect(onChange.mock.calls[0][0][0]).toMatchObject({
        findingId: quad.id, measureId: 'strength.quad', unit: 'N', left: '270', value: '',
      });
    });
  });
});
