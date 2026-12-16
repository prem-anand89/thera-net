import { beforeEach, describe, expect, it, vi } from 'vitest';

const startWalkIn = vi.fn();
vi.mock('./bookingService', () => ({ bookingService: { startWalkIn: (...a: unknown[]) => startWalkIn(...a) } }));
vi.mock('@/sync/engine', () => ({ syncEngine: { sync: async () => undefined } }));

import { startWalkInSynced } from './walkInStart';

const input = { clinicId: 'c', therapistId: null, patientName: 'A', patientPhone: null, patientId: 'p1' };

beforeEach(() => {
  startWalkIn.mockReset();
});

describe('startWalkInSynced', () => {
  it('returns the id when the first call works', async () => {
    startWalkIn.mockResolvedValue('a1');
    expect(await startWalkInSynced(input, { waitMs: 0 })).toBe('a1');
    expect(startWalkIn).toHaveBeenCalledTimes(1);
  });
  it('retries while the patient is not on the server yet', async () => {
    startWalkIn
      .mockRejectedValueOnce(new Error('This patient is not saved yet. Try again in a moment.'))
      .mockResolvedValue('a2');
    expect(await startWalkInSynced(input, { waitMs: 0 })).toBe('a2');
    expect(startWalkIn).toHaveBeenCalledTimes(2);
  });
  it('gives up after the attempts and shows the server message', async () => {
    startWalkIn.mockRejectedValue(new Error('This patient is not saved yet. Try again in a moment.'));
    await expect(startWalkInSynced(input, { attempts: 2, waitMs: 0 })).rejects.toThrow(/not saved yet/);
    expect(startWalkIn).toHaveBeenCalledTimes(2);
  });
  it('does not retry other errors', async () => {
    startWalkIn.mockRejectedValue(new Error('Not authorized.'));
    await expect(startWalkInSynced(input, { waitMs: 0 })).rejects.toThrow('Not authorized.');
    expect(startWalkIn).toHaveBeenCalledTimes(1);
  });
});
