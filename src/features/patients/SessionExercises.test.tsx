// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ExerciseDay, SessionExercise } from '@/domain/sessionExercises';
import type { MorningAfter } from '@/domain/sports/postOp';

vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canUseExercises: true }) }));
vi.mock('@/services/hepService', () => ({
  hepService: { listCachedExercises: async () => [{ id: 'lib-1', title: 'Glute Bridge', doseType: 'reps', defaultSets: 2, defaultReps: 12 }] },
}));

import { SessionExercises } from './SessionExercises';

afterEach(cleanup);

const history: ExerciseDay[] = [
  { date: '2026-12-08', exercises: [{ name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '40 kg', effort: 6 }, { name: 'Bike', sets: 1, hold: 600 }] },
];
let latest: SessionExercise[] = [];
function Harness({ start = [], past = history, morningAfter, readOnly = false }: { start?: SessionExercise[]; past?: ExerciseDay[]; morningAfter?: MorningAfter; readOnly?: boolean }) {
  const [value, setValue] = useState(start);
  latest = value;
  return <SessionExercises clinicId="c1" value={value} history={past} injured="R" morningAfter={morningAfter} readOnly={readOnly} onChange={setValue} />;
}
const box = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) => { fireEvent.change(box(name), { target: { value } }); fireEvent.blur(box(name)); };

describe('SessionExercises', () => {
  it('shows last time, and records nothing until it is repeated', () => {
    render(<Harness />);
    expect(screen.getByTestId('exercises-last')).toHaveTextContent('Last time (08/12): Single-leg press 3 × 10, 40 kg · Bike 10 min');
    expect(latest).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Repeat these' }));
    expect(latest).toEqual([{ name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '40 kg' }, { name: 'Bike', sets: 1, hold: 600 }]);
    type('Load, Single-leg press', '45 kg');
    expect(latest[0]!.load).toBe('45 kg');
    expect(screen.getByText(/^Last: 3 × 10, 40 kg, effort 6/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /last time|repeat/i })).toBeNull();
  });

  it('offers what was left out after one is removed', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Repeat these' }));
    fireEvent.click(screen.getByRole('button', { name: 'More for Bike' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Bike' }));
    expect(latest).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Add the rest of last time' }));
    expect(latest.map((e) => e.name)).toEqual(['Single-leg press', 'Bike']);
  });

  it('hints at room to progress only when the knee was fine, until the load changes', () => {
    const { unmount } = render(<Harness morningAfter="sore" />);
    fireEvent.click(screen.getByRole('button', { name: 'Repeat these' }));
    expect(screen.queryByText('Room to progress')).toBeNull();
    expect(screen.getByText(/hold the load today/)).toBeInTheDocument();
    unmount();
    render(<Harness morningAfter="fine" />);
    fireEvent.click(screen.getByRole('button', { name: 'Repeat these' }));
    expect(screen.getByText('Room to progress')).toBeInTheDocument();
    expect(screen.queryByText(/hold the load today/)).toBeNull();
    type('Load, Single-leg press', '45 kg');
    expect(screen.queryByText('Room to progress')).toBeNull();
  });

  it('no room to progress for a held exercise; swelling and cautions are shown', () => {
    const last = history[0]!.exercises[0]!;
    render(
      <SessionExercises clinicId="c1" value={[{ name: last.name, side: 'R', load: '40 kg' }]} history={history} injured="R" morningAfter="fine"
        swollen held={() => true} cues={(n) => [`Mind ${n}`]} readOnly={false} onChange={() => undefined} />,
    );
    expect(screen.queryByText('Room to progress')).toBeNull();
    expect(screen.getByText('Knee swelling is up: hold the load today.')).toBeInTheDocument();
    expect(screen.getByTestId('exercise-cue')).toHaveTextContent('Mind Single-leg press');
  });

  it('adds a typed exercise: single-leg on the injured leg, others with no side', () => {
    render(<Harness past={[]} />);
    for (const name of ['Single-leg stand', 'Hip thrust']) {
      fireEvent.click(screen.getByRole('button', { name: '+ Exercise' }));
      fireEvent.change(box('Exercise name'), { target: { value: name } });
      fireEvent.keyDown(box('Exercise name'), { key: 'Enter' });
    }
    expect(latest).toEqual([{ name: 'Single-leg stand', side: 'R' }, { name: 'Hip thrust' }]);
    expect(screen.getAllByText('New today')).toHaveLength(2);
  });

  it("fills this patient's own last dose, else the library's", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Exercise' }));
    fireEvent.focus(box('Exercise name'));
    fireEvent.change(box('Exercise name'), { target: { value: 'glute' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Glute Bridge' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Exercise' }));
    fireEvent.change(box('Exercise name'), { target: { value: 'single leg press' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(latest).toEqual([
      { name: 'Glute Bridge', exerciseId: 'lib-1', sets: 2, reps: 12 },
      { name: 'single leg press', side: 'R', sets: 3, reps: 10, load: '40 kg' },
    ]);
  });

  it('a time takes the place of reps, and clearing it brings reps back', () => {
    render(<Harness past={[]} start={[{ name: 'Wall sit', sets: 3 }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'More for Wall sit' }));
    type('Time, Wall sit', '45');
    expect(latest[0]).toEqual({ name: 'Wall sit', sets: 3, hold: 45 });
    expect(box('Time, Wall sit')).toHaveValue('45 s');
    expect(screen.queryByRole('textbox', { name: 'Reps, Wall sit' })).toBeNull();
    type('Time, Wall sit', 'abc');
    expect(latest[0]!.hold).toBe(45);
    type('Time, Wall sit', '');
    expect(latest[0]).toEqual({ name: 'Wall sit', sets: 3 });
    expect(box('Reps, Wall sit')).toBeInTheDocument();
  });

  it('records effort, pain and side, and refuses a score above 10', () => {
    render(<Harness past={[]} start={[{ name: 'Squats', sets: 3, reps: 10 }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'More for Squats' }));
    type('Effort, Squats', '7');
    type('Pain, Squats', '0');
    fireEvent.change(box('Effort, Squats'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Both legs' }));
    expect(latest[0]).toEqual({ name: 'Squats', sets: 3, reps: 10, effort: 7, pain: 0, side: 'Both' });
    type('Effort, Squats', '');
    expect(latest[0]).not.toHaveProperty('effort');
  });

  it('a finished note lists what was done, with no buttons', () => {
    render(<Harness readOnly start={[{ name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '45 kg', effort: 7 }]} />);
    expect(screen.getByTestId('session-exercises')).toHaveTextContent('Single-leg press right · 3 × 10, 45 kg, effort 7');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('"Hold the load" is not said twice when the condition card already says it', () => {
    const props = { clinicId: 'c1', value: [{ name: 'Bike' }], history, injured: 'R' as const, morningAfter: 'sore' as const, readOnly: false, onChange: () => {} };
    const { rerender } = render(<SessionExercises {...props} />);
    expect(screen.getByText(/hold the load today/)).toBeInTheDocument();
    rerender(<SessionExercises {...props} holdSaid />);
    expect(screen.queryByText(/hold the load today/)).toBeNull();
  });
});
