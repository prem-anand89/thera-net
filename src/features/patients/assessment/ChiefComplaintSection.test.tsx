// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { ChiefComplaintSection } from './ChiefComplaintSection';

afterEach(cleanup);

function Harness({ initial }: { initial?: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <ChiefComplaintSection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
      />
      <output data-testid="cc-fold">{chiefComplaintSentence(payload, 'fold')}</output>
      <output data-testid="cc-print">{chiefComplaintSentence(payload, 'print')}</output>
      <output data-testid="sec-fold">{secondarySentence(payload, 'fold')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

// These tests drive the whole section through a golden case: slow by design, so a longer limit than the default 15 s.
describe('ChiefComplaintSection (P3 slice 1)', { timeout: 60_000 }, () => {
  it('offers one-tap suggestions from presenting problem and matches golden Case A fold and print', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-chief-complaint': { fold: string; print: string } } } };

    render(<Harness />);

    const pp = screen.getByLabelText('Presenting problem');
    fireEvent.change(pp, {
      target: { value: 'Right knee pain on stairs after starting running' },
    });

    // Suggestions appear without mutating payload until tapped or accepted with Enter
    expect(screen.getByRole('button', { name: '✓ Use all' })).toBeTruthy();
    expect(screen.getByTestId('cc-fold').textContent).toBe(
      'Presenting problem: Right knee pain on stairs after starting running.',
    );

    // Pressing Enter applies all suggestions (Knee + Right)
    fireEvent.keyDown(pp, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: 'Gradual' }));
    fireEvent.click(screen.getByRole('button', { name: '1–4 wks' }));
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));

    const currentNrs = screen.getByRole('group', { name: 'Current pain NRS' });
    fireEvent.click(within(currentNrs).getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Best & worst' }));
    const worstNrs = screen.getByRole('group', { name: 'Worst pain NRS' });
    fireEvent.click(within(worstNrs).getByRole('button', { name: '7' }));

    fireEvent.click(screen.getByRole('button', { name: 'Stairs ↓' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rest' }));

    const limited = screen.getByLabelText('Most limited activity today');
    fireEvent.change(limited, { target: { value: 'Running 5 km' } });

    expect(screen.getByTestId('cc-fold').textContent).toBe(
      expectedA.export.sections['sec-chief-complaint'].fold,
    );
    expect(screen.getByTestId('cc-print').textContent).toBe(
      expectedA.export.sections['sec-chief-complaint'].print,
    );
  });

  it('applies post-op template on procedure tap, hides Episode, and allows removing the template', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Knee' }));
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.click(screen.getByRole('button', { name: 'After surgery' }));

    // Episode is hidden for same-site post-surgical onset
    expect(screen.queryByRole('group', { name: 'Episode' })).toBeNull();

    // Procedures for Knee show directly without re-asking the region
    fireEvent.click(screen.getByRole('button', { name: 'Total Knee Replacement (TKR)' }));
    expect(screen.getByText(/Post-op TKR set in use/)).toBeTruthy();

    const p1 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p1.template).toEqual({ id: 'postop-tkr', version: 'mvp-1', source: 'auto' });

    // Clicking remove clears the template while keeping the procedure
    fireEvent.click(screen.getByRole('button', { name: 'remove' }));
    const p2 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p2.template).toBeUndefined();
    expect(p2.chiefComplaint.postSurgical?.procedure).toBe('Total Knee Replacement (TKR)');
  });

  it('shows Head / Face problem picker, syncs Dizziness with systemic symptoms, and warns on TN', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Head / Face' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dizziness / vertigo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Facial pain / TN' }));

    expect(screen.getByText(/no TMJ provocation tests are suggested/i)).toBeTruthy();
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaint.headFaceProblems).toEqual(['Dizziness / vertigo', 'Facial pain / TN']);
    expect(p.chiefComplaint.systemicSymptoms).toContain('Dizziness / motion intolerance');
  });

  it('opens secondary complaint directly below its "+" chip and builds secondary sentence', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: '+ Secondary complaint' }));
    const regionChips = screen.getAllByRole('button', { name: 'Hip / Pelvis' });
    fireEvent.click(regionChips[regionChips.length - 1]);
    const leftBtns = screen.getAllByRole('button', { name: 'Left' });
    fireEvent.click(leftBtns[leftBtns.length - 1]);
    const stiffnessBtns = screen.getAllByRole('button', { name: 'Stiffness' });
    fireEvent.click(stiffnessBtns[stiffnessBtns.length - 1]);

    expect(screen.getByTestId('sec-fold').textContent).toBe(
      'Secondary complaint: left hip stiffness.',
    );
  });

  it('applies semantic tones: aggravating = concern, easing = clear, and NRS 8 = concern', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Knee' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));

    const agg = screen.getByRole('button', { name: 'Stairs ↓' });
    fireEvent.click(agg);
    expect(agg.getAttribute('data-tone')).toBe('concern');
    expect(agg.className).toContain('--rust');

    const ease = screen.getByRole('button', { name: 'Rest' });
    fireEvent.click(ease);
    expect(ease.getAttribute('data-tone')).toBe('clear');
    expect(ease.className).toContain('--moss');

    const nrs8 = within(screen.getByRole('group', { name: 'Current pain NRS' })).getByRole(
      'button',
      { name: '8' },
    );
    fireEvent.click(nrs8);
    expect(nrs8.getAttribute('data-tone')).toBe('concern');
    expect(nrs8.className).toContain('--rust');
  });
});
