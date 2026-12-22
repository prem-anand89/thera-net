import { describe, expect, it } from 'vitest';
import { sideOptionsFor } from './catalogs';
import { chiefComplaintSentence } from './sentences/chiefComplaint';
import { emptyPayloadV14 } from './catalogs';

describe('sideOptionsFor', () => {
  it('offers Central for the spine only', () => {
    expect(sideOptionsFor('Lumbar Spine')).toEqual(['Left', 'Right', 'Bilateral', 'Central', 'N/A']);
    expect(sideOptionsFor('Cervical Spine')).toContain('Central');
    expect(sideOptionsFor('Knee')).toEqual(['Left', 'Right', 'Bilateral', 'N/A']);
    expect(sideOptionsFor(undefined)).not.toContain('Central');
  });

  it('keeps a recorded Central visible after the region changes', () => {
    expect(sideOptionsFor('Hip', 'Central')).toEqual(['Left', 'Right', 'Bilateral', 'Central', 'N/A']);
  });
});

describe('Central in the complaint sentence', () => {
  it('reads as central lumbar spine pain', () => {
    const p = emptyPayloadV14('enr-1');
    p.chiefComplaint.anatomicalRegion = 'Lumbar Spine';
    p.chiefComplaint.side = 'Central';
    p.chiefComplaint.primaryComplaint = ['Pain'];
    const s = chiefComplaintSentence(p, 'print');
    expect(s).toMatch(/central lumbar spine pain/i);
    expect(s).not.toMatch(/central-sided/i);
  });
});
