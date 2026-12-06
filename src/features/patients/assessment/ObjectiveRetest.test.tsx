// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { retestItems } from '@/domain/assessment/retest';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { ObjectiveSection } from './ObjectiveSection';
import { AssessmentUndoProvider } from './AssessmentRefinements';

afterEach(cleanup);

function previousWithRom(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Knee', side: 'Right' };
  p.objective = {
    ...p.objective,
    rom: [
      { movement: 'Flexion', side: 'R', active: 110, unit: 'deg' },
      { movement: 'Flexion', side: 'L', active: 130, unit: 'deg' },
      { movement: 'Extension', side: 'R', unit: 'deg' }, // empty: never offered
    ],
  };
  return p;
}

function followup(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.noteMode = 'followup';
  p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Knee', side: 'Right' };
  return p;
}

function Harness({ initial, previous }: { initial: AssessmentPayloadV14; previous: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <ObjectiveSection
        payload={payload}
        previous={previous}
        previousDate="2026-11-12"
        onChange={(u) => setPayload(u)}
        readOnly={false}
      />
      <output data-testid="print">{objectiveSentence(payload, 'print')}</output>
      <pre data-testid="json">{JSON.stringify(payload.objective)}</pre>
    </AssessmentUndoProvider>
  );
}

describe('retestItems (C7)', () => {
  it('offers only rows that had data, and hides ones already added with data', () => {
    const prev = previousWithRom();
    expect(retestItems(prev, emptyPayloadV14().objective).map((i) => i.name)).toEqual(['Flexion']);
    const cur = emptyPayloadV14().objective;
    cur.rom = [{ movement: 'Flexion', side: 'R', active: 100, unit: 'deg' }];
    expect(retestItems(prev, cur)).toEqual([]);
    expect(retestItems(null, cur)).toEqual([]);
  });
});

describe('Re-test from last assessment strip (C7)', () => {
  it('Add all creates empty rows with last-value hints; nothing is stored, printed or counted', () => {
    const { container } = render(<Harness initial={followup()} previous={previousWithRom()} />);
    const strip = screen.getByTestId('objective-retest-strip');
    expect(strip.textContent).toContain('12/11');
    const before = screen.getByTestId('json').textContent;
    fireEvent.click(screen.getByRole('button', { name: /Add all/ }));
    expect(screen.queryByTestId('objective-retest-strip')).toBeNull();
    expect(container.textContent).toContain('last: 110°');
    expect(screen.getByTestId('json').textContent).toBe(before);
    expect(screen.getByTestId('print').textContent).not.toMatch(/flexion/i);
  });

  it('is not offered on an initial assessment', () => {
    const initial = followup();
    initial.noteMode = 'initial';
    render(<Harness initial={initial} previous={previousWithRom()} />);
    expect(screen.queryByTestId('objective-retest-strip')).toBeNull();
  });
});
