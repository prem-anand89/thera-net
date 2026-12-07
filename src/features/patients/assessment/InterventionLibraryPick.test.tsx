// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClinicContext } from '@/app/clinicContext';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { Clinic } from '@/domain/types';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { InterventionSection } from './InterventionSection';

const listCachedExercises = vi.hoisted(() => vi.fn());
vi.mock('@/services/hepService', () => ({ hepService: { listCachedExercises } }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canUseExercises: true }) }));

const clinic = { id: 'c1', name: 'Test Clinic', timezone: 'UTC' } as unknown as Clinic;
const bridge = {
  id: 'lib-1', title: 'Bridge', otherNames: [], doseType: 'hold', defaultSets: 3, defaultReps: 10, defaultHoldSeconds: 5,
  defaultDurationSeconds: null, defaultSessionsPerDay: 1,
};

function Harness() {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => emptyPayloadV14());
  return (
    <ClinicContext.Provider value={clinic}>
      <AssessmentUndoProvider>
        <InterventionSection payload={payload} previous={null} usual={null} onChange={(u) => setPayload(u)} readOnly={false} />
        <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
      </AssessmentUndoProvider>
    </ClinicContext.Provider>
  );
}

afterEach(cleanup);

describe('InterventionSection: picking a library exercise', () => {
  it('fills the exercise line with the dose saved in the library', async () => {
    listCachedExercises.mockResolvedValue([bridge]);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    const name = screen.getByLabelText('Strengthening (general) exercise 1 name');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Brid' } });
    fireEvent.click(await within(await screen.findByTestId('exercise-name-suggestions')).findByRole('button', { name: 'Bridge' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0]).toEqual({ name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10, hold: 5 });
  });

  it('leaves numbers already typed alone', async () => {
    listCachedExercises.mockResolvedValue([bridge]);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 sets'), { target: { value: '5' } });
    const name = screen.getByLabelText('Strengthening (general) exercise 1 name');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Brid' } });
    fireEvent.click(await within(await screen.findByTestId('exercise-name-suggestions')).findByRole('button', { name: 'Bridge' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0]).toEqual({ name: 'Bridge', exerciseId: 'lib-1', sets: 5, reps: 10, hold: 5 });
  });

  it('editing the name afterwards drops the library id', async () => {
    listCachedExercises.mockResolvedValue([bridge]);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Strengthening' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add dose for Strengthening (general)' }));
    const name = screen.getByLabelText('Strengthening (general) exercise 1 name');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Brid' } });
    fireEvent.click(await within(await screen.findByTestId('exercise-name-suggestions')).findByRole('button', { name: 'Bridge' }));
    fireEvent.change(screen.getByLabelText('Strengthening (general) exercise 1 name'), { target: { value: 'Bridge on ball' } });
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.treatment.interventionDosage?.[0].exercises?.[0].exerciseId).toBeUndefined();
  });
});
