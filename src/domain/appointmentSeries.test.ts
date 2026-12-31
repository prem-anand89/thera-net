import { describe, expect, it } from 'vitest';
import type { Appointment } from './types';
import { appointmentSeries } from './appointmentSeries';

const apt = (id: string, day: string, status = 'confirmed', seriesId: string | null = 's1') =>
  ({ id, seriesId, status, scheduledAt: `2026-12-${day}T05:00:00Z` }) as unknown as Appointment;

describe('appointmentSeries', () => {
  const all = [apt('c', '17'), apt('a', '03', 'completed'), apt('b', '10'), apt('d', '24', 'cancelled'), apt('x', '20', 'confirmed', 's2'), apt('y', '20', 'confirmed', null)];

  it('numbers the session and counts only open sessions from it onward', () => {
    expect(appointmentSeries(all[2], all)).toEqual({ label: 'Session 2 of 4', followingCount: 2 });
    expect(appointmentSeries(all[0], all)).toEqual({ label: 'Session 3 of 4', followingCount: 1 });
  });

  it('is null for a single booking or none', () => {
    expect(appointmentSeries(all[5], all)).toBeNull();
    expect(appointmentSeries(null, all)).toBeNull();
  });
});
