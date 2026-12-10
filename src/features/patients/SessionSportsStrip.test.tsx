// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParticipationStatus } from '@/domain/sports/participation';

const updateMock = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/services', () => ({ patientService: { update: (...a: unknown[]) => updateMock(...a) } }));

import { useShankLengthSave } from './assessment/useShankLengthSave';
import { SessionSportsStrip } from './SessionSportsStrip';

afterEach(() => {
  cleanup();
  updateMock.mockClear();
});

function Harness() {
  const [w, setW] = useState<number | undefined>();
  const [p, setP] = useState<ParticipationStatus | undefined>();
  return (
    <>
      <SessionSportsStrip weightKg={w} participation={p} readOnly={false} onWeight={setW} onParticipation={setP} />
      <pre data-testid="out">{JSON.stringify({ w, p })}</pre>
    </>
  );
}

describe('SessionSportsStrip', () => {
  it('stores weight as a number and clears it when emptied', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Weight today (kg)'), { target: { value: '71.5' } });
    fireEvent.blur(screen.getByLabelText('Weight today (kg)'));
    expect(screen.getByTestId('out').textContent).toBe('{"w":71.5}');
    fireEvent.change(screen.getByLabelText('Weight today (kg)'), { target: { value: '' } });
    fireEvent.blur(screen.getByLabelText('Weight today (kg)'));
    expect(screen.getByTestId('out').textContent).toBe('{}');
  });
  it('validates on blur, not while typing', () => {
    render(<Harness />);
    const box = screen.getByLabelText('Weight today (kg)');
    fireEvent.change(box, { target: { value: '1' } }); // on the way to 72: below the minimum, but no message yet
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('out').textContent).toBe('{}');
    fireEvent.change(box, { target: { value: '72' } });
    fireEvent.blur(box);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('out').textContent).toBe('{"w":72}');
  });
  it('refuses an implausible weight', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Weight today (kg)'), { target: { value: '900' } });
    fireEvent.blur(screen.getByLabelText('Weight today (kg)'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('out').textContent).toBe('{}');
  });
  it('participation chips set, switch and clear on a second tap', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Modified' }));
    expect(screen.getByTestId('out').textContent).toBe('{"p":"modified"}');
    fireEvent.click(screen.getByRole('button', { name: 'Modified' }));
    expect(screen.getByTestId('out').textContent).toBe('{}');
  });
});

describe('useShankLengthSave', () => {
  it('saves the shank length to the athlete profile and updates the note snapshot', async () => {
    const onChange = vi.fn();
    const profile = { sport: 'Football', level: 'state' as const, position: 'Winger' };
    const { result } = renderHook(() => useShankLengthSave({ id: 'p1', athleteProfile: profile }, onChange));
    result.current.save(41);
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('p1', { athleteProfile: { ...profile, shankLengthCm: 41 } }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
  });
  it('does nothing when the patient has no athlete profile', () => {
    const { result } = renderHook(() => useShankLengthSave({ id: 'p1', athleteProfile: null }, vi.fn()));
    result.current.save(41);
    expect(updateMock).not.toHaveBeenCalled();
  });
  it('returns the failure as an error message instead of swallowing it', async () => {
    updateMock.mockRejectedValueOnce(new Error('network down'));
    const profile = { sport: 'Rugby', level: 'state' as const };
    const { result } = renderHook(() => useShankLengthSave({ id: 'p-fail', athleteProfile: profile }, vi.fn()));
    result.current.save(40);
    await waitFor(() => expect(result.current.error).toBeTruthy());
  });
});
