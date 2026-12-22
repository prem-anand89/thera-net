import { describe, expect, it } from 'vitest';
import { splitMissingNotes } from './missingNotes';

const v = (id: string, visitDate: string, clinicalStatus?: 'pending' | 'documented' | 'reviewed') => ({ id, visitDate, clinicalStatus });

describe('splitMissingNotes', () => {
  it('counts only pending visits, splits at the 30-day window (today counted) and orders oldest first', () => {
    const r = splitMissingNotes(
      [
        v('today', '2026-12-01', 'pending'),
        v('edge', '2026-11-02', 'pending'), // 30 days incl. today = from 2 Nov
        v('old', '2026-11-01', 'pending'),
        v('older', '2026-08-15', 'pending'),
        v('done', '2026-11-20', 'documented'),
        v('none', '2026-11-21'),
      ],
      '2026-12-01'
    );
    expect(r.recentIds).toEqual(['edge', 'today']);
    expect(r.olderIds).toEqual(['older', 'old']);
  });

  it('is empty when nothing is pending', () => {
    expect(splitMissingNotes([v('a', '2026-11-30', 'documented')], '2026-12-01')).toEqual({ recentIds: [], olderIds: [] });
  });

  it('window length is adjustable', () => {
    const r = splitMissingNotes([v('a', '2026-11-25', 'pending')], '2026-12-01', 7);
    expect(r.recentIds).toEqual(['a']);
    expect(splitMissingNotes([v('a', '2026-11-24', 'pending')], '2026-12-01', 7).olderIds).toEqual(['a']);
  });
});
