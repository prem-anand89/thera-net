// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const perms = vi.hoisted(() => ({ canUseExercises: true }));
const online = vi.hoisted(() => ({ value: true }));
const listPatientPrograms = vi.hoisted(() => vi.fn());

vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/features/hep/useHepData', () => ({ clinicToday: () => '2026-12-07', useOnline: () => online.value }));
vi.mock('@/services/hepService', () => ({ hepService: { listPatientPrograms } }));

import { ImportHomeProgramButton } from './ImportHomeProgramButton';

const item = (title: string, extra: Record<string, unknown> = {}) => ({
  id: title, title, sourceExerciseId: `lib-${title}`, sets: 3, reps: 10, holdSeconds: null, durationSeconds: null, doseType: 'reps',
  sessionsPerDay: 1, specialInstructions: '', sortOrder: 0, removedOn: null, ...extra,
});
const bundle = (status: string, items: unknown[]) => ({ program: { status, items } });

beforeEach(() => {
  perms.canUseExercises = true;
  online.value = true;
  listPatientPrograms.mockReset();
});
afterEach(cleanup);

describe('ImportHomeProgramButton', () => {
  it('adds the current program\'s exercises and says how many', async () => {
    listPatientPrograms.mockResolvedValue([bundle('completed', [item('Old')]), bundle('active', [item('Bridge'), item('Squat')])]);
    const onImport = vi.fn();
    render(<ImportHomeProgramButton patientId="p1" existing={[{ name: 'Bridge' }]} onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from home program' }));
    await waitFor(() => expect(onImport).toHaveBeenCalled());
    expect(onImport.mock.calls[0][0].map((l: { name: string }) => l.name)).toEqual(['Bridge', 'Squat']);
    expect(await screen.findByRole('status')).toHaveTextContent('Added 1 exercise, 1 already listed.');
  });

  it('says so when there is no current program or nothing new', async () => {
    listPatientPrograms.mockResolvedValue([bundle('completed', [item('Old')])]);
    const onImport = vi.fn();
    const { rerender } = render(<ImportHomeProgramButton patientId="p1" existing={[]} onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from home program' }));
    expect(await screen.findByRole('status')).toHaveTextContent('no current home program');
    listPatientPrograms.mockResolvedValue([bundle('active', [item('Bridge')])]);
    rerender(<ImportHomeProgramButton patientId="p1" existing={[{ name: 'Bridge' }]} onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import from home program' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('already listed here'));
    expect(onImport).not.toHaveBeenCalled();
  });

  it('is hidden offline and without exercise access', () => {
    online.value = false;
    const { container, rerender } = render(<ImportHomeProgramButton patientId="p1" existing={[]} onImport={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    online.value = true;
    perms.canUseExercises = false;
    rerender(<ImportHomeProgramButton patientId="p1" existing={[]} onImport={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
