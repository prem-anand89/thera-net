// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PinnedMeasure } from '@/domain/assessment/pins';
import type { SessionMeasureEntry } from '@/domain/sessionNote';
import { setClinicSports } from '@/domain/sports/aclSwitch';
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
  setClinicSports(false);
});

const hopEntry: SessionMeasureEntry = {
  measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '151', right: '151', left: '168',
};
function sportsCtx(over: Partial<SessionSportsContext> = {}): SessionSportsContext {
  return { involved: 'R', episode: [], date: '2026-12-10', ...over };
}

describe('SessionMeasuresCard', () => {
  it('asks which movement and side before adding ROM, so the note never says just "ROM"', () => {
    const onChange = setup({ pins: [] });
    const open = screen.queryByRole('button', { name: '+ Add measure' });
    if (open) fireEvent.click(open);
    fireEvent.click(screen.getByRole('button', { name: '+ ROM' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Region')).toHaveValue('Knee');
    expect(screen.getByRole('button', { name: '+ Flexion' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Flexion' }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ name: 'Knee flexion (L)', unit: '°', value: '' })]);
  });

  it('starts on the complaint side and lets another region be measured too', () => {
    const onChange = setup({
      pins: [],
      assessmentSide: 'R',
      measures: [{ name: 'Knee flexion (R)', unit: '°', value: '110°' }],
    });
    fireEvent.click(screen.getByRole('button', { name: '+ ROM' }));
    expect(screen.getByRole('button', { name: '✓ Flexion' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'Hip' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Flexion' }));
    expect(onChange.mock.lastCall![0].map((m: SessionMeasureEntry) => m.name)).toEqual(['Knee flexion (R)', 'Hip flexion (R)']);
  });

  it('lets a plain ROM row be given its region, keeping its value', () => {
    const onChange = setup({ pins: [], measures: [{ name: 'ROM', unit: '°', value: '90°' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Choose region' }));
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Flexion' }));
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'Knee flexion (R)', unit: '°', value: '90°' }]);
  });

  it('fills an empty plain ROM row instead of leaving it beside the new one', () => {
    const onChange = setup({ pins: [], assessmentSide: 'R', measures: [{ name: 'ROM', unit: '°', value: '' }] });
    fireEvent.click(screen.getByRole('button', { name: '+ ROM' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Extension' }));
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'Knee extension (R)', unit: '°', value: '' }]);
  });

  it('still shows an older note\'s plain ROM row', () => {
    setup({ pins: [], measures: [{ name: 'ROM', unit: '°', value: '90°' }] });
    expect(screen.getByLabelText('ROM')).toHaveValue('90°');
  });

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
    it('without sports tests, hides + Add test and shows a right / left entry read-only', () => {
      setup({ measures: [hopEntry], pins: [] });
      expect(screen.queryByRole('button', { name: '+ Add test' })).toBeNull();
      expect(screen.queryByLabelText(/Single hop for distance right/)).toBeNull();
      // A right / left entry never turns into an editable one-box row (it would drift from right / left).
      expect(screen.queryByLabelText('Single hop for distance')).toBeNull();
      expect(screen.getByTestId('sided-readonly')).toHaveTextContent('R 151 cm · L 168 cm');
    });

    it('hides + Add test when there is no sports context even with the switch on', () => {
      setClinicSports(true);
      setup({ pins: [] });
      expect(screen.queryByRole('button', { name: '+ Add test' })).toBeNull();
    });

    it('adds a per-leg test from the library', () => {
      setClinicSports(true);
      const onChange = setup({ sports: sportsCtx(), pins: [] });
      fireEvent.click(screen.getByRole('button', { name: '+ Add test' }));
      fireEvent.change(screen.getByLabelText('Search tests'), { target: { value: 'single hop' } });
      fireEvent.click(screen.getByRole('button', { name: 'Single hop for distance' }));
      expect(onChange.mock.calls[0][0]).toEqual([
        { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' },
      ]);
    });

    it('records right and left, keeps the involved figure as the headline value', () => {
      setClinicSports(true);
      const blank: SessionMeasureEntry = { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' };
      const onChange = setup({ sports: sportsCtx(), pins: [], measures: [blank] });
      fireEvent.change(screen.getByLabelText('Single hop for distance right (involved)'), { target: { value: '151' } });
      expect(onChange.mock.calls[0][0]).toEqual([{ ...blank, right: '151', value: '151', involved: 'R', carried: false }]);
    });

    it('uses the left figure as the headline when the left leg is involved', () => {
      setClinicSports(true);
      const blank: SessionMeasureEntry = { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '' };
      const onChange = setup({ sports: sportsCtx({ involved: 'L' }), pins: [], measures: [blank] });
      fireEvent.change(screen.getByLabelText('Single hop for distance left (involved)'), { target: { value: '140' } });
      expect(onChange.mock.calls[0][0]).toEqual([{ ...blank, left: '140', value: '140', involved: 'L', carried: false }]);
    });

    it('shows the live LSI as text with the percentage', () => {
      setClinicSports(true);
      setup({ sports: sportsCtx(), pins: [], measures: [hopEntry] });
      expect(screen.getByText(/LSI 90%/)).toBeInTheDocument();
    });

    it('shows last from the latest earlier note of the episode', () => {
      setClinicSports(true);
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

    it('leaves old entries and pins unchanged when sports tests are on', () => {
      setClinicSports(true);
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
      setClinicSports(true);
      const quad: PinnedMeasure = { id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps', value: 'R 198 N · L 268 N' };
      const onChange = setup({ sports: sportsCtx(), pins: [quad] });
      fireEvent.change(screen.getByLabelText('Quadriceps left'), { target: { value: '270' } });
      expect(onChange.mock.calls[0][0][0]).toMatchObject({
        findingId: quad.id, measureId: 'strength.quad', unit: 'N', left: '270', value: '',
      });
    });

    it('keeps an MMT grade pin on the grade chips, not R / L dynamometry', () => {
      setClinicSports(true);
      setup({ sports: sportsCtx(), pins: [mmtPin] });
      expect(screen.queryByLabelText('Quadriceps left')).toBeNull();
      expect(screen.getByRole('group', { name: 'Quadriceps' })).toBeInTheDocument();
    });

    it('stores the pin unit from the pin value (kg, not the library N)', () => {
      setClinicSports(true);
      const quad: PinnedMeasure = { id: 'mmt:knee:quadriceps', kind: 'mmt', name: 'Quadriceps', value: 'R 20 kg · L 28 kg' };
      const onChange = setup({ sports: sportsCtx(), pins: [quad] });
      fireEvent.change(screen.getByLabelText('Quadriceps right (involved)'), { target: { value: '22' } });
      expect(onChange.mock.calls[0][0][0]).toMatchObject({ unit: 'kg', right: '22', value: '22', involved: 'R' });
    });

    it('does not offer deficit or range measures as R / L session tests', () => {
      setup({ sports: sportsCtx(), pins: [] });
      fireEvent.click(screen.getByRole('button', { name: '+ Add test' }));
      expect(screen.queryByRole('button', { name: /prone hang/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Quad lag/i })).toBeNull();
    });

    it('bands the dot on the rounded LSI (89.6 reads 90%, green)', () => {
      setClinicSports(true);
      const e: SessionMeasureEntry = { measureId: 'acl.hop.single', name: 'Single hop for distance', unit: 'cm', value: '896', right: '896', left: '1000' };
      setup({ sports: sportsCtx(), pins: [], measures: [e] });
      const text = screen.getByText(/LSI 90%/);
      expect(text.querySelector('span')!.className).toContain('--teal');
    });

    it('re-choosing the involved leg stamps involved and moves the headline value', () => {
      setClinicSports(true);
      const onChange = setup({ sports: sportsCtx({ involved: null }), pins: [], measures: [hopEntry] });
      fireEvent.click(screen.getByRole('button', { name: 'Left' }));
      expect(onChange.mock.calls[0][0]).toEqual([{ ...hopEntry, involved: 'L', value: '168' }]);
    });
  });
});

describe('Repeat last values keeps the day a value was measured', () => {
  const press = () => fireEvent.click(screen.getByRole('button', { name: 'Repeat last values' }));
  const last = (fn: ReturnType<typeof setup>) => fn.mock.calls.at(-1)![0] as SessionMeasureEntry[];

  it('the last note\'s day, the first day when that note only repeated it, or the assessment\'s', () => {
    const onChange = setup({
      previousMeasures: [
        { findingId: romPin.id, name: romPin.name, value: '110°' },
        { ...hopEntry, measuredOn: '2026-11-20' },
      ],
      previousDate: '2026-12-01',
      assessmentDate: '2026-11-10',
    });
    press();
    const next = last(onChange);
    expect(next.find((m) => m.findingId === romPin.id)).toMatchObject({ value: '110°', carried: true, measuredOn: '2026-12-01' });
    expect(next.find((m) => m.findingId === mmtPin.id)).toMatchObject({ value: '4/5', measuredOn: '2026-11-10' });
    expect(next.find((m) => m.measureId === 'acl.hop.single')).toMatchObject({ right: '151', measuredOn: '2026-11-20' });
  });

  const repeated: SessionMeasureEntry = { findingId: romPin.id, name: romPin.name, value: '110°', carried: true, measuredOn: '2026-12-01' };

  it('shows the day, and an after-treatment value does not make it new', () => {
    const onChange = setup({ pins: [romPin], measures: [repeated] });
    expect(screen.getByText('From 01/12/26')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Post-treatment' }));
    fireEvent.change(screen.getByLabelText('Knee flexion post-treatment'), { target: { value: '120°' } });
    expect(last(onChange)[0]).toMatchObject({ value: '110°', afterValue: '120°', measuredOn: '2026-12-01' });
  });

  it('a changed value, or "Same today", is today\'s own result', () => {
    const onChange = setup({ measures: [repeated] });
    fireEvent.change(screen.getByLabelText('Knee flexion'), { target: { value: '115°' } });
    expect(last(onChange)[0]).toMatchObject({ value: '115°', carried: false });
    expect(last(onChange)[0].measuredOn).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Knee flexion: tested today, same result' }));
    expect(last(onChange)[0]).toMatchObject({ value: '110°', carried: false });
    expect(last(onChange)[0].measuredOn).toBeUndefined();
  });
});

it('rates a movement in the same order as the assessment: Good, Fair, Poor (fix 12)', () => {
  setup({ pins: [{ id: 'func:knee:single-leg-squat', kind: 'func', name: 'Single-leg squat', value: 'Fair' }] });
  const chips = screen.getAllByRole('button').map((b) => b.textContent).filter((t) => ['Good', 'Fair', 'Poor'].includes(t ?? ''));
  expect(chips).toEqual(['Good', 'Fair', 'Poor']);
});
