// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { AssessmentBaselineBar, baselineParts } from './AssessmentBaselineBar';

afterEach(cleanup);

describe('AssessmentBaselineBar', () => {
  it('lists region + side, pain and the main outcome, only the parts that exist', () => {
    const p = emptyPayloadV14();
    expect(baselineParts(p)).toEqual([]);
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Left';
    expect(baselineParts(p)).toEqual(['Left Knee']);
    p.chiefComplaint.painProfile = { nrs: { current: 4 }, aggravating: [], easing: [] };
    expect(baselineParts(p)).toEqual(['Left Knee', 'Pain 4/10']);
  });

  it('renders nothing when there is nothing to show', () => {
    const { container } = render(
      <AssessmentBaselineBar previous={emptyPayloadV14()} previousDate="2026-11-12" onDismiss={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('omits the date when unknown', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.painProfile = { nrs: { current: 0 }, aggravating: [], easing: [] };
    render(<AssessmentBaselineBar previous={p} previousDate={null} onDismiss={() => {}} />);
    expect(screen.getByTestId('assessment-baseline-bar')).toHaveTextContent('Last assessment: Pain 0/10');
  });
});
