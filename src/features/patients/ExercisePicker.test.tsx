// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { SessionExercise } from '@/domain/sessionExercises';
import type { GoalRow } from '@/domain/sports/goals';
import { ExercisePicker } from './ExercisePicker';

const goal = (gateId: string, label: string, state: GoalRow['state']): GoalRow =>
  ({ gateId, label, need: '', earlier: false, state, notes: [], input: { kind: 'tests', tests: [] }, ticked: false });
const onAdd = vi.fn<(l: SessionExercise[]) => void>();
const base = {
  pathway: { kind: 'aclr', status: 'active', side: 'R', surgeryDate: '2026-08-01', graft: 'hamstring', phase: 2, templateVersion: 'x', attachedAt: '2026-08-01' } as const,
  phaseName: 'Strength and control',
  goals: [goal('endurance', 'Leg endurance', 'not_yet'), goal('squat', 'Single-leg squat', 'todo'), goal('extension', 'Full knee extension', 'met'), { ...goal('flexion', 'Knee flexion', 'todo'), earlier: true }],
  focus: null, today: '2026-09-26', list: [{ name: 'Squats' }], run: null, therapistId: 'th-1', onAdd, onClose: vi.fn(),
  history: [{ date: '2026-09-23', exercises: [{ name: 'Single-leg press', side: 'R' as const, sets: 3, reps: 10, load: '40 kg', effort: 6 }] }],
  usual: [{ name: 'Hip thrust', sets: 3, reps: 10, times: 4 }, { name: 'Single-leg press', sets: 2, reps: 15, times: 2 }],
};
beforeEach(() => { localStorage.clear(); onAdd.mockClear(); });
afterEach(cleanup);
const region = (name: string) => screen.getByRole('region', { name });
const tick = (where: HTMLElement, name: string) => fireEvent.click(within(where).getByRole('checkbox', { name }));

describe('ExercisePicker', () => {
  it('usual first; this patient’s own dose wins over the usual and the suggested one', () => {
    render(<ExercisePicker {...base} />);
    const usual = region('Your usual in this phase');
    expect(usual).toHaveTextContent('3 × 10 · used 4 times');
    expect(usual).toHaveTextContent('This patient, 23/09: 3 × 10, 40 kg');
    tick(usual, 'Hip thrust');
    tick(region('Single-leg squat'), 'Single-leg press');
    // The same exercise is one tick wherever it is listed.
    expect(within(usual).getByRole('checkbox', { name: 'Single-leg press' })).toBeChecked();
    tick(region('Leg endurance'), 'Side bridge');
    fireEvent.click(screen.getByRole('button', { name: 'Add 3 exercises' }));
    expect(onAdd).toHaveBeenCalledWith([
      { name: 'Hip thrust', sets: 3, reps: 10 },
      { name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '40 kg' },
      { name: 'Side bridge', side: 'R', sets: 2, hold: 20 },
    ]);
  });

  it('shows goals not met, cautions, and what is on today’s list; a met or unchecked earlier goal is left out', () => {
    render(<ExercisePicker {...base} />);
    expect(screen.queryByRole('region', { name: 'Knee flexion' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Full knee extension' })).toBeNull();
    expect(region('Leg endurance')).toHaveTextContent('Hamstring graft: keep it light until about month 4');
    const also = region('Also in this phase');
    expect(within(also).getByRole('checkbox', { name: 'Squats' })).toBeDisabled();
    expect(also).toHaveTextContent('On today’s list');
    expect(within(also).queryByRole('checkbox', { name: 'Side bridge' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('suggestions stay hidden for this therapist, except for the goal it was opened from', () => {
    const { unmount } = render(<ExercisePicker {...base} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide suggestions' }));
    expect(screen.queryByRole('region', { name: 'Leg endurance' })).toBeNull();
    unmount();
    const again = render(<ExercisePicker {...base} focus="squat" />);
    expect(region('Single-leg squat')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Leg endurance' })).toBeNull();
    again.unmount();
    render(<ExercisePicker {...base} therapistId="th-2" />);
    expect(region('Leg endurance')).toBeInTheDocument();
  });

  it('running: the suggested level, the others on a tap, and only the reason while it is closed', () => {
    const { unmount } = render(<ExercisePicker {...base} run={{ open: true, level: 3, why: 'Level 2 last time went well', notes: ['Not met: Swelling'] }} />);
    const run = region('Return to running');
    expect(run).toHaveTextContent('Walk-run level 3 (run 3 min, walk 2 min)5 × 5 min');
    expect(run).toHaveTextContent('Not met: Swelling');
    expect(within(run).getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(within(run).getByRole('button', { name: 'All levels' }));
    expect(within(run).getAllByRole('checkbox')).toHaveLength(6);
    unmount();
    render(<ExercisePicker {...base} run={{ open: false, level: 1, why: '', notes: ['Quad strength first'] }} />);
    expect(within(region('Return to running')).queryByRole('checkbox')).toBeNull();
  });
});
