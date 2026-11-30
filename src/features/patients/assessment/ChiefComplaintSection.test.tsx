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

function Harness({
  initial,
  previous,
  readOnly = false,
  intakeCondition,
}: {
  initial?: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  readOnly?: boolean;
  intakeCondition?: string | null;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <ChiefComplaintSection
        payload={payload}
        previous={previous}
        intakeCondition={intakeCondition}
        onChange={(updater) => setPayload(updater)}
        readOnly={readOnly}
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
    fireEvent.click(screen.getByRole('button', { name: '+ Easing' }));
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

    fireEvent.click(screen.getByRole('button', { name: '+ Easing' }));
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

describe('ChiefComplaintSection — Blocks, trims & re-assessment summary (P3 slice 13)', { timeout: 60_000 }, () => {
  it('renders the four blocks in order with Most limited activity inside Problem & region', () => {
    render(<Harness />);

    // Select Pain so all four blocks appear
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));

    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Problem & region',
      'Symptoms & onset',
      'Pain',
      'Function & outcomes',
      'More',
    ]);

    const problemBlock = screen.getByTestId('cc-block-problem');
    expect(within(problemBlock).getByLabelText('Most limited activity today')).toBeTruthy();

    // Pain block has no tinted inset band
    const painBlock = screen.getByTestId('cc-block-pain');
    expect(painBlock.className).not.toContain('bg-[var(--paper)]');
  });

  it('keeps Side visible for Lumbar Spine, Head / Face, and Knee', () => {
    render(<Harness />);

    for (const region of ['Lumbar Spine', 'Head / Face', 'Knee']) {
      fireEvent.click(screen.getByRole('button', { name: region }));
      expect(screen.getByRole('group', { name: 'Side' })).toBeTruthy();
    }
  });

  it('tucks Easing behind "+ Easing" when empty and opens with "· 2" when populated', () => {
    const { unmount } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: '+ Easing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rest' })).toBeNull();
    unmount();

    const withEasing = emptyPayloadV14();
    withEasing.chiefComplaint.primaryComplaint = ['Pain'];
    withEasing.chiefComplaint.painProfile = {
      nrs: {},
      aggravating: [],
      easing: ['Rest', 'Heat'],
    };
    render(<Harness initial={withEasing} />);
    expect(screen.getByRole('button', { name: '− Easing · 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rest' })).toBeTruthy();
  });

  it('hides Since exact boxes until "+ Exact" is tapped, and opens by default when sinceExact was typed', () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByLabelText('Exact duration number')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Exact' }));
    expect(screen.getByLabelText('Exact duration number')).toBeTruthy();
    expect(screen.getByLabelText('Exact duration unit')).toBeTruthy();
    unmount();

    const typed = emptyPayloadV14();
    typed.chiefComplaint.since = '1-4 weeks';
    typed.chiefComplaint.sinceExact = { n: 3, unit: 'weeks' };
    render(<Harness initial={typed} />);
    expect((screen.getByLabelText('Exact duration number') as HTMLInputElement).value).toBe('3');
  });

  it('shows last pain values beside matching strips when previous exists, and none otherwise', () => {
    const today = emptyPayloadV14();
    today.chiefComplaint.primaryComplaint = ['Pain'];

    const prev = emptyPayloadV14();
    prev.chiefComplaint.primaryComplaint = ['Pain'];
    prev.chiefComplaint.painProfile = {
      nrs: { current: 5, best: 2, worst: 7 },
      aggravating: [],
      easing: [],
    };

    const { unmount } = render(<Harness initial={today} previous={prev} />);
    expect(screen.getByTestId('nrs-last-current').textContent).toBe('last: 5/10');
    fireEvent.click(screen.getByRole('button', { name: '+ Best & worst' }));
    expect(screen.getByTestId('nrs-last-best').textContent).toBe('last: 2/10');
    expect(screen.getByTestId('nrs-last-worst').textContent).toBe('last: 7/10');
    unmount();

    render(<Harness initial={today} />);
    expect(screen.queryByTestId('nrs-last-current')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Best & worst' }));
    expect(screen.queryByTestId('nrs-last-best')).toBeNull();
    expect(screen.queryByTestId('nrs-last-worst')).toBeNull();
  });

  it('renders Chief complaint re-assessment summary: Today writes payload, Still the same confirms, Edit opens carried form even after confirming, and read-only shows plain form', () => {
    const prev = emptyPayloadV14();
    prev.chiefComplaint.primaryComplaint = ['Pain'];
    prev.chiefComplaint.painProfile = { nrs: { current: 5 }, aggravating: [], easing: [] };

    const carried = emptyPayloadV14();
    carried.chiefComplaint = {
      presentingProblem: 'Right knee pain on stairs',
      anatomicalRegion: 'Knee',
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      since: '1-4 weeks',
      painProfile: { nrs: {}, aggravating: ['Stairs ↓'], easing: ['Rest'] },
    };
    carried.chiefComplaintCarried = { from: '2026-10-15', confirmed: false };

    const { unmount } = render(<Harness initial={carried} previous={prev} />);

    // Summary line, date, and Today controls show while full form stays hidden
    expect(screen.getByTestId('cc-carried-summary')).toBeTruthy();
    expect(screen.getByTestId('cc-carried-sentence').textContent).toContain('Right knee pain');
    expect(screen.getByTestId('cc-carried-date').textContent).toBe(
      'From the last assessment, 15 Oct 2026',
    );
    expect(screen.getByTestId('cc-carried-nrs-last').textContent).toBe('last: 5/10');
    expect(screen.queryByTestId('cc-block-problem')).toBeNull();

    // Today's Pain now and Course write the payload
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Pain now' })).getByRole('button', { name: '3' }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Course' })).getByRole('button', {
        name: 'Improving',
      }),
    );
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaint.painProfile?.nrs.current).toBe(3);
    expect(p.chiefComplaint.trend).toBe('Improving');

    // "Still the same" confirms, updates date line, hides Still the same, keeps Today + Edit visible
    fireEvent.click(screen.getByRole('button', { name: 'Still the same' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaintCarried).toEqual({ from: '2026-10-15', confirmed: true });
    expect(screen.getByTestId('cc-carried-date').textContent).toBe('Unchanged since 15 Oct 2026');
    expect(screen.queryByRole('button', { name: 'Still the same' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Pain now' })).toBeTruthy();

    // "Edit" after confirming opens the full form with carried values, saves edits, keeps confirmed: true,
    // and hides the banner's Today block so Pain now / Course never show twice
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('group', { name: 'Pain now' })).toBeNull();
    expect(screen.queryByTestId('cc-carried-nrs-last')).toBeNull();
    expect(screen.getByRole('group', { name: 'Current pain NRS' })).toBeTruthy();

    const ppBox = screen.getByLabelText('Presenting problem') as HTMLTextAreaElement;
    expect(ppBox.value).toBe('Right knee pain on stairs');
    fireEvent.change(ppBox, { target: { value: 'Right knee pain improving on stairs' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaint.presentingProblem).toBe('Right knee pain improving on stairs');
    expect(p.chiefComplaintCarried?.confirmed).toBe(true);

    // "Done" hides the full form again and brings back the compact Today block
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('cc-block-problem')).toBeNull();
    expect(screen.getByRole('group', { name: 'Pain now' })).toBeTruthy();
    expect(screen.getByTestId('cc-carried-nrs-last').textContent).toBe('last: 5/10');
    unmount();

    // Read-only shows the plain form without the re-assessment summary
    render(<Harness initial={carried} previous={prev} readOnly />);
    expect(screen.queryByTestId('cc-carried-summary')).toBeNull();
    expect(screen.getByTestId('cc-block-problem')).toBeTruthy();
  });
});

describe('ChiefComplaintSection intake chip (P3.4)', () => {
  it('offers the intake condition while Presenting problem is empty, and fills the field on tap', () => {
    render(<Harness intakeCondition="Knee OA" />);
    fireEvent.click(screen.getByTestId('cc-intake-chip'));
    expect((screen.getByLabelText('Presenting problem') as HTMLTextAreaElement).value).toBe('Knee OA');
    expect(screen.queryByTestId('cc-intake-chip')).toBeNull();
  });

  it('is never shown without an intake condition, with text in the field, or read-only', () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByTestId('cc-intake-chip')).toBeNull();
    unmount();
    const withText = emptyPayloadV14();
    withText.chiefComplaint.presentingProblem = 'Back pain';
    const r2 = render(<Harness initial={withText} intakeCondition="Knee OA" />);
    expect(screen.queryByTestId('cc-intake-chip')).toBeNull();
    r2.unmount();
    render(<Harness intakeCondition="Knee OA" readOnly />);
    expect(screen.queryByTestId('cc-intake-chip')).toBeNull();
  });
});
