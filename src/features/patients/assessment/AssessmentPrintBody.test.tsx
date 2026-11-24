// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AssessmentPrintBody } from './AssessmentPrintBody';
import { GOLDEN_CASES } from '@/domain/assessment/golden/cases';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';

describe('AssessmentPrintBody', () => {
  it('prints each recorded section as its print sentences', () => {
    render(<AssessmentPrintBody payload={GOLDEN_CASES.A.payload} />);
    expect(screen.getByText('Chief complaint')).toBeTruthy();
    expect(screen.getByText(/^Presenting problem: Right knee pain on stairs/)).toBeTruthy();
    expect(screen.getByText('Plan')).toBeTruthy();
  });

  it('leaves out empty sections and prints nothing for an untouched note', () => {
    const { container } = render(<AssessmentPrintBody payload={emptyPayloadV14()} />);
    expect(container.textContent).toBe('');
  });

  it("prints the therapist's edited wording instead of the generated text", () => {
    const p = { ...GOLDEN_CASES.A.payload, narrativeOverrides: { 'sec-chief-complaint': { text: 'Edited wording.', base: 'x' } } };
    render(<AssessmentPrintBody payload={p} />);
    expect(screen.getByText('Edited wording.')).toBeTruthy();
  });
});
