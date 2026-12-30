// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const askConfirmMock = vi.fn(async (..._args: unknown[]) => true);
vi.mock('@/lib/notify', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/notify')>()),
  askConfirm: (...args: unknown[]) => askConfirmMock(...args),
}));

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
    fireEvent.click(screen.getByRole('button', { name: /Add GROC —/i }));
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
    fireEvent.click(screen.getByRole('button', { name: /Add LEFS —/i }));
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
    fireEvent.click(screen.getByRole('button', { name: /Add SPADI —/i }));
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

  it('wraps suggested bar in "Add measure" FieldRow, constrains Other select width, exposes chip title/aria-label, auto-seeds PSFS on brand-new add (not carried), and scrolls added row into view (Batch 2.6)', () => {
    // 1. FieldRow label "Add measure", Other select width classes, chip title + aria-label
    const p1 = emptyPayloadV14();
    p1.chiefComplaint.anatomicalRegion = 'Knee';
    p1.chiefComplaint.limitedActivities = ['Climbing stairs', 'Deep squatting', 'climbing stairs'];
    const { unmount } = render(<BlockHarness initial={p1} includeUnverified />);

    const block = screen.getByTestId('cc-block-outcomes');
    expect(within(block).getByText('Add measure')).toBeTruthy();
    const otherSelect = within(block).getByLabelText('Other outcome measure');
    expect(otherSelect.className).toContain('w-auto');
    expect(otherSelect.className).toContain('max-w-[9.5rem]');

    const psfsChip = within(block).getByRole('button', {
      name: /Add PSFS — Patient-Specific Functional Scale/i,
    });
    expect(psfsChip.getAttribute('title')).toContain('Patient-Specific Functional Scale');

    // Mock rAF + scrollIntoView to verify reveal on add
    const origRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };
    const scrollMock = vi.fn();
    Element.prototype.scrollIntoView = scrollMock;

    try {
      // 2. Brand-new + PSFS auto-seeds from limitedActivities (case-insensitive dedup)
      fireEvent.click(psfsChip);
      expect((screen.getByLabelText('PSFS activity 1') as HTMLInputElement).value).toBe(
        'Climbing stairs'
      );
      expect((screen.getByLabelText('PSFS activity 2') as HTMLInputElement).value).toBe(
        'Deep squatting'
      );
      expect(screen.queryByLabelText('PSFS activity 3')).toBeNull();
      expect(scrollMock).toHaveBeenCalled();
    } finally {
      window.requestAnimationFrame = origRaf;
    }
    unmount();

    // 3. No limited activities -> single blank PSFS row
    const p2 = emptyPayloadV14();
    p2.chiefComplaint.anatomicalRegion = 'Knee';
    const { unmount: unmount2 } = render(<BlockHarness initial={p2} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Add PSFS — Patient-Specific Functional Scale/i })
    );
    expect((screen.getByLabelText('PSFS activity 1') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('PSFS activity 2')).toBeNull();
    unmount2();

    // 4. Re-assessment with carried PSFS rows does not reseed or overwrite
    const p3 = emptyPayloadV14('enr-1', 'followup');
    p3.chiefComplaint.anatomicalRegion = 'Knee';
    p3.chiefComplaint.limitedActivities = ['Running', 'Kneeling'];
    p3.outcomes = [
      { id: 'psfs', psfs: [{ activity: 'Stairs', last: 5 }], last: { score: 5 } },
    ];
    render(<BlockHarness initial={p3} />);
    expect((screen.getByLabelText('PSFS activity 1') as HTMLInputElement).value).toBe('Stairs');
    expect(screen.queryByLabelText('PSFS activity 2')).toBeNull();
  });

  it('a typed total replaces the answers, after asking', async () => {
    const p = emptyPayloadV14('enr-1', 'initial');
    p.outcomes = [{ id: 'rmdq', answers: { q1: true, q2: true }, score: 2, entered: 'items' }];
    render(<BlockHarness initial={p} includeUnverified />);
    const typeTotal = () => {
      if (!screen.queryByLabelText('RMDQ total score')) fireEvent.click(screen.getByRole('button', { name: 'Enter total' }));
      fireEvent.change(screen.getByLabelText('RMDQ total score'), { target: { value: '9' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save total' }));
    };
    const outcomes = () => (JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14).outcomes;
    askConfirmMock.mockResolvedValueOnce(false);
    typeTotal();
    await waitFor(() => expect(askConfirmMock).toHaveBeenCalledTimes(1));
    expect(outcomes()![0]!.score).toBe(2);
    typeTotal();
    await waitFor(() => expect(outcomes()).toEqual([{ id: 'rmdq', score: 9, entered: 'total' }]));
    expect(screen.getByTestId('outcome-row-rmdq').textContent).toContain('RMDQ 9/24');
  });

  it('an untouched Roland-Morris has no score until "None of these apply"', () => {
    const p = emptyPayloadV14('enr-1', 'initial');
    p.outcomes = [{ id: 'rmdq' }];
    render(<BlockHarness initial={p} includeUnverified />);
    const row = () => screen.getByTestId('outcome-row-rmdq');
    fireEvent.click(within(row()).getByRole('button', { name: 'Fill in' }));
    fireEvent.click(screen.getByTestId('sheet-save-btn'));
    expect(row().textContent).toContain('Not scored');
    fireEvent.click(within(row()).getByRole('button', { name: 'Fill in' }));
    fireEvent.click(screen.getByTestId('sheet-none-apply-btn'));
    fireEvent.click(screen.getByTestId('sheet-save-btn'));
    expect(row().textContent).toContain('RMDQ 0/24');
  });
});

describe('closing a questionnaire with unsaved answers (fix 28)', () => {
  const scale = getOutcomeScale('lefs')!;
  const first = scale.items![0].id;
  function open(initialAnswers?: Record<string, number | boolean>) {
    const onClose = vi.fn();
    render(<QuestionnaireSheet open scale={scale} initialAnswers={initialAnswers} onSave={vi.fn()} onClose={onClose} />);
    return onClose;
  }
  const answer = () => fireEvent.click(within(screen.getByTestId(`sheet-item-${first}`)).getByRole('button', { name: 'Moderate Difficulty' }));

  it('Escape, ✕, Cancel and an outside tap all ask, and "Keep answering" keeps every answer', async () => {
    askConfirmMock.mockClear();
    askConfirmMock.mockResolvedValue(false);
    const onClose = open();
    answer();
    const sheet = screen.getByTestId('questionnaire-sheet');
    const ways = [
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.click(screen.getByRole('button', { name: 'Close questionnaire' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })),
      () => fireEvent.click(sheet.firstElementChild!),
    ];
    for (const [i, way] of ways.entries()) {
      way();
      await waitFor(() => expect(askConfirmMock).toHaveBeenCalledTimes(i + 1));
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('sheet-progress').textContent).toMatch(/^1 /);
    askConfirmMock.mockResolvedValue(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('nothing answered, or nothing changed since it was opened, closes at once', () => {
    askConfirmMock.mockClear();
    const onClose = open({ [first]: 2 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(askConfirmMock).not.toHaveBeenCalled();
  });
});
