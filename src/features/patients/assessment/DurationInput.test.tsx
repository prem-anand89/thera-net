// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExactDuration } from '@/domain/assessment/duration';
import { bandPlaceholder, DurationInput, FIRST_STARTED_UNITS } from './DurationInput';

afterEach(cleanup);

function Controlled({
  initial,
  onChange,
  legacyBand,
  units,
  defaultUnit,
}: {
  initial?: ExactDuration;
  onChange: (d: ExactDuration | null) => void;
  legacyBand?: string;
  units?: readonly ExactDuration['unit'][];
  defaultUnit?: ExactDuration['unit'];
}) {
  const [val, setVal] = useState<ExactDuration | undefined>(initial);
  return (
    <DurationInput
      label="Since"
      value={val}
      legacyBand={legacyBand}
      units={units}
      defaultUnit={defaultUnit}
      onChange={(next) => {
        setVal(next ?? undefined);
        onChange(next);
      }}
    />
  );
}

describe('bandPlaceholder', () => {
  it('maps legacy bands to placeholder number and unit', () => {
    expect(bandPlaceholder('3-6 months')).toEqual({ n: '3–6', unit: 'months' });
    expect(bandPlaceholder('<1 week')).toEqual({ n: '<1', unit: 'weeks' });
    expect(bandPlaceholder('Years')).toEqual({ n: '', unit: 'years' });
    expect(bandPlaceholder(undefined)).toBeNull();
  });
});

describe('DurationInput', () => {
  it('typing 10 with unit days calls onChange({ n: 10, unit: "days" }) and offers no "+ to" button', () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    expect(screen.queryByRole('button', { name: '+ to' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Since unit'), { target: { value: 'days' } });
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '10' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 10, unit: 'days' });
  });

  it('displays a saved range ("15–20 years") and preserves it when changing unit', () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ n: 15, unit: 'years', to: 20 }} onChange={onChange} />);
    expect((screen.getByLabelText('Since number') as HTMLInputElement).value).toBe('15');
    expect((screen.getByLabelText('Since to') as HTMLInputElement).value).toBe('20');
    fireEvent.change(screen.getByLabelText('Since unit'), { target: { value: 'months' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 15, unit: 'months', to: 20 });
  });

  it('shows legacy band as placeholder without firing onChange on render', () => {
    const onChange = vi.fn();
    render(<Controlled legacyBand="3-6 months" onChange={onChange} />);
    const num = screen.getByLabelText('Since number') as HTMLInputElement;
    const unit = screen.getByLabelText('Since unit') as HTMLSelectElement;
    expect(num.placeholder).toBe('3–6');
    expect(num.value).toBe('');
    expect(unit.value).toBe('months');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a unit picked before the number wins over the old band\'s unit', () => {
    const onChange = vi.fn();
    render(<Controlled legacyBand="1-4 weeks" onChange={onChange} />);
    const unit = screen.getByLabelText('Since unit') as HTMLSelectElement;
    fireEvent.change(unit, { target: { value: 'months' } });
    expect(unit.value).toBe('months');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '3' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 3, unit: 'months' });
  });

  it('clearing the number calls onChange(null)', () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ n: 6, unit: 'weeks' }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('First started units offer months and years only (default years), while preserving legacy saved weeks', () => {
    const onChange = vi.fn();
    const { unmount } = render(
      <Controlled units={FIRST_STARTED_UNITS} defaultUnit="years" onChange={onChange} />
    );
    const unitSel = screen.getByLabelText('Since unit') as HTMLSelectElement;
    expect(unitSel.value).toBe('years');
    expect(Array.from(unitSel.options).map((o) => o.value)).toEqual(['months', 'years']);
    unmount();

    render(
      <Controlled
        initial={{ n: 2, unit: 'weeks' }}
        units={FIRST_STARTED_UNITS}
        defaultUnit="years"
        onChange={onChange}
      />
    );
    const legacySel = screen.getByLabelText('Since unit') as HTMLSelectElement;
    expect(legacySel.value).toBe('weeks');
    expect(onChange).not.toHaveBeenCalled();
  });
});
