// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { ObjectiveSection } from './ObjectiveSection';

afterEach(cleanup);

function Harness({ initial, previous }: { initial: AssessmentPayloadV14; previous: AssessmentPayloadV14 | null }) {
  const [payload, setPayload] = useState(initial);
  return (
    <div>
      <ObjectiveSection
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={false}
        previous={previous}
        previousDate="2026-11-24"
      />
      <pre data-testid="payload-json">{JSON.stringify(payload.objective)}</pre>
    </div>
  );
}
const objective = () =>
  JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14['objective'];

function lastVisit(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.objective.observation = [
    { finding: 'Muscle bulk', grade: 'Marked atrophy', where: { region: 'Wrist / Hand', side: 'R', site: 'thenar eminence' } },
    { finding: 'Joint effusion', grade: 'Mild' },
  ];
  p.objective.palpation = [
    { finding: 'Tenderness', severity: 'II', where: { region: 'Wrist / Hand', side: 'R', site: 'anatomical snuffbox' } },
  ];
  p.objective.posture = { findings: [{ item: 'Forward head' }] };
  return p;
}
function followup(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.noteMode = 'followup';
  p.chiefComplaint.anatomicalRegion = 'Wrist / Hand';
  return p;
}
const btn = (c: HTMLElement, t: string) =>
  Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.trim() === t)!;

describe('Last visit carry-forward strip', () => {
  it('Keep all copies last visit\'s findings, then the strip is gone', () => {
    const { container } = render(<Harness initial={followup()} previous={lastVisit()} />);
    expect(screen.getByTestId('objective-carry-strip').textContent).toContain('Last (24/11):');
    fireEvent.click(btn(container, 'Keep all'));
    const o = objective();
    expect(o.observation).toHaveLength(2);
    expect(o.palpation).toHaveLength(1);
    expect(o.posture).toEqual({ findings: [{ item: 'Forward head' }] });
    expect(screen.queryByTestId('objective-carry-strip')).toBeNull();
  });

  it('Pick adds only the ticked items', () => {
    const { container } = render(<Harness initial={followup()} previous={lastVisit()} />);
    fireEvent.click(btn(container, 'Pick'));
    const boxes = screen.getByTestId('objective-carry-strip').querySelectorAll('input[type="checkbox"]');
    fireEvent.click(boxes[2]!); // the tenderness entry
    fireEvent.click(btn(container, 'Add 1 chosen'));
    const o = objective();
    expect(o.observation).toBeUndefined();
    expect(o.palpation).toHaveLength(1);
    expect(o.posture).toBeUndefined();
  });

  it('is hidden on an initial assessment, when this note already has findings, or when last visit had none', () => {
    const initial = followup();
    initial.noteMode = 'initial';
    const a = render(<Harness initial={initial} previous={lastVisit()} />);
    expect(screen.queryByTestId('objective-carry-strip')).toBeNull();
    a.unmount();

    const own = followup();
    own.objective.observation = [{ finding: 'Bruising' }];
    const b = render(<Harness initial={own} previous={lastVisit()} />);
    expect(screen.queryByTestId('objective-carry-strip')).toBeNull();
    b.unmount();

    render(<Harness initial={followup()} previous={emptyPayloadV14()} />);
    expect(screen.queryByTestId('objective-carry-strip')).toBeNull();
  });
});
