// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const clinicRef = { current: { id: 'c1', name: 'Beyond Mechanics', hrEnabled: false } as { id: string; name: string; hrEnabled?: boolean } };
let canHr = true;
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ can: () => canHr }) }));
let admin = true;
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: admin }) }));
const getClinic = vi.fn();
const putClinic = vi.fn();
vi.mock('@/services', () => ({ repos: { clinics: { get: (...a: unknown[]) => getClinic(...a), put: (...a: unknown[]) => putClinic(...a) } } }));

import { HrModuleSection } from './HrModuleSection';

beforeEach(() => {
  canHr = true;
  admin = true;
  getClinic.mockReset();
  putClinic.mockReset();
});
afterEach(cleanup);

const sw = () => screen.getByRole('switch', { name: /Enable HR & Expenses module/ });

describe('HR & Expenses switch while HR is still being built', () => {
  it('the testing clinics can switch it on', () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: false };
    render(<HrModuleSection />);
    expect(sw()).toBeEnabled();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });

  it('any other clinic sees it disabled with Coming soon', () => {
    clinicRef.current = { id: 'c2', name: 'Apex Physio', hrEnabled: false };
    render(<HrModuleSection />);
    expect(sw()).toBeDisabled();
    expect(sw()).not.toBeChecked();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
  });

  it('a clinic outside the list that already has HR on keeps it and can turn it off', () => {
    clinicRef.current = { id: 'c3', name: 'Apex Physio', hrEnabled: true };
    render(<HrModuleSection />);
    expect(sw()).toBeChecked();
    expect(sw()).toBeEnabled();
    expect(screen.queryByText('Coming soon')).toBeNull();
  });
});

describe('Attendance settings', () => {
  const lateAfter = () => screen.getByLabelText(/Late after/);
  const save = () => screen.getByRole('button', { name: 'Save attendance settings' });

  it('changing Late after to 5 saves attendanceLateGraceMin: 5', async () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    getClinic.mockResolvedValue({ ...clinicRef.current });
    render(<HrModuleSection />);
    fireEvent.change(lateAfter(), { target: { value: '5' } });
    fireEvent.click(save());
    await waitFor(() => expect(putClinic).toHaveBeenCalledTimes(1));
    expect(putClinic.mock.calls[0][0]).toMatchObject({
      attendanceLateGraceMin: 5,
      attendanceBufferMin: 30,
      attendanceLastChanceMin: 120,
    });
  });

  it('75 shows the range message and does not save', async () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    getClinic.mockResolvedValue({ ...clinicRef.current });
    render(<HrModuleSection />);
    fireEvent.change(lateAfter(), { target: { value: '75' } });
    fireEvent.click(save());
    expect(await screen.findByText('Between 0 and 60 minutes')).toBeInTheDocument();
    expect(putClinic).not.toHaveBeenCalled();
  });

  it('is hidden when HR is off or the viewer is not an admin', () => {
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: false };
    const { unmount } = render(<HrModuleSection />);
    expect(screen.queryByLabelText(/Late after/)).toBeNull();
    unmount();
    clinicRef.current = { id: 'c1', name: 'Beyond Mechanics', hrEnabled: true };
    admin = false;
    render(<HrModuleSection />);
    expect(screen.queryByLabelText(/Late after/)).toBeNull();
  });
});
