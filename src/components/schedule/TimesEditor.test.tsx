// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { workingHoursProblem } from '@/domain/schedule';
import { TimesEditor } from './TimesEditor';

type Spans = [number, number][];
let saved: Spans;
let setFromOutside: (next: Spans) => void;
function Host({ initial, allowBreaks }: { initial: Spans; allowBreaks?: boolean }) {
  const [spans, setSpans] = useState(initial);
  saved = spans;
  setFromOutside = setSpans;
  return <TimesEditor intervals={spans} onChange={setSpans} allowBreaks={allowBreaks} />;
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const day: Spans = [[540, 780], [840, 1020]];

afterEach(cleanup);

describe('TimesEditor — breaks while the times change', () => {
  it('keeps the lunch when the end passes through an earlier time on its way', () => {
    render(<Host initial={day} />);
    type('Ends', '12:00');
    expect(saved).toEqual([[540, 720]]);
    expect(screen.getByText(/won't be saved/)).toBeInTheDocument();
    type('Ends', '18:00');
    expect(saved).toEqual([[540, 780], [840, 1080]]);
    expect(screen.queryByText(/won't be saved/)).toBeNull();
  });

  it('keeps it when the start passes a later time, or the end falls inside the break', () => {
    render(<Host initial={day} />);
    type('Starts', '15:00');
    type('Starts', '08:00');
    type('Ends', '13:30');
    type('Ends', '17:00');
    expect(saved).toEqual([[480, 780], [840, 1020]]);
  });

  it('ignores a cleared time, and an end before the start or a break that ends before it starts is still refused', () => {
    render(<Host initial={day} />);
    type('Ends', '');
    expect(saved).toEqual(day);
    type('Break starts', '15:00');
    expect(workingHoursProblem({ '1': saved })).not.toBeNull();
    type('Break starts', '13:00');
    type('Ends', '08:00');
    expect(workingHoursProblem({ '1': saved })).not.toBeNull();
  });

  it('adds and removes breaks, starts again from times set outside, and offers none where they cannot be stored', () => {
    const { unmount } = render(<Host initial={[[540, 1020]]} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add a break' }));
    expect(saved).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(saved).toEqual([[540, 1020]]);
    fireEvent.click(screen.getByRole('button', { name: '+ Add a break' }));
    act(() => setFromOutside([[600, 900]]));
    expect(screen.getByLabelText('Starts')).toHaveValue('10:00');
    expect(screen.queryByLabelText('Break starts')).toBeNull();
    unmount();
    render(<Host initial={[[540, 1020]]} allowBreaks={false} />);
    expect(screen.queryByRole('button', { name: /Add a break/ })).toBeNull();
  });
});
