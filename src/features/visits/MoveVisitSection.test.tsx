// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/features/patients/ReferringPatientPicker', () => ({
  ReferringPatientPicker: ({ onChange }: { onChange: (id: string) => void }) => <button type="button" onClick={() => onChange('p2')}>pick p2</button>,
}));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => ({ id: 'p2', name: 'Ravi' }) }));
vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: unknown) => (e as Error).message }));
const askConfirm = vi.fn(async (_o: unknown) => true);
vi.mock('@/lib/notify', () => ({ askConfirm: (o: unknown) => askConfirm(o) }));
const moveVisit = vi.fn(async (_v: string, _p: string) => undefined);
vi.mock('@/services', () => ({ repos: { patients: { list: async () => [] } }, patientService: { moveVisit: (v: string, p: string) => moveVisit(v, p) } }));

import { MoveVisitSection } from './MoveVisitSection';

afterEach(() => { cleanup(); moveVisit.mockClear(); askConfirm.mockClear(); });

describe('MoveVisitSection', () => {
  it('asks first, then moves the visit and tells the editor', async () => {
    const onMoved = vi.fn();
    render(<MoveVisitSection clinicId="c1" visitId="v1" patientId="p1" onMoved={onMoved} />);
    await userEvent.click(screen.getByRole('button', { name: /Move this visit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'pick p2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move visit' }));
    expect(askConfirm).toHaveBeenCalled();
    expect(moveVisit).toHaveBeenCalledWith('v1', 'p2');
    expect(onMoved).toHaveBeenCalled();
  });
  it('moves nothing when the confirmation is declined', async () => {
    askConfirm.mockResolvedValueOnce(false);
    const onMoved = vi.fn();
    render(<MoveVisitSection clinicId="c1" visitId="v1" patientId="p1" onMoved={onMoved} />);
    await userEvent.click(screen.getByRole('button', { name: /Move this visit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'pick p2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move visit' }));
    expect(moveVisit).not.toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
  });
  it('shows the server\'s reason when it refuses', async () => {
    moveVisit.mockRejectedValueOnce(new Error('this visit belongs to a package, so it cannot be moved to another patient'));
    render(<MoveVisitSection clinicId="c1" visitId="v1" patientId="p1" onMoved={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Move this visit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'pick p2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move visit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/package/);
  });
});
