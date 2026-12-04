// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExactDuration } from '@/domain/assessment/duration';
import { bandPlaceholder, DurationInput } from './DurationInput';

afterEach(cleanup);

function Controlled({
  initial,
  onChange,
  legacyBand,
}: {
  initial?: ExactDuration;
  onChange: (d: ExactDuration | null) => void;
  legacyBand?: string;
}) {
  const [val, setVal] = useState<ExactDuration | undefined>(initial);
  return (
    <DurationInput
      label="Since"
      value={val}
      legacyBand={legacyBand}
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
  it('typing 10 with unit days calls onChange({ n: 10, unit: "days" })', () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Since unit'), { target: { value: 'days' } });
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '10' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 10, unit: 'days' });
  });

  it('"+ to" then 20 after 15 years calls with { n: 15, unit: "years", to: 20 }', () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ n: 15, unit: 'years' }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '+ to' }));
    fireEvent.change(screen.getByLabelText('Since to'), { target: { value: '20' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 15, unit: 'years', to: 20 });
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

  it('clearing the number calls onChange(null)', () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ n: 6, unit: 'weeks' }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('inverted "to" range (20 then "to 15") never saves an inverted to', () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ n: 20, unit: 'years' }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '+ to' }));
    const toInput = screen.getByLabelText('Since to') as HTMLInputElement;
    fireEvent.change(toInput, { target: { value: '15' } });
    expect(onChange).toHaveBeenLastCalledWith({ n: 20, unit: 'years' });
    fireEvent.blur(toInput);
    expect(screen.queryByLabelText('Since to')).toBeNull();
  });
});
