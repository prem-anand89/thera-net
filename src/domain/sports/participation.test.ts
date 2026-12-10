import { describe, expect, it } from 'vitest';
import { latestParticipation } from './participation';
import type { EpisodeNote } from './episode';

const n = (id: string, date: string, payload: Record<string, unknown> | null): EpisodeNote => ({
  date,
  note: { id, assessmentPayload: payload, updatedAt: `${date}T00:00:00Z` },
});

describe('latestParticipation', () => {
  it('is null when no note asked', () => {
    expect(latestParticipation([])).toBeNull();
    expect(latestParticipation([n('a', '2026-01-01', {}), n('b', '2026-01-02', null)])).toBeNull();
  });
  it('takes the newest note that recorded it, skipping notes that did not ask', () => {
    const ep = [
      n('a', '2026-01-01', { participation: 'out' }),
      n('b', '2026-02-01', { participation: 'modified' }),
      n('c', '2026-03-01', { kind: 'session' }),
    ];
    expect(latestParticipation(ep)).toEqual({ status: 'modified', date: '2026-02-01', noteId: 'b' });
  });
  it('ignores unknown values', () => {
    expect(latestParticipation([n('a', '2026-01-01', { participation: 'sidelined' })])).toBeNull();
  });
});
