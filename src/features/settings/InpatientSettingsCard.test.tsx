// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

let clinic = { id: 'c1', name: 'Clinic' } as Clinic;
const put = vi.fn(async (_row: Clinic) => undefined);
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => clinic, put: (row: Clinic) => put(row) } } }));

import { InpatientSettingsCard } from './InpatientSettingsCard';

beforeEach(() => {
  clinic = { id: 'c1', name: 'Clinic', careLocations: ['clinic', 'ward'], wards: ['ICU'] } as Clinic;
  put.mockClear();
});
afterEach(cleanup);

describe('Inpatient settings', () => {
  it('is not there while Inpatient is off', () => {
    clinic = { ...clinic, careLocations: ['clinic'] };
    const { container } = render(<InpatientSettingsCard onDirtyChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('saves who bills and a new ward together, and leaves the places alone', async () => {
    const dirty = vi.fn();
    render(<InpatientSettingsCard onDirtyChange={dirty} />);
    fireEvent.click(screen.getByRole('radio', { name: /Hospital \/ partner bills inpatients/ }));
    fireEvent.change(screen.getByPlaceholderText(/Add ward or unit/), { target: { value: 'Rehab Wing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ ipBilledByPartner: true, wards: ['ICU', 'Rehab Wing'], careLocations: ['clinic', 'ward'] });
  });
});
