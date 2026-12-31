// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c' }) }));
vi.mock('@/services', () => ({ repos: {} }));
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: () => [
    { id: 'p1', name: 'Asha Rao', mrno: 'AJ-1', phone: '9000012345' },
    { id: 'p2', name: 'Ashok', mrno: 'AJ-2', phone: null },
  ],
}));

import { PatientFinder } from './PatientFinder';

describe('PatientFinder', () => {
  afterEach(cleanup);

  it('opens the patient picked from the list', () => {
    render(<PatientFinder look="icon" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'ash' } });
    fireEvent.submit(box.closest('form')!);
    expect(navigate).not.toHaveBeenCalled(); // two people match, so Enter picks nobody
    fireEvent.click(screen.getByRole('button', { name: /Asha Rao/ }));
    expect(navigate).toHaveBeenCalledWith({ to: '/patients/$patientId', params: { patientId: 'p1' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when nobody matches', () => {
    render(<PatientFinder look="bar" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zz' } });
    expect(screen.getByText(/No patient found/)).toBeInTheDocument();
  });
});
