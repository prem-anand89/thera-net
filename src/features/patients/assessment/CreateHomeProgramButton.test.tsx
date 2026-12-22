// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const perms = vi.hoisted(() => ({ canUseExercises: true }));
const online = vi.hoisted(() => ({ value: true }));
const hep = vi.hoisted(() => ({ listCachedExercises: vi.fn(), listPatientPrograms: vi.fn() }));
const sheetProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));
const formProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/features/hep/useHepData', () => ({ clinicToday: () => '2026-12-07', useOnline: () => online.value }));
vi.mock('@/services/hepService', () => ({ hepService: hep }));
vi.mock('@/features/hep/ProgramSheet', () => ({
  ProgramSheet: (p: Record<string, unknown>) => {
    sheetProps.last = p;
    return p.open ? (
      <div data-testid={`sheet-${p.mode as string}`}>
        <button type="button" onClick={() => (p.onSaved as () => void)()}>
          save-sheet
        </button>
      </div>
    ) : null;
  },
}));
vi.mock('@/features/hep/ExerciseForm', () => ({
  ExerciseForm: (p: Record<string, unknown>) => {
    formProps.last = p;
    return p.open ? (
      <button
        type="button"
        onClick={() =>
          (p.onSaved as (id: string, saved: unknown) => void)('new-id', {
            id: 'new-id', title: p.initialTitle, otherNames: [], bodyRegion: 'Knee', equipment: [], phase: 'other', instructions: '',
            mediaType: 'none', mediaKeys: [], mediaCaptions: [], doseType: 'reps', defaultSets: 2, defaultReps: 10, defaultHoldSeconds: null,
            defaultDurationSeconds: null, defaultRestSeconds: 30, defaultSessionsPerDay: 1, side: 'both', stopIf: '',
          })
        }
      >
        save-form
      </button>
    ) : null;
  },
}));

import { CreateHomeProgramButton } from './CreateHomeProgramButton';

const ex = (id: string, title: string) => ({
  id, title, otherNames: [], bodyRegion: 'Knee', equipment: [], phase: 'strengthening', instructions: '', mediaType: 'none', mediaKeys: [],
  mediaCaptions: [], doseType: 'reps', defaultSets: 2, defaultReps: 10, defaultHoldSeconds: null, defaultDurationSeconds: null,
  defaultRestSeconds: 30, defaultSessionsPerDay: 1, side: 'both', stopIf: '',
});
const programWith = (ids: string[]) => ({
  program: { id: 'pg', patientId: 'p1', status: 'active', items: ids.map((id) => ({ sourceExerciseId: id, removedOn: null })) },
});

beforeEach(() => {
  perms.canUseExercises = true;
  online.value = true;
  hep.listCachedExercises.mockReset().mockResolvedValue([ex('a', 'Bridge'), ex('b', 'Clamshell')]);
  hep.listPatientPrograms.mockReset().mockResolvedValue([]);
  sheetProps.last = null;
  formProps.last = null;
});
afterEach(cleanup);

const open = async (lines: { name: string }[], over: Partial<React.ComponentProps<typeof CreateHomeProgramButton>> = {}) => {
  const onLink = vi.fn();
  render(<CreateHomeProgramButton patientId="p1" lines={lines} startDate="2026-12-05" canLink onLink={onLink} {...over} />);
  fireEvent.click(screen.getByRole('button', { name: 'Create home program' }));
  await screen.findByTestId('home-program-summary');
  return onLink;
};

describe('CreateHomeProgramButton', () => {
  it('opens the program sheet as a new program with the matched exercises, then saves their library ids back', async () => {
    const onLink = await open([{ name: 'bridge' }, { name: 'Clamshell' }]);
    expect(screen.getByTestId('home-program-summary')).toHaveTextContent('2 exercises will be put in a new home program.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByTestId('sheet-new')).toBeInTheDocument();
    expect(sheetProps.last).toMatchObject({ mode: 'new', patientId: 'p1', startDate: '2026-12-05' });
    expect((sheetProps.last?.addItems as { sourceExerciseId: string }[]).map((i) => i.sourceExerciseId)).toEqual(['a', 'b']);
    fireEvent.click(screen.getByRole('button', { name: 'save-sheet' }));
    expect(onLink).toHaveBeenCalledWith({ bridge: 'a', clamshell: 'b' });
  });

  it('adds to the current program and counts what is already on it', async () => {
    hep.listPatientPrograms.mockResolvedValue([programWith(['a'])]);
    await open([{ name: 'Bridge' }, { name: 'Clamshell' }]);
    expect(screen.getByTestId('home-program-summary')).toHaveTextContent('1 exercise will be added to the current home program. 1 already on it.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByTestId('sheet-edit')).toBeInTheDocument();
    expect((sheetProps.last?.addItems as unknown[]).length).toBe(1);
  });

  it('lists exercises not in the library and adds one to the library and the program', async () => {
    await open([{ name: 'Bridge' }, { name: 'Mystery drill' }]);
    expect(screen.getByText(/Not in your exercise library \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to library' }));
    expect(formProps.last).toMatchObject({ initialTitle: 'Mystery drill', saveLabel: 'Save to library' });
    fireEvent.click(await screen.findByRole('button', { name: 'save-form' }));
    await waitFor(() => expect(screen.queryByText(/Not in your exercise library/)).toBeNull());
    expect(screen.getByTestId('home-program-summary')).toHaveTextContent('2 exercises');
  });

  it('does not save library ids back when the note is locked, and is hidden offline or without access', async () => {
    const onLink = await open([{ name: 'Bridge' }], { canLink: false });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'save-sheet' }));
    expect(onLink).not.toHaveBeenCalled();
    cleanup();
    online.value = false;
    const { container } = render(<CreateHomeProgramButton patientId="p1" lines={[{ name: 'Bridge' }]} canLink onLink={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks for exercises first when there are none that count', async () => {
    render(<CreateHomeProgramButton patientId="p1" lines={[{ name: '  ' }]} canLink onLink={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create home program' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Add home exercises first.');
  });
});
