import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { keyFindings } from './keyFindings';

describe('keyFindings — secondary complaints', () => {
  it('names a secondary complaint with its own side beside the main one', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Shoulder', side: 'Left' }];
    const subj = keyFindings(p).filter((f) => f.kind === 'subj').map((f) => f.text);
    expect(subj).toHaveLength(2);
    expect(subj[1].startsWith('L ')).toBe(true);
  });
});
