import { describe, expect, it } from 'vitest';
import { leaveNote, weekPreview } from './weekPreview';

describe('leaveNote', () => {
  it('names a full day, a morning, an afternoon, and both halves as a full day', () => {
    expect(leaveNote([])).toBeNull();
    expect(leaveNote(['full'])).toBe('On leave');
    expect(leaveNote(['am'])).toBe('Morning off');
    expect(leaveNote(['pm'])).toBe('Afternoon off');
    expect(leaveNote(['am', 'pm'])).toBe('On leave');
  });
});

describe('weekPreview', () => {
  it('lists seven days from today with hours, closed days and leave', () => {
    const days = weekPreview({
      today: '2026-12-17',
      workingOn: (d) => (d === '2026-12-18' ? [] : [{ start: 540, end: 960 }]),
      closedOn: (d) => d === '2026-12-20',
      leaveOn: (d) => (d === '2026-12-21' ? ['am'] : []),
    });
    expect(days.map((d) => d.date)).toEqual([
      '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23',
    ]);
    expect(days[0].hours).toBe('9:00 AM – 4:00 PM');
    expect(days[1].hours).toBe('Off');
    expect(days[3].hours).toBe('Closed');
    expect(days[4].leave).toBe('Morning off');
    expect(days[0].leave).toBeNull();
  });
});
