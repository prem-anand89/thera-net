// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { AthleteProfile } from '@/domain/athleteProfile';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';

const updateMock = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock('@/services', () => ({ patientService: { update: (...a: unknown[]) => updateMock(...a) } }));

import { AthleteBlock } from './AthleteBlock';

beforeEach(() => {
  setAclPathwayEnabled(true);
  updateMock.mockClear();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const footballer: AthleteProfile = { sport: 'Football', level: 'state', position: 'Winger', seasonPhase: 'in_season' };

function Harness({
  profile,
  readOnly = false,
  initial,
}: {
  profile: AthleteProfile | null;
  readOnly?: boolean;
  initial?: AssessmentPayloadV14;
}) {
  const [payload, setPayload] = useState(initial ?? emptyPayloadV14());
  return (
    <>
      <AthleteBlock
        payload={payload}
        patient={{ id: 'p1', athleteProfile: profile }}
        onChange={(u) => setPayload(u)}
        readOnly={readOnly}
      />
      <pre data-testid="snap">{JSON.stringify(payload.athleteSnapshot ?? null)}</pre>
    </>
  );
}

describe('AthleteBlock', () => {
  it('is hidden when the patient has no sport', () => {
    render(<Harness profile={null} />);
    expect(screen.queryByTestId('athlete-block')).toBeNull();
  });

  it('shows the patient values live for a footballer', () => {
    render(<Harness profile={footballer} />);
    expect(screen.getByTestId('athlete-block')).toBeTruthy();
    expect((screen.getByLabelText('Sport') as HTMLInputElement).value).toBe('Football');
    expect((screen.getByLabelText('Position') as HTMLInputElement).value).toBe('Winger');
    expect(screen.getByRole('button', { name: 'In season' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('saves leg dominance and shank length into the merged profile, keeping the other fields', async () => {
    render(<Harness profile={footballer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Left' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock.mock.calls[0]).toEqual(['p1', { athleteProfile: { ...footballer, legDominance: 'left' } }]);
    expect(screen.getByTestId('snap').textContent).toContain('"legDominance":"left"');

    const shank = screen.getByLabelText(/Shank length/);
    fireEvent.change(shank, { target: { value: '42.5' } });
    fireEvent.blur(shank);
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    expect(updateMock.mock.calls[1][1]).toEqual({ athleteProfile: { ...footballer, legDominance: 'left', shankLengthCm: 42.5 } });
    expect(await screen.findByText('Saved to the patient')).toBeTruthy();
  });

  it('rejects an out-of-range shank length inline and does not save', () => {
    render(<Harness profile={footballer} />);
    const shank = screen.getByLabelText(/Shank length/);
    fireEvent.change(shank, { target: { value: '500' } });
    fireEvent.blur(shank);
    expect(screen.getByRole('alert').textContent).toContain('between 15 and 80');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('does not save a blank sport', () => {
    render(<Harness profile={footballer} />);
    const sport = screen.getByLabelText('Sport');
    fireEvent.change(sport, { target: { value: '  ' } });
    fireEvent.blur(sport);
    expect(screen.getByRole('alert').textContent).toContain('cannot be blank');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('a read-only note shows the snapshot, not the live profile, and cannot edit', () => {
    const initial = { ...emptyPayloadV14(), athleteSnapshot: { sport: 'Football', level: 'club' as const, legDominance: 'both' as const } };
    render(<Harness profile={{ ...footballer, level: 'national' }} readOnly initial={initial} />);
    expect(screen.getByRole('button', { name: 'Club' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Both' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText('Sport') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText(/Saved to the patient/)).toBeNull();
  });

  it('a read-only note without a snapshot shows nothing', () => {
    render(<Harness profile={footballer} readOnly />);
    expect(screen.queryByTestId('athlete-block')).toBeNull();
  });

  it('a typed field and an immediate chip tap both survive (saves build on the latest profile)', async () => {
    let release: (() => void) | undefined;
    updateMock.mockImplementationOnce(() => new Promise((res) => { release = () => res({}); }));
    render(<Harness profile={footballer} />);
    const shank = screen.getByLabelText('Shank length (cm)');
    fireEvent.change(shank, { target: { value: '38' } });
    fireEvent.blur(shank);
    fireEvent.click(screen.getByRole('button', { name: 'Club' }));
    await waitFor(() => expect(release).toBeDefined());
    release?.();
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    const last = updateMock.mock.calls[1][1] as { athleteProfile: AthleteProfile };
    expect(last.athleteProfile).toMatchObject({ shankLengthCm: 38, level: 'club' });
  });

  it('refuses a long-year target date', () => {
    render(<Harness profile={footballer} />);
    fireEvent.change(screen.getByLabelText('Target event'), { target: { value: 'Final' } });
    fireEvent.change(screen.getByLabelText('Target event date'), { target: { value: '12345-01-01' } });
    expect(screen.getByRole('alert').textContent).toContain('valid date');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('read-only shows the note snapshot even when the patient no longer has a sport', () => {
    const initial = { ...emptyPayloadV14(), athleteSnapshot: footballer };
    render(<Harness profile={null} readOnly initial={initial} />);
    expect(screen.getByTestId('athlete-block')).toBeTruthy();
    expect((screen.getByLabelText('Sport') as HTMLInputElement).value).toBe('Football');
  });
});
