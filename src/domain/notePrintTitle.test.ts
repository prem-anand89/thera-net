import { describe, expect, it } from 'vitest';
import { notePrintTitle } from './notePrintTitle';

describe('notePrintTitle', () => {
  it('names the patient, MRN, document type and date', () => {
    expect(
      notePrintTitle({
        patientName: 'Sulochana',
        mrno: '12314',
        noteMode: 'initial',
        isV14: true,
        date: '2026-11-27',
      })
    ).toBe('Sulochana - 12314 - Initial Assessment - 27 Nov 2026');
    expect(
      notePrintTitle({
        patientName: 'Sulochana',
        mrno: '12314',
        noteMode: 'followup',
        isV14: true,
        date: '2026-11-27',
      })
    ).toBe('Sulochana - 12314 - Re-assessment - 27 Nov 2026');
  });

  it('covers older notes and missing parts', () => {
    expect(notePrintTitle({ patientName: 'A', noteMode: 'followup', isV14: false })).toBe(
      'A - Follow-up'
    );
    expect(notePrintTitle({ patientName: 'A', mrno: '', noteMode: null, isV14: false })).toBe(
      'A - Initial Evaluation'
    );
    expect(notePrintTitle({ patientName: 'A', noteMode: 'session', isV14: false })).toBe(
      'A - Session note'
    );
  });
});
