// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { workingHoursProblem } from '@/domain/schedule';
import type { WorkingHours } from '@/domain/types';
import { WorkingHoursEditor } from './WorkingHoursEditor';

let saved: WorkingHours;
function Host({ initial }: { initial: WorkingHours }) {
  const [hours, setHours] = useState(initial);
  saved = hours;
  return <WorkingHoursEditor hours={hours} onChange={setHours} clinic={{ startHour: 9, endHour: 18, closedWeekdays: [0] }} />;
}
const type = (label: string, value: string) => fireEvent.change(screen.getAllByLabelText(label)[0], { target: { value } });
const monday: WorkingHours = { '1': [[540, 780], [840, 1020]] };

afterEach(cleanup);

describe('WorkingHoursEditor — breaks while the times change', () => {
  it('keeps the lunch when the end passes through an earlier time on its way', () => {
    render(<Host initial={monday} />);
    type('Ends', '12:00');
    expect(screen.getByText(/won't be saved/)).toBeInTheDocument();
    type('Ends', '18:00');
    expect(saved['1']).toEqual([[540, 780], [840, 1080]]);
    expect(screen.queryByText(/won't be saved/)).toBeNull();
  });

  it('keeps it when the start passes a later time, or the end falls inside the break', () => {
    render(<Host initial={monday} />);
    type('Starts', '15:00');
    type('Starts', '08:00');
    type('Ends', '13:30');
    expect(screen.getAllByLabelText('Ends')[0]).toHaveValue('13:30');
    type('Ends', '17:00');
    expect(saved['1']).toEqual([[480, 780], [840, 1020]]);
  });

  it('a break that does not fit in the end is left out of the hours, and says so', () => {
    render(<Host initial={monday} />);
    type('Ends', '12:00');
    expect(saved['1']).toEqual([[540, 720]]);
    expect(screen.getByText(/won't be saved/)).toBeInTheDocument();
  });

  it('ignores a cleared time, and still refuses an end before the start or a break that ends before it starts', () => {
    render(<Host initial={monday} />);
    type('Ends', '');
    expect(saved).toEqual(monday);
    type('Break starts', '15:00');
    expect(workingHoursProblem(saved)).not.toBeNull();
    type('Break starts', '13:00');
    type('Ends', '08:00');
    expect(workingHoursProblem(saved)).not.toBeNull();
  });

  it('adds and removes breaks, and "Copy to Tue–Fri" brings the lunch along', () => {
    render(<Host initial={{ '1': [[540, 1020]], '2': [[600, 900]] }} />);
    fireEvent.click(screen.getAllByRole('button', { name: '+ Add a break' })[0]);
    expect(saved['1']).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Copy to Tue–Fri' }));
    expect(saved['2']).toEqual(saved['1']);
    expect(screen.getAllByLabelText('Break starts')).toHaveLength(5);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    expect(saved['1']).toEqual([[540, 1020]]);
  });
});
