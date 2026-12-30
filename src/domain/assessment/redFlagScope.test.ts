import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { diagnosisChips } from './diagnosisSuggestions';
import type { AssessmentPayloadV14 } from './payload';
import { RED_FLAGS, isRedFlagActive, safetyHeaderState, safetyParts, safetySentence } from './sentences/safety';

const asked = (p: AssessmentPayloadV14) => RED_FLAGS.filter((d) => isRedFlagActive(p, d, '')).map((d) => d.id);
const knee = (): AssessmentPayloadV14 => {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  return p;
};
const answerAll = (p: AssessmentPayloadV14) => {
  p.screening.redFlags = Object.fromEntries(asked(p).map((id) => [id, 'No' as const]));
  p.screening.redFlagBulkNegative = true;
  p.statements = { noRedFlagsReviewed: true };
};

describe('red flags are asked for every complaint', () => {
  it('knee main with low back second asks cauda equina, and is not clear until it is answered', () => {
    const p = knee();
    expect(asked(p)).not.toContain('cauda-equina');
    answerAll(p);
    expect(safetyHeaderState(p)).toBe('clear');
    p.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Lumbar Spine' }];
    expect(asked(p)).toContain('cauda-equina');
    expect(safetyHeaderState(p)).toBeUndefined();
    expect(safetyParts(p, 'print')).toMatchObject({ allClear: false, state: 'incomplete', unansweredShort: ['Saddle numbness / bladder or bowel change'] });
    p.screening.redFlags!['cauda-equina'] = 'No';
    expect(safetyHeaderState(p)).toBe('clear');
    p.screening.redFlags!['cauda-equina'] = 'Yes';
    expect(safetyHeaderState(p)).toBe('concern');
  });

  it('reads extra areas, areas of a second complaint and check-up niggles, but not where pain radiates to', () => {
    const p = knee();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    p.chiefComplaint.complaintAreas = ['shoulder', 'neck'];
    expect(asked(p)).toEqual(expect.arrayContaining(['myelopathy', 'dizziness-diplopia']));
    p.chiefComplaint.complaintAreas = ['shoulder'];
    p.chiefComplaint.radiatesTo = ['neck'];
    expect(asked(p)).not.toContain('myelopathy');
    p.chiefComplaint.secondaryComplaints = [{ id: 's', complaintAreas: ['lowBack'] }];
    expect(asked(p)).toContain('cauda-equina');
    const c = emptyPayloadV14();
    c.niggles = [{ region: 'Knee' }];
    expect(asked(c)).not.toContain('dvt');
    c.checkup = true;
    expect(asked(c)).toContain('dvt');
  });

  it('a head complaint in second place asks the headache questions; a face one does not', () => {
    const p = knee();
    p.chiefComplaint.secondaryComplaints = [{ id: 's', region: 'Head / Face', complaintAreas: ['head'] }];
    expect(asked(p)).toContain('thunderclap');
    p.chiefComplaint.secondaryComplaints = [{ id: 's', region: 'Head / Face', complaintAreas: ['face'] }];
    expect(asked(p)).not.toContain('thunderclap');
  });

  it('a second complaint after surgery asks about DVT', () => {
    const p = knee();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    expect(asked(p)).not.toContain('dvt');
    p.chiefComplaint.secondaryComplaints = [{ id: 's', region: 'Elbow', onset: 'Post-Surgical' }];
    expect(asked(p)).toContain('dvt');
  });

  it('a note completed before the rule keeps its questions, header and print', () => {
    const p = knee();
    delete p.screening.redFlagScope;
    answerAll(p);
    const before = safetySentence(p, 'print');
    p.chiefComplaint.secondaryComplaints = [{ id: 's1', region: 'Lumbar Spine' }];
    expect(asked(p)).not.toContain('cauda-equina');
    expect(safetySentence(p, 'print')).toBe(before);
    expect(safetyHeaderState(p)).toBe('clear');
  });
});

it('a positive Thompson test suggests a rupture first', () => {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Ankle / Foot';
  p.objective.specialTests = [{ test: 'Thompson', side: 'R', result: 'Positive' }];
  expect(diagnosisChips(p)[0]).toBe('Achilles tendon rupture');
});
