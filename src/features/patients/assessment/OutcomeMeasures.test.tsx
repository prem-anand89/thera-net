// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { getOutcomeScale, type OutcomeScale } from '@/domain/assessment/outcomes';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { AssessmentRightRail } from './AssessmentRightRail';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { ObjectiveSection } from './ObjectiveSection';
import { OutcomeMeasuresBlock } from './OutcomeMeasuresBlock';
import { QuestionnaireSheet } from './QuestionnaireSheet';

function BlockHarness({
  initial,
  includeUnverified,
  readOnly = false,
}: {
  initial: AssessmentPayloadV14;
  includeUnverified?: boolean;
  readOnly?: boolean;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(initial);
  return (
    <AssessmentUndoProvider>
      <OutcomeMeasuresBlock
        payload={payload}
        onChange={setPayload}
        readOnly={readOnly}
        includeUnverified={includeUnverified}
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

function ChiefHarness({ initial }: { initial: AssessmentPayloadV14 }) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(initial);
  return (
    <AssessmentUndoProvider>
      <ChiefComplaintSection payload={payload} onChange={setPayload} readOnly={false} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}

afterEach(() => {
  cleanup();
});

describe('Outcome measures UI (Slice Q2)', () => {
  it("shows PSFS first, then the region's scales, and GROC only on follow-up", () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount } = render(<BlockHarness initial={initial} />);

    const bar = screen.getByTestId('outcomes-suggested-bar');
    const chips = within(bar)
      .getAllByRole('button')
      .map((b) => b.textContent?.trim());
    expect(chips).toEqual(['+ PSFS', '+ LEFS', '+ KOOS-JR', '+ OKS']);
    expect(within(bar).queryByRole('button', { name: '+ GROC' })).toBeNull();
    unmount();

    const follow = emptyPayloadV14('enr-1', 'followup');
    follow.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount: unmountFollow } = render(<BlockHarness initial={follow} />);
    const followBar = screen.getByTestId('outcomes-suggested-bar');
    expect(
      within(followBar)
        .getAllByRole('button')
        .map((b) => b.textContent?.trim())
    ).toEqual(['+ PSFS', '+ GROC', '+ LEFS', '+ KOOS-JR', '+ OKS']);
    unmountFollow();

    // With includeUnverified: true, Knee suggests PSFS, GROC (follow-up), LEFS, KOOS-JR, OKS; Other… contains SPADI
    render(<BlockHarness initial={follow} includeUnverified />);
    const unverifiedBar = screen.getByTestId('outcomes-suggested-bar');
    expect(
      within(unverifiedBar)
        .getAllByRole('button')
        .map((b) => b.textContent?.trim())
    ).toEqual(['+ PSFS', '+ GROC', '+ LEFS', '+ KOOS-JR', '+ OKS']);
    const otherSelect = within(unverifiedBar).getByLabelText(
      'Other outcome measure'
    ) as HTMLSelectElement;
    expect(Array.from(otherSelect.options).map((o) => o.value)).toContain('spadi');
  });

  it('supports PSFS import from limited activities, live mean, carried last ratings, and inline GROC', () => {
    const p = emptyPayloadV14('enr-1', 'followup');
    p.chiefComplaint.limitedActivities = ['Climbing stairs', 'Deep squatting'];
    p.outcomes = [
      {
        id: 'psfs',
        psfs: [{ activity: 'Climbing stairs', last: 4 }],
        last: { score: 4 },
      },
    ];

    render(<BlockHarness initial={p} />);

    // Carried row shows last: 4
    expect(screen.getByTestId('psfs-last-0').textContent).toBe('last: 4');

    // "Use most limited activities" imports only activities not already listed ("Deep squatting")
    fireEvent.click(screen.getByRole('button', { name: 'Use most limited activities' }));
    const act1 = screen.getByLabelText('PSFS activity 1') as HTMLInputElement;
    const act2 = screen.getByLabelText('PSFS activity 2') as HTMLInputElement;
    expect(act1.value).toBe('Climbing stairs');
    expect(act2.value).toBe('Deep squatting');
    // No more unimported activities -> button disappears
    expect(screen.queryByRole('button', { name: 'Use most limited activities' })).toBeNull();

    // Rate 7 and 5 -> mean 6/10 (+2 vs last 4 -> meaningful improvement)
    fireEvent.click(
      within(screen.getByRole('group', { name: 'PSFS rating 1' })).getByRole('button', {
        name: '7',
      })
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: 'PSFS rating 2' })).getByRole('button', {
        name: '5',
      })
    );

    const psfsCard = screen.getByTestId('outcome-row-psfs');
    expect(psfsCard.textContent).toContain('PSFS 6/10');
    const tail = screen.getByTestId('outcome-tail-psfs');
    expect(tail.textContent).toContain('last 4');
    expect(tail.textContent).toContain('meaningful improvement');
    expect(tail.getAttribute('data-tone')).toBe('clear');

    // Add GROC and rate +4
    fireEvent.click(screen.getByRole('button', { name: '+ GROC' }));
    const grocGroup = screen.getByRole('group', { name: 'Global Rating of Change' });
    fireEvent.click(within(grocGroup).getByRole('button', { name: '+4' }));
    expect(screen.getByTestId('outcome-row-groc').textContent).toContain('GROC +4');
    const saved = JSON.parse(
      screen.getByTestId('payload-json').textContent!
    ) as AssessmentPayloadV14;
    expect(saved.outcomes?.find((o) => o.id === 'groc')?.groc).toBe(4);
  });

  it('scores LEFS in QuestionnaireSheet (including "Needs N more" below 16 answers) and supports Hand-to-patient mode', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';

    render(<BlockHarness initial={p} includeUnverified />);

    // Add LEFS -> shows Not scored
    fireEvent.click(screen.getByRole('button', { name: '+ LEFS' }));
    const lefsRow = screen.getByTestId('outcome-row-lefs');
    expect(lefsRow.textContent).toContain('Not scored');

    // Open Fill in sheet
    fireEvent.click(within(lefsRow).getByRole('button', { name: 'Fill in' }));
    const sheet = screen.getByTestId('questionnaire-sheet');
    expect(screen.getByTestId('sheet-progress').textContent).toBe('0 / 20');
    expect(screen.getByTestId('sheet-needs-more').textContent).toBe(
      'Needs 16 more answers for a score'
    );
    expect(screen.getByTestId('sheet-source').textContent).toContain('Binkley');

    // Answer 15 items -> still needs 1 more answer, live score hidden, Save still allowed
    const lefs = getOutcomeScale('lefs')!;
    for (let i = 0; i < 15; i++) {
      const itemEl = screen.getByTestId(`sheet-item-${lefs.items![i].id}`);
      fireEvent.click(within(itemEl).getByRole('button', { name: 'Moderate Difficulty' }));
    }
    expect(screen.getByTestId('sheet-progress').textContent).toBe('15 / 20');
    expect(screen.getByTestId('sheet-needs-more').textContent).toBe(
      'Needs 1 more answer for a score'
    );
    expect(screen.queryByTestId('sheet-live-score')).toBeNull();

    // Hand-to-patient hides progress & live score & clinician buttons; Done returns to clinician view
    fireEvent.click(screen.getByTestId('sheet-hand-to-patient-btn'));
    expect(sheet.getAttribute('data-mode')).toBe('patient');
    expect(screen.queryByTestId('sheet-progress')).toBeNull();
    expect(screen.queryByTestId('sheet-save-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('sheet-patient-done-btn'));
    expect(sheet.getAttribute('data-mode')).toBe('clinician');
    expect(screen.getByTestId('sheet-progress').textContent).toBe('15 / 20');

    // Answer 16th item -> complete, live score appears, "Needs more" disappears
    const item16 = screen.getByTestId(`sheet-item-${lefs.items![15].id}`);
    fireEvent.click(within(item16).getByRole('button', { name: 'Moderate Difficulty' }));
    expect(screen.queryByTestId('sheet-needs-more')).toBeNull();
    expect(screen.getByTestId('sheet-live-score').textContent).toContain('/80');

    // Save writes answers, score, entered: 'items'
    fireEvent.click(screen.getByTestId('sheet-save-btn'));
    expect(screen.queryByTestId('questionnaire-sheet')).toBeNull();
    const saved = JSON.parse(
      screen.getByTestId('payload-json').textContent!
    ) as AssessmentPayloadV14;
    const entry = saved.outcomes?.find((o) => o.id === 'lefs');
    expect(entry?.entered).toBe('items');
    expect(Object.keys(entry?.answers ?? {})).toHaveLength(16);
    expect(typeof entry?.score).toBe('number');
    expect(
      within(screen.getByTestId('outcome-row-lefs')).getByRole('button', { name: 'Edit' })
    ).toBeTruthy();
  });

  it('renders SPADI grouped sections (pain & disability) and supports range/yesno clearing on second tap', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';

    const { unmount } = render(<BlockHarness initial={p} includeUnverified />);
    fireEvent.click(screen.getByRole('button', { name: '+ SPADI' }));
    fireEvent.click(
      within(screen.getByTestId('outcome-row-spadi')).getByRole('button', { name: 'Fill in' })
    );

    const painSec = screen.getByTestId('sheet-section-pain');
    const disSec = screen.getByTestId('sheet-section-disability');
    expect(painSec.textContent).toContain('Pain');
    expect(disSec.textContent).toContain('Disability');
    expect(within(painSec).getAllByTestId(/^sheet-item-p/)).toHaveLength(5);
    expect(within(disSec).getAllByTestId(/^sheet-item-d/)).toHaveLength(8);

    // Tap 5 on p1, tap 5 again clears it
    const p1Btn = within(screen.getByTestId('sheet-item-p1')).getByRole('button', { name: '5' });
    fireEvent.click(p1Btn);
    expect(p1Btn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(p1Btn);
    expect(p1Btn.getAttribute('aria-pressed')).toBe('false');
    unmount();

    // Also verify generic yesno + pooledPercent subscores rendering in QuestionnaireSheet
    const mockYesNo: OutcomeScale = {
      id: 'mock-yn',
      short: 'YN',
      name: 'Mock Yes/No Scale',
      kind: 'questionnaire',
      lens: 'msk',
      direction: 'lower',
      min: 0,
      max: 2,
      unit: '/2',
      source: 'Test source',
      copyright: '© Test',
      verified: true,
      answer: { kind: 'yesno' },
      scoring: { method: 'countYes' },
      items: [
        { id: 'y1', text: 'Statement one' },
        { id: 'y2', text: 'Statement two' },
      ],
    };
    const onSave = vi.fn();
    render(<QuestionnaireSheet open scale={mockYesNo} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.click(
      within(screen.getByTestId('sheet-item-y1')).getByRole('button', { name: 'Yes' })
    );
    expect(screen.getByTestId('sheet-source').textContent).toContain('© Test');
    fireEvent.click(screen.getByTestId('sheet-save-btn'));
    expect(onSave).toHaveBeenCalledWith({
      answers: { y1: true },
      score: 1,
      subscores: undefined,
    });
  });

  it('supports Enter total (validating range, preserving last) and remove + undo', () => {
    const p = emptyPayloadV14('enr-1', 'followup');
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.outcomes = [{ id: 'lefs', last: { score: 38 } }];

    render(<BlockHarness initial={p} includeUnverified />);

    const lefsRow = screen.getByTestId('outcome-row-lefs');
    expect(lefsRow.textContent).toContain('Not scored');
    expect(lefsRow.textContent).toContain('last 38');

    fireEvent.click(within(lefsRow).getByRole('button', { name: 'Enter total' }));
    const input = screen.getByLabelText('LEFS total score') as HTMLInputElement;

    // Out of range rejected
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save total' }));
    expect(screen.getByRole('alert').textContent).toContain('0 and 80');

    // Valid score saves score + entered: 'total' while preserving last
    fireEvent.change(input, { target: { value: '52' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save total' }));

    expect(screen.getByTestId('outcome-row-lefs').textContent).toContain('LEFS 52/80');
    const tail = screen.getByTestId('outcome-tail-lefs');
    expect(tail.textContent).toContain('last 38, +14 · meaningful improvement');
    expect(tail.getAttribute('data-tone')).toBe('clear');

    let saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.outcomes).toEqual([
      { id: 'lefs', last: { score: 38 }, score: 52, entered: 'total' },
    ]);

    // Remove + Undo restores the entry
    fireEvent.click(screen.getByRole('button', { name: 'Remove LEFS' }));
    expect(screen.queryByTestId('outcome-row-lefs')).toBeNull();
    saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.outcomes).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId('outcome-row-lefs')).toBeTruthy();
    saved = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(saved.outcomes).toEqual([
      { id: 'lefs', last: { score: 38 }, score: 52, entered: 'total' },
    ]);
  });

  it('shows Function & outcomes in ChiefComplaint carried view, renders Visit Snapshot outcomes card, and removes Objective Questionnaire stub', () => {
    // 1. ChiefComplaint carried summary view still shows Function & outcomes
    const carried = emptyPayloadV14('enr-1', 'followup');
    carried.chiefComplaint.anatomicalRegion = 'Knee';
    carried.chiefComplaint.primaryComplaint = ['Pain'];
    carried.chiefComplaintCarried = { from: '2026-11-10', confirmed: false };
    carried.outcomes = [
      { id: 'psfs', psfs: [{ activity: 'Stairs', score: 7, last: 4 }], last: { score: 4 } },
    ];

    const { unmount } = render(<ChiefHarness initial={carried} />);
    expect(screen.getByTestId('cc-carried-summary')).toBeTruthy();
    expect(screen.getByTestId('cc-block-outcomes')).toBeTruthy();
    expect(screen.getByTestId('outcome-row-psfs').textContent).toContain('PSFS 7/10');
    unmount();

    // 2. Visit Snapshot renders Outcome measures card with tone and jumps to chiefComplaint
    const onJump = vi.fn();
    const { unmount: unmountRail } = render(
      <AssessmentRightRail
        open
        readOnly={false}
        onClose={vi.fn()}
        payload={carried}
        onSelectRegion={vi.fn()}
        onAddSecondary={vi.fn()}
        onAddHistory={vi.fn()}
        onSetMark={vi.fn()}
        onRemoveMark={vi.fn()}
        onJump={onJump}
      />
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Visit Snapshot' })[0]);
    const card = screen.getAllByTestId('snapshot-outcomes')[0];
    expect(card.textContent).toContain('PSFS 7/10');
    expect(card.textContent).toContain('meaningful improvement');
    fireEvent.click(card);
    expect(onJump).toHaveBeenCalledWith('chiefComplaint');
    unmountRail();

    // 3. ObjectiveSection has no dead Questionnaire toggle
    render(
      <AssessmentUndoProvider>
        <ObjectiveSection payload={emptyPayloadV14()} onChange={vi.fn()} readOnly={false} />
      </AssessmentUndoProvider>
    );
    expect(screen.queryByRole('button', { name: /Questionnaire/ })).toBeNull();
  });
});
