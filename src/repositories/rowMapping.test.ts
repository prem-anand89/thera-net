import { describe, expect, it } from 'vitest';
import { domainToRow, rowToDomain } from './rowMapping';
import type { Therapist } from '@/domain/types';

describe('rowMapping (Phase 1.5 Therapist.joinedDate)', () => {
  it('maps therapist joined_date to joinedDate and round-trips back to joined_date', () => {
    const fromServer = rowToDomain<Therapist>({
      id: 'th-1',
      clinic_id: 'c-1',
      name: 'Dr. Anita',
      active: true,
      joined_date: '2026-06-15',
      updated_at: '2026-12-14T00:00:00Z',
    });
    expect(fromServer.joinedDate).toBe('2026-06-15');
    expect(domainToRow({ ...fromServer }).joined_date).toBe('2026-06-15');
  });

  it('omits joined_date when joinedDate is not present on pre-migration Therapist objects', () => {
    const local: Therapist = {
      id: 'th-2',
      clinicId: 'c-1',
      name: 'Dr. Kiran',
      active: true,
      updatedAt: '2026-12-14T00:00:00Z',
    };
    const row = domainToRow({ ...local });
    expect('joined_date' in row).toBe(false);
  });
});
