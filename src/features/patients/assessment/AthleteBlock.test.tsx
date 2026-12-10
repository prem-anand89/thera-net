// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { AthleteProfile } from '@/domain/athleteProfile';
import { setAclPathwayEnabled } from '@/domain/sports/aclSwitch';

const updateMock = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock('@/services', () => ({ patientService: { update: (...a: unknown[]) => updateMock(...a) } }));

import { AthleteBlock } from './AthleteBlock';
import { useShankLengthSave } from './useShankLengthSave';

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

  it('saves leg dominance and sessions per week into the merged profile, keeping the other fields', async () => {
    render(<Harness profile={footballer} />);
    fireEvent.click(screen.getByRole('button', { name: 'Left' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock.mock.calls[0]).toEqual(['p1', { athleteProfile: { ...footballer, legDominance: 'left' } }]);
    expect(screen.getByTestId('snap').textContent).toContain('"legDominance":"left"');

    const sessions = screen.getByLabelText('Sessions / week');
    fireEvent.change(sessions, { target: { value: '4' } });
    fireEvent.blur(sessions);
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    expect(updateMock.mock.calls[1][1]).toEqual({ athleteProfile: { ...footballer, legDominance: 'left', sessionsPerWeek: 4 } });
    expect(await screen.findByText('Saved to the patient')).toBeTruthy();
  });

  it('groups training as "Usual training (before the injury)" and no longer asks matches or shank length', () => {
    render(<Harness profile={{ ...footballer, matchesPerMonth: 3, shankLengthCm: 40 }} />);
    expect(screen.getByText('Usual training (before the injury)')).toBeTruthy();
    expect(screen.getByLabelText('Sessions / week')).toBeTruthy();
    expect(screen.getByLabelText('Hours / week')).toBeTruthy();
    expect(screen.queryByText(/Matches/i)).toBeNull();
    expect(screen.queryByLabelText(/Shank length/)).toBeNull();
  });

  it('keeps an existing matches-per-month and shank length when other fields are saved', async () => {
    render(<Harness profile={{ ...footballer, matchesPerMonth: 3, shankLengthCm: 40 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Left' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock.mock.calls[0][1]).toEqual({ athleteProfile: { ...footballer, matchesPerMonth: 3, shankLengthCm: 40, legDominance: 'left' } });
  });

  it('participation chips store, switch and clear on the note (nothing goes to the patient)', () => {
    render(<Harness profile={footballer} />);
    const group = () => screen.getByRole('group', { name: 'Participation now' });
    const chip = (n: string) => Array.from(group().querySelectorAll('button')).find((b) => b.textContent === n)!;
    fireEvent.click(chip('Modified'));
    expect(chip('Modified').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip('Full training'));
    expect(chip('Modified').getAttribute('aria-pressed')).toBe('false');
    expect(chip('Full training').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip('Full training'));
    expect(chip('Full training').getAttribute('aria-pressed')).toBe('false');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('participation is hidden without an athlete', () => {
    render(<Harness profile={null} />);
    expect(screen.queryByRole('group', { name: 'Participation now' })).toBeNull();
  });

  it('rejects an out-of-range sessions per week inline and does not save', () => {
    render(<Harness profile={footballer} />);
    const shank = screen.getByLabelText('Sessions / week');
    fireEvent.change(shank, { target: { value: '500' } });
    fireEvent.blur(shank);
    expect(screen.getByRole('alert').textContent).toContain('between 0 and 28');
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
    const shank = screen.getByLabelText('Sessions / week');
    fireEvent.change(shank, { target: { value: '3' } });
    fireEvent.blur(shank);
    fireEvent.click(screen.getByRole('button', { name: 'Club' }));
    await waitFor(() => expect(release).toBeDefined());
    release?.();
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    const last = updateMock.mock.calls[1][1] as { athleteProfile: AthleteProfile };
    expect(last.athleteProfile).toMatchObject({ sessionsPerWeek: 3, level: 'club' });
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

describe('Athlete block and shank length share one save queue', () => {
  it('a shank save and an Athlete edit made in quick succession both persist', async () => {
    const profile: AthleteProfile = { sport: 'Netball', level: 'state', position: 'GS' };
    render(<Harness profile={profile} />);
    const { result } = renderHook(() => useShankLengthSave({ id: 'p1', athleteProfile: profile }, vi.fn()));
    result.current.save(41);
    fireEvent.click(screen.getByRole('button', { name: 'In season' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
    const last = updateMock.mock.calls[1]![1] as { athleteProfile: AthleteProfile };
    expect(last.athleteProfile).toMatchObject({ shankLengthCm: 41, seasonPhase: 'in_season', sport: 'Netball' });
    const first = updateMock.mock.calls[0]![1] as { athleteProfile: AthleteProfile };
    expect(first.athleteProfile.shankLengthCm).toBe(41);
  });
});
