// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { readFm } from '@/domain/fm/fmPayload';
import { lastTreatmentSummary } from '@/domain/fm/fmPrint';
import { FmLastTreatment } from './FmLastTreatment';

afterEach(cleanup);

const earlierVisits: EarlierVisit[] = [
  {
    date: '2026-11-10',
    kind: 'assessment',
    fm: {
      version: '1.0',
      cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true }],
      sequence: [{ segment: 'GE', side: 'Right', plane: 'La' }],
    },
  },
  {
    date: '2026-11-18',
    kind: 'session',
    fm: {
      version: '1.0',
      direction: 'Ascending',
      cells: [
        { segment: 'TA', side: 'Right', plane: 'Re', grade: '3', treated: true, post: '1' },
        { segment: 'GE', side: 'Right', plane: 'Re', grade: '2', treated: true, post: '0' },
      ],
      sequence: [
        { segment: 'TA', side: 'Right', plane: 'Re' },
        { segment: 'GE', side: 'Right', plane: 'Re' },
      ],
      moVe: [{ segment: 'GE', side: 'Right', movement: 'Knee flexion', plane: 'Re', pre: 6, post: 2 }],
    },
  },
];

function Harness({ visitKind }: { visitKind?: 'assessment' | 'session' }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => emptyPayloadV14());
  return (
    <>
      <FmLastTreatment
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={false}
        earlier={earlierVisits}
        visitKind={visitKind}
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </>
  );
}

describe('FmLastTreatment (outcome since last FM treatment)', () => {
  it('lastTreatmentSummary picks the latest visit with a treated cell', () => {
    const s = lastTreatmentSummary(earlierVisits);
    expect(s).toEqual({
      date: '2026-11-18',
      hypothesis: 'Re sequence · R · Ascending',
      treated: ['TA R Re', 'GE R Re'],
      moVe: ['GE R Knee flexion (Re): 6 → 2'],
    });
  });

  it('renders on session notes and clicking Better saves fm.sinceLast', () => {
    render(<Harness visitKind="session" />);
    expect(screen.getByTestId('fm-last-treatment').textContent).toContain('Last FM treatment · 18 Nov 2026');
    expect(screen.getByText('Since that treatment')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Better' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(readFm(p)?.sinceLast).toBe('Better');
  });

  it('renders nothing on an assessment note', () => {
    render(<Harness visitKind="assessment" />);
    expect(screen.queryByTestId('fm-last-treatment')).toBeNull();
  });
});
