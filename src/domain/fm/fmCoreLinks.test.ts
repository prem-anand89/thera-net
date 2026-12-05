import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { buildFreshAssessment } from '../assessment/freshAssessment';
import type { ConsultationNote } from '../types';
import { episodeFmVisits } from './fmEpisode';
import { readFm, withFm } from './fmPayload';
import { fmTreatmentLine } from './fmPrint';

const note = (over: Partial<ConsultationNote>) =>
  ({ id: 'n1', noteMode: 'session', status: 'completed', updatedAt: '2026-11-01T10:00:00Z', ...over }) as ConsultationNote;

describe('FM links with Core and sessions', () => {
  it('treated points read as the treatment; untreated ones do not', () => {
    expect(
      fmTreatmentLine({
        version: '1.0',
        cells: [
          { segment: 'SC', side: 'Right', plane: 'An', grade: '2', treated: true },
          { segment: 'HU', side: 'Right', plane: 'Re', grade: '3' },
        ],
      })
    ).toBe('Fascial Manipulation: SC R An');
    expect(fmTreatmentLine(undefined)).toBe('');
  });

  it('a visit with only movement tests counts as an earlier visit', () => {
    const visits = episodeFmVisits(
      [note({ assessmentPayload: { fm: { version: '1.0', moVe: [{ segment: 'HU', movement: 'Abduction' }] } } as never })],
      { enrollmentId: null, before: { date: '2026-12-01', updatedAt: '2026-12-01T00:00:00Z', kind: 'session' } }
    );
    expect(visits).toHaveLength(1);
  });

  it('a re-assessment keeps Int rows and the head choice without their scores, and nothing else of FM', () => {
    const previous = withFm(emptyPayloadV14('e1', 'initial'), {
      version: '1.0',
      segments: [{ segment: 'GE', side: 'Left', role: 'Int', vrs: 6 }, { segment: 'CP2' }],
      moVe: [{ segment: 'HU', movement: 'Abduction', pre: 5 }],
    });
    const fresh = buildFreshAssessment({
      enrollmentId: 'e1',
      mode: 'followup',
      latestSigned: note({ noteMode: 'assessment' as never, assessmentPayload: previous as never }),
    });
    expect(readFm(fresh.payload)).toEqual({
      version: '1.0',
      segments: [{ segment: 'GE', side: 'Left', role: 'Int' }, { segment: 'CP2' }],
    });
  });
});
