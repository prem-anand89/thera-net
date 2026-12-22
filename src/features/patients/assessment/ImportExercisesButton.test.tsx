// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const perms = vi.hoisted(() => ({ canUseExercises: true }));
const online = vi.hoisted(() => ({ value: true }));
const listPatientPrograms = vi.hoisted(() => vi.fn());
const listTemplates = vi.hoisted(() => vi.fn());
const listCachedExercises = vi.hoisted(() => vi.fn());

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/features/hep/useHepData', () => ({ clinicToday: () => '2026-12-07', useOnline: () => online.value }));
vi.mock('@/services/hepService', () => ({ hepService: { listPatientPrograms, listTemplates, listCachedExercises } }));

import { ImportExercisesButton } from './ImportExercisesButton';

const item = (title: string, extra: Record<string, unknown> = {}) => ({
  id: title, title, sourceExerciseId: `lib-${title}`, phase: 'strengthening', sets: 3, reps: 10, holdSeconds: null, durationSeconds: null,
  doseType: 'reps', sessionsPerDay: 1, specialInstructions: '', sortOrder: 0, removedOn: null, ...extra,
});
const bundle = (status: string, items: unknown[]) => ({ program: { status, items } });

beforeEach(() => {
  perms.canUseExercises = true;
  online.value = true;
  listPatientPrograms.mockReset().mockResolvedValue([bundle('active', [item('Bridge'), item('Cat-Camel', { phase: 'mobility', sortOrder: 1 })])]);
  listTemplates.mockReset().mockResolvedValue([{ id: 't1', title: 'Knee week 1', items: [item('Quad Sets', { phase: 'strengthening' })] }]);
  listCachedExercises.mockReset().mockResolvedValue([
    {
      id: 'ex-1',
      clinicId: 'c1',
      title: 'Clamshells',
      otherNames: [],
      bodyRegion: 'Hip',
      alsoRegions: [],
      equipment: [],
      phase: 'strengthening',
      positions: [],
      instructions: '',
      mediaType: 'none',
      mediaKeys: [],
      mediaCaptions: [],
      thumbKey: null,
      doseType: 'reps',
      defaultSets: 3,
      defaultReps: 15,
      defaultHoldSeconds: null,
      defaultDurationSeconds: null,
      defaultSessionsPerDay: 1,
    },
  ]);
});
afterEach(cleanup);

async function openDialog(existing: Array<{ name: string }> = []) {
  const onImport = vi.fn();
  render(<ImportExercisesButton patientId="p1" existing={existing} onImport={onImport} />);
  fireEvent.click(screen.getByRole('button', { name: 'Import exercises' }));
  await screen.findByTestId('import-candidates');
  return onImport;
}

describe('ImportExercisesButton', () => {
  it('lists the current program with everything ticked, and adds the ticked ones marked for HEP under their treatment', async () => {
    const onImport = await openDialog();
    const list = screen.getByTestId('import-candidates');
    expect(within(list).getAllByRole('checkbox')).toHaveLength(2);
    fireEvent.click(within(list).getAllByRole('checkbox')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 exercise' }));
    expect(onImport).toHaveBeenCalledWith([
      { type: 'Strengthening (general)', line: { name: 'Bridge', exerciseId: 'lib-Bridge', sets: 3, reps: 10, home: { frequency: 'Daily' } } },
    ]);
  });

  it('leaves out exercises already listed in the note', async () => {
    await openDialog([{ name: 'bridge' }]);
    const boxes = within(screen.getByTestId('import-candidates')).getAllByRole('checkbox');
    expect(boxes[0]).toBeDisabled();
    expect(boxes[0]).not.toBeChecked();
    expect(screen.getByText('already listed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 1 exercise' })).toBeInTheDocument();
  });

  it('a template brings its exercises unmarked', async () => {
    const onImport = await openDialog();
    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    await waitFor(() => expect(screen.getByText('Quad Sets')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 exercise' }));
    const [lines] = onImport.mock.calls[0];
    expect(lines).toHaveLength(1);
    expect(lines[0].line.name).toBe('Quad Sets');
    expect(lines[0].line.home).toBeUndefined();
  });

  it('imports from the Exercise library with search and saved default dose (unmarked)', async () => {
    const onImport = await openDialog();
    fireEvent.click(screen.getByRole('tab', { name: 'Exercise library' }));
    const search = screen.getByLabelText('Search exercise library');
    fireEvent.change(search, { target: { value: 'hip' } });
    const list = screen.getByTestId('import-candidates');
    expect(within(list).getByText('Clamshells')).toBeInTheDocument();
    // Starts unticked
    const box = within(list).getByRole('checkbox');
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 exercise' }));
    expect(onImport).toHaveBeenCalledWith([
      {
        type: 'Strengthening (general)',
        line: { name: 'Clamshells', exerciseId: 'ex-1', sets: 3, reps: 15 },
      },
    ]);
  });

  it('defaults to Templates when there is no current program, and shows the empty message on the Current program tab', async () => {
    listPatientPrograms.mockResolvedValue([bundle('completed', [item('Old')])]);
    render(<ImportExercisesButton patientId="p1" existing={[]} onImport={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import exercises' }));
    await screen.findByTestId('import-candidates');
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Current program' }));
    expect(screen.getByText('This patient has no current home program.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 0 exercises' })).toBeDisabled();
  });

  it('is hidden offline and without exercise access', () => {
    online.value = false;
    const { container, rerender } = render(<ImportExercisesButton patientId="p1" existing={[]} onImport={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    online.value = true;
    perms.canUseExercises = false;
    rerender(<ImportExercisesButton patientId="p1" existing={[]} onImport={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
