// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClinicContext } from '@/app/clinicContext';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { Clinic } from '@/domain/types';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { InterventionSection } from './InterventionSection';

const listCachedExercises = vi.hoisted(() => vi.fn());
const listPatientPrograms = vi.hoisted(() => vi.fn());
const listTemplates = vi.hoisted(() => vi.fn());
vi.mock('@/services/hepService', () => ({ hepService: { listCachedExercises, listPatientPrograms, listTemplates } }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canUseExercises: true }) }));
vi.mock('@/features/hep/ProgramSheet', () => ({ ProgramSheet: () => null }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }));

const clinic = { id: 'c1', name: 'Test Clinic', timezone: 'UTC' } as unknown as Clinic;
const item = (title: string, extra: Record<string, unknown> = {}) => ({
  id: title, title, sourceExerciseId: `lib-${title}`, phase: 'strengthening', sets: 3, reps: 10, holdSeconds: null, durationSeconds: null,
  doseType: 'reps', sessionsPerDay: 1, specialInstructions: '', sortOrder: 0, removedOn: null, ...extra,
});

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <ClinicContext.Provider value={clinic}>
      <AssessmentUndoProvider>
        <InterventionSection
          payload={payload}
          previous={null}
          usual={null}
          patientId="p1"
          visitDate="2026-12-07"
          onChange={(u) => setPayload(u)}
          readOnly={false}
        />
        <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
      </AssessmentUndoProvider>
    </ClinicContext.Provider>
  );
}

function noteWithExercises(lines: Array<Record<string, unknown>>): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.treatment.interventionDosage = [{ category: 'Therapeutic exercise', type: 'Strengthening (general)', exercises: lines as never }];
  return p;
}

beforeEach(() => {
  listCachedExercises.mockReset().mockResolvedValue([]);
  listTemplates.mockReset().mockResolvedValue([]);
  listPatientPrograms.mockReset().mockResolvedValue([
    { program: { status: 'active', items: [item('Bridge'), item('Cat-Camel', { phase: 'mobility', sortOrder: 1 })] } },
  ]);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(cleanup);

describe('InterventionSection with the patient\'s home program', () => {
  it('a marked line that is on the current program reads "In program"; one that is not reads "For HEP"', async () => {
    render(
      <Harness
        initial={noteWithExercises([
          { name: 'Bridge', exerciseId: 'lib-Bridge', home: {} },
          { name: 'Clamshell', home: {} },
        ])}
      />,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: '✓ In program' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '✓ For HEP' })).toBeInTheDocument();
  });

  it('shows Review and save to HEP only when a line is marked', async () => {
    const { unmount } = render(<Harness initial={noteWithExercises([{ name: 'Clamshell' }])} />);
    await screen.findByRole('button', { name: 'Import exercises' });
    expect(screen.queryByRole('button', { name: 'Review and save to HEP' })).toBeNull();
    unmount();
    render(<Harness initial={noteWithExercises([{ name: 'Clamshell', home: {} }])} />);
    expect(await screen.findByRole('button', { name: 'Review and save to HEP' })).toBeInTheDocument();
  });

  it('Import puts the program exercises under their treatments, marked, and skips ones already listed', async () => {
    render(<Harness initial={noteWithExercises([{ name: 'Bridge', exerciseId: 'lib-Bridge' }])} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Import exercises' }));
    const list = await screen.findByTestId('import-candidates');
    expect(within(list).getByText('already listed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 exercise' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    const rom = p.treatment.interventionDosage?.find((d) => d.type === 'ROM exercises');
    expect(rom?.exercises).toEqual([{ name: 'Cat-Camel', exerciseId: 'lib-Cat-Camel', sets: 3, reps: 10, home: { frequency: 'Daily' } }]);
    expect(p.treatment.interventionDosage?.find((d) => d.type === 'Strengthening (general)')?.exercises).toHaveLength(1);
  });

  it('shows the Home Program doorway for a permitted online user', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    expect(await screen.findByTestId('home-program-note-line')).toBeInTheDocument();
  });
});
