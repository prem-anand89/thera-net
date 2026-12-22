import { describe, expect, it } from 'vitest';
import { alsoAssessChips } from './regionNeighbours';

describe('alsoAssessChips', () => {
  it('uses the area neighbours when given, skipping regions already open', () => {
    expect(
      alsoAssessChips({ primary: 'Ankle / Foot', secondary: [], past: [], examined: [], neighbours: ['Knee'] }),
    ).toEqual([{ region: 'Knee', reason: 'neighbour' }]);
    expect(
      alsoAssessChips({ primary: 'Shoulder', secondary: [], past: [], examined: ['Cervical Spine'], neighbours: ['Cervical Spine', 'Elbow'] }),
    ).toEqual([{ region: 'Elbow', reason: 'neighbour' }]);
  });
  it('secondary complaints and past surgery come before neighbours', () => {
    const chips = alsoAssessChips({
      primary: 'Knee',
      secondary: ['Hip'],
      past: [{ region: 'Ankle / Foot', kind: 'surgery' }],
      examined: [],
      neighbours: ['Hip', 'Lumbar Spine'],
    });
    expect(chips.map((c) => c.reason)).toEqual(['secondary', 'surgery', 'neighbour']);
    expect(chips.map((c) => c.region)).toEqual(['Hip', 'Ankle / Foot', 'Lumbar Spine']);
  });

  it('offers an ongoing past pain region with its own reason', () => {
    const chips = alsoAssessChips({
      primary: 'Lumbar Spine',
      secondary: [],
      past: [{ region: 'Shoulder', kind: 'pain' }],
      examined: [],
      neighbours: [],
    });
    expect(chips).toEqual([{ region: 'Shoulder', reason: 'pain' }]);
  });
});
