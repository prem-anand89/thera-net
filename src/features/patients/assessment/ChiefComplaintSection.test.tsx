// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { ChiefComplaintSection } from './ChiefComplaintSection';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** Opens a body-part tab of a complaint-areas picker and taps an area. */
function pickArea(group: string, area: string, pickerName = 'Complaint areas') {
  const picker = screen.getByRole('group', { name: pickerName });
  // With a region chosen the body parts are folded: + Add region opens them for another one.
  if (!within(picker).queryByRole('tablist')) fireEvent.click(within(picker).getByRole('button', { name: /^Add to / }));
  const tab = within(picker).getByRole('tab', { name: group });
  if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
  fireEvent.click(within(picker).getByRole('button', { name: area }));
}

function Harness({
  initial,
  previous,
  readOnly = false,
  intakeCondition,
  today,
}: {
  initial?: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  readOnly?: boolean;
  intakeCondition?: string | null;
  today?: string;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <ChiefComplaintSection
        payload={payload}
        previous={previous}
        intakeCondition={intakeCondition}
        today={today}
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
  // Golden Case A's fields entered through the UI. The suggestion now picks the Knee *area*, so the note uses the
  // complaint-areas wording; the golden fixture itself (an old note without areas) keeps its old wording.
  it('offers one-tap suggestions from presenting problem and writes Case A in the complaint-areas wording', () => {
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
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '3' } });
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

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaint.complaintAreas).toEqual(['knee']);
    expect(p.chiefComplaint.anatomicalRegion).toBe('Knee');
    expect(p.chiefComplaint.side).toBe('Right');
    expect(screen.getByTestId('cc-fold').textContent).toBe(
      'Right knee pain on stairs after starting running. Gradual onset, present for 3 weeks; first episode. Pain 5/10 (NRS). Aggravated by going down stairs; eased by rest. Most limited activity: Running 5 km.',
    );
    expect(screen.getByTestId('cc-print').textContent).toBe(
      'Right knee pain on stairs after starting running. Gradual onset, present for 3 weeks; first episode. Pain 5/10 (NRS; worst 7). Aggravated by going down stairs; eased by rest. Most limited activity: Running 5 km.',
    );
  });

  it('clearing Since removes the duration and its band, so nothing prints (also for a secondary complaint)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      since: '1-4 weeks',
      secondaryComplaints: [{ id: 's1', complaintAreas: ['heel'], region: 'Ankle / Foot', side: 'Left', symptoms: ['Pain'], since: '1-3 months' }],
    };
    render(<Harness initial={p} />);
    const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    // An older note holding only a band: type a number, then clear it.
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '3' } });
    expect(read().chiefComplaint.sinceExact).toEqual({ n: 3, unit: 'weeks' });
    fireEvent.change(screen.getByLabelText('Since number'), { target: { value: '' } });
    expect(read().chiefComplaint.sinceExact).toBeUndefined();
    expect(read().chiefComplaint.since).toBeUndefined();
    expect(screen.getByTestId('cc-fold').textContent).not.toMatch(/week/);

    const sec = screen.getByLabelText('Secondary complaint 1 since number');
    fireEvent.change(sec, { target: { value: '2' } });
    fireEvent.change(sec, { target: { value: '' } });
    expect(read().chiefComplaint.secondaryComplaints?.[0].since).toBeUndefined();
    expect(read().chiefComplaint.secondaryComplaints?.[0].sinceExact).toBeUndefined();
  });

  it('a secondary complaint saved with only a 0–10 score or a medical onset reopens with "More about this complaint" open (C11 fix)', () => {
    const mk = (extra: Record<string, unknown>) => {
      const p = emptyPayloadV14();
      p.chiefComplaint = {
        ...p.chiefComplaint,
        anatomicalRegion: 'Knee',
        complaintAreas: ['knee'],
        side: 'Right',
        primaryComplaint: ['Pain'],
        secondaryComplaints: [
          { id: 's1', complaintAreas: ['heel'], region: 'Ankle / Foot', side: 'Left', symptoms: ['Pain'], ...extra },
        ],
      };
      return p;
    };
    const { unmount } = render(<Harness initial={mk({})} />);
    expect(screen.queryByLabelText('Secondary complaint 1 onset')).toBeNull();
    unmount();
    const nrsOnly = render(<Harness initial={mk({ nrs: { current: 6 } })} />);
    expect(screen.getByLabelText('Secondary complaint 1 onset')).toBeTruthy();
    nrsOnly.unmount();
    render(<Harness initial={mk({ onset: 'Sudden', suddenCause: 'Medical' })} />);
    expect(screen.getByLabelText('Secondary complaint 1 onset')).toBeTruthy();
  });

  it('a secondary complaint card collapses to a one-line summary and opens again with nothing lost', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      secondaryComplaints: [
        { id: 's1', description: 'Heel pain on waking', complaintAreas: ['heel'], region: 'Ankle / Foot', side: 'Left', symptoms: ['Pain'], sinceExact: { n: 3, unit: 'weeks' } },
      ],
    };
    render(<Harness initial={p} />);
    const card = screen.getByTestId('secondary-complaint-card-1');
    expect(within(card).getByPlaceholderText('Short description (optional)')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Collapse' }));
    // The fields are hidden; the header keeps the title and shows side, duration and symptoms.
    expect(within(card).queryByPlaceholderText('Short description (optional)')).toBeNull();
    expect(within(card).getByText('Heel pain on waking')).toBeTruthy();
    expect(card.textContent).toMatch(/Left · 3 weeks · Pain/);
    expect(within(card).getAllByRole('button', { expanded: false }).length).toBeGreaterThan(0);
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    expect((within(card).getByPlaceholderText('Short description (optional)') as HTMLInputElement).value).toBe('Heel pain on waking');
    const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(read().chiefComplaint.secondaryComplaints?.[0].sinceExact).toEqual({ n: 3, unit: 'weeks' });
  });

  it('applies post-op template on procedure tap, hides Episode, and allows removing the template', () => {
    render(<Harness />);

    pickArea('Lower limb', 'Knee');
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
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const p2 = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p2.template).toBeUndefined();
    expect(p2.chiefComplaint.postSurgical?.procedure).toBe('Total Knee Replacement (TKR)');
  });

  it('asks whether a surgery elsewhere started the problem; No moves it to History, Yes keeps it', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['shoulder'],
      anatomicalRegion: 'Shoulder',
      onset: 'Post-Surgical',
      postSurgical: { category: 'Abdomen', procedure: 'Hernia Repair', surgeryDate: '2026-12-02' },
    };
    const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

    render(<Harness initial={p} today="2026-12-23" />);
    fireEvent.click(within(screen.getByTestId('surgery-started-prompt')).getByRole('button', { name: 'Yes' }));
    expect(screen.queryByTestId('surgery-started-prompt')).toBeNull();
    expect(read().chiefComplaint.postSurgical?.startedProblem).toBe(true);
    cleanup();

    render(<Harness initial={p} today="2026-12-23" />);
    fireEvent.click(screen.getByRole('button', { name: 'No, move it to History' }));
    expect(read().chiefComplaint.onset).toBeUndefined();
    expect(read().history.surgeries).toEqual([
      { date: '2026-12-02', area: 'abdomen', detail: 'Hernia Repair' },
    ]);
  });

  it('shows Head / Face problem picker, syncs Dizziness with systemic symptoms, and warns on TN', () => {
    render(<Harness />);

    pickArea('Head & neck', 'Head');
    pickArea('Head & neck', 'Face / jaw');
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
    pickArea('Lower limb', 'Hip', 'Secondary complaint 1 areas');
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

    pickArea('Lower limb', 'Knee');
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

  it('keeps Side visible for Low back (with Central), Head, and Knee', () => {
    for (const [group, area] of [
      ['Spine & trunk', 'Low back'],
      ['Head & neck', 'Head'],
      ['Lower limb', 'Knee'],
    ] as const) {
      const { unmount } = render(<Harness />);
      pickArea(group, area);
      const side = screen.getByRole('group', { name: 'Side' });
      expect(within(side).queryByRole('button', { name: 'Central' }) !== null).toBe(area !== 'Knee');
      unmount();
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

  it('shows Since as number + unit with legacy band placeholder and First started visibility rules', () => {
    const legacy = emptyPayloadV14();
    legacy.chiefComplaint.since = '3-6 months';
    const { unmount } = render(<Harness initial={legacy} />);
    const num = screen.getByLabelText('Since number') as HTMLInputElement;
    expect(num.placeholder).toBe('3–6');
    expect(num.value).toBe('');
    expect(screen.getByRole('button', { name: '+ first started' })).toBeTruthy();
    unmount();

    const typed = emptyPayloadV14();
    typed.chiefComplaint.since = '1-4 weeks';
    typed.chiefComplaint.sinceExact = { n: 3, unit: 'weeks' };
    typed.chiefComplaint.episodePattern = 'Recurrent';
    render(<Harness initial={typed} />);
    expect((screen.getByLabelText('Since number') as HTMLInputElement).value).toBe('3');
    expect(screen.getByLabelText('First started number')).toBeTruthy();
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

describe('ChiefComplaintSection — complaint areas (plan rev 2, step 3)', { timeout: 60_000 }, () => {
  const read = () =>
    JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

  it('the first area is main; Make main swaps it and the exam region follows', () => {
    render(<Harness />);
    pickArea('Upper limb', 'Shoulder');
    pickArea('Upper limb', 'Scapula');
    expect(read().chiefComplaint.complaintAreas).toEqual(['shoulder', 'scapula']);
    expect(read().chiefComplaint.anatomicalRegion).toBe('Shoulder');

    fireEvent.click(screen.getByRole('button', { name: 'Make Scapula the main area' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['scapula', 'shoulder']);

    pickArea('Head & neck', 'Neck');
    expect(read().chiefComplaint.complaintAreas).toEqual(['scapula', 'shoulder', 'neck']);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('an area that is not next to the others asks: Add as secondary complaint', () => {
    render(<Harness />);
    pickArea('Upper limb', 'Shoulder');
    pickArea('Lower limb', 'Knee');
    expect(screen.getByTestId('area-blocked').textContent).toContain('Knee is not next to Shoulder');
    expect(read().chiefComplaint.complaintAreas).toEqual(['shoulder']);

    fireEvent.click(screen.getByRole('button', { name: 'Add as secondary complaint' }));
    expect(screen.queryByTestId('area-blocked')).toBeNull();
    const p = read();
    expect(p.chiefComplaint.complaintAreas).toEqual(['shoulder']);
    expect(p.chiefComplaint.secondaryComplaints).toHaveLength(1);
    expect(p.chiefComplaint.secondaryComplaints?.[0]).toMatchObject({ complaintAreas: ['knee'], region: 'Knee' });
    expect(p.chiefComplaint.secondaryComplaints?.[0].side).toBeUndefined();
    expect(screen.getByRole('group', { name: 'Secondary complaint 1 areas' })).toBeTruthy();
  });

  it('Make it the primary moves the old complaint to a secondary and starts clean', () => {
    render(<Harness />);
    pickArea('Upper limb', 'Shoulder');
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    pickArea('Lower limb', 'Knee');
    fireEvent.click(screen.getByRole('button', { name: 'Make it the primary' }));

    const cc = read().chiefComplaint;
    expect(cc.complaintAreas).toEqual(['knee']);
    expect(cc.side).toBeUndefined();
    expect(cc.primaryComplaint).toBeUndefined();
    expect(cc.secondaryComplaints?.[0]).toMatchObject({
      complaintAreas: ['shoulder'],
      side: 'Right',
      symptoms: ['Pain'],
    });
  });

  it('a 4th segment is refused as over the cap', () => {
    render(<Harness />);
    pickArea('Head & neck', 'Neck');
    pickArea('Spine & trunk', 'Upper back');
    pickArea('Spine & trunk', 'Low back');
    pickArea('Spine & trunk', 'Pelvis');
    expect(screen.getByTestId('area-blocked').textContent).toContain('at most 3 segments');
    expect(read().chiefComplaint.complaintAreas).toEqual(['neck', 'upperBack', 'lowBack']);
  });

  it('the area joining the others cannot be removed', () => {
    render(<Harness />);
    pickArea('Head & neck', 'Head');
    pickArea('Head & neck', 'Neck');
    pickArea('Upper limb', 'Shoulder');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Neck' }));
    expect(screen.getByTestId('area-bridge').textContent).toContain('Neck joins the other areas');
    expect(read().chiefComplaint.complaintAreas).toEqual(['head', 'neck', 'shoulder']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Shoulder' }));
    expect(read().chiefComplaint.complaintAreas).toEqual(['head', 'neck']);
  });

  it('Radiating pain opens Radiates to and the Pain block; a central back asks the radiation side', () => {
    render(<Harness />);
    pickArea('Spine & trunk', 'Low back');
    fireEvent.click(within(screen.getByRole('group', { name: 'Side' })).getByRole('button', { name: 'Central' }));
    expect(screen.queryByRole('group', { name: 'Radiates to' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Radiating pain' }));
    expect(screen.getByTestId('cc-block-pain')).toBeTruthy();

    const drawer = screen.getByRole('group', { name: 'Radiates to' });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Foot' }));
    const radSide = screen.getByRole('group', { name: 'Radiates to side' });
    fireEvent.click(within(radSide).getByRole('button', { name: 'Right' }));

    expect(screen.getByTestId('cc-fold').textContent).toBe('Central low back pain radiating to the right foot.');

    // Giving the complaint its own side retires the radiation side.
    fireEvent.click(within(screen.getByRole('group', { name: 'Side' })).getByRole('button', { name: 'Left' }));
    expect(screen.queryByRole('group', { name: 'Radiates to side' })).toBeNull();
    expect(read().chiefComplaint.radiationSide).toBeUndefined();
  });

  it('Head offers head problems only; Face / jaw offers face problems', () => {
    render(<Harness />);
    pickArea('Head & neck', 'Head');
    expect(screen.getByRole('button', { name: 'Headache' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Jaw (TMJ)' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Headache' }));
    // The condition is a question of its own under Symptoms, not part of the location.
    expect(within(screen.getByTestId('cc-block-symptoms')).getByRole('button', { name: 'Headache' })).toBeTruthy();
    // A lone region is taken off from its open list.
    fireEvent.click(screen.getByRole('button', { name: 'Region 1: Head' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Head' }));
    pickArea('Head & neck', 'Face / jaw');
    expect(screen.getByRole('button', { name: 'Jaw (TMJ)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Headache' })).toBeNull();
    expect(read().chiefComplaint.headFaceProblems).toBeUndefined();
  });

  it('Abdomen opens Systemic symptoms and its Where row', () => {
    render(<Harness />);
    expect(screen.queryByText('Where:')).toBeNull();
    pickArea('Spine & trunk', 'Abdomen');
    expect(screen.getByText('Where:')).toBeTruthy();
    expect(read().chiefComplaint.anatomicalRegion).toBe('');
  });

  it('Pelvis with Lower abdomen asks the abdominal questions too', () => {
    render(<Harness />);
    pickArea('Spine & trunk', 'Pelvis');
    expect(screen.queryByText('Where:')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lower abdomen' }));
    expect(screen.getByText('Where:')).toBeTruthy();
    expect(read().chiefComplaint.areaSpots).toEqual({ pelvis: { spots: ['Lower abdomen'] } });
  });

  it('a secondary complaint records its own side, region and location', () => {
    render(<Harness />);
    pickArea('Lower limb', 'Knee');
    fireEvent.click(screen.getByRole('button', { name: '+ Secondary complaint' }));
    pickArea('Upper limb', 'Elbow', 'Secondary complaint 1 areas');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Outer side' }));
    const cc = read().chiefComplaint;
    expect(cc.areaSpots).toBeUndefined();
    expect(cc.secondaryComplaints?.[0]).toMatchObject({ complaintAreas: ['elbow'], areaSpots: { elbow: { faces: ['La'] } } });
  });

  it('removing the main area drops aggravating movements the new region does not offer', () => {
    render(<Harness />);
    pickArea('Lower limb', 'Knee');
    pickArea('Lower limb', 'Lower leg');
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kneeling' }));
    expect(read().chiefComplaint.painProfile?.aggravating).toEqual(['Kneeling']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Knee' }));
    expect(read().chiefComplaint.anatomicalRegion).toBe('Ankle / Foot');
    expect(read().chiefComplaint.painProfile?.aggravating).toEqual([]);
  });

  it('a movement picked in FM that the region does not list shows as a chosen chip and can be taken off', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint = {
      ...initial.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      primaryComplaint: ['Pain'],
      painProfile: { nrs: {}, aggravating: ['Quadriceps'], easing: [] },
    };
    render(<Harness initial={initial} />);
    const chip = screen.getByRole('button', { name: 'Quadriceps' });
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    expect(read().chiefComplaint.painProfile?.aggravating).toEqual([]);
  });

  it('an old note without areas shows its recorded region', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint = { ...initial.chiefComplaint, anatomicalRegion: 'Knee', side: 'Right' };
    render(<Harness initial={initial} />);
    expect(screen.getByTestId('cc-legacy-region').textContent).toContain('Knee');
  });

  it('keeps First started editable beside a date-derived Since when episodePattern !== First, hides it for First, and stamps firstEpisodeAsOf (C4)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint = {
      ...initial.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      side: 'Right',
      onset: 'Sudden',
      injuryDate: '2026-02-12',
      since: '1-4 weeks',
      sinceExact: { n: 4, unit: 'weeks' },
      sinceDerivedFrom: 'injuryDate',
      episodePattern: 'Recurrent',
    };
    render(<Harness initial={initial} today="2026-03-12" />);
    // Derived readout is shown AND First started is editable right beside it
    expect(screen.getByText(/from the date of injury/)).toBeTruthy();
    const numInput = screen.getByLabelText('First started number');
    fireEvent.change(numInput, { target: { value: '2' } });
    expect(read().chiefComplaint.firstEpisode).toEqual({ n: 2, unit: 'years' });
    expect(read().chiefComplaint.firstEpisodeAsOf).toBe('2026-03-12');
    expect(screen.getByText('(recorded 12 Mar 2026)')).toBeTruthy();

    // Switching episodePattern to First hides First started
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    expect(screen.queryByLabelText('First started number')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ first started' })).toBeNull();
  });

  it('uses "Aggravating factors" label, moves Non-mechanical triggers under it with auto-open rules, adds new triggers, and keeps legacy value (C1)', () => {
    render(<Harness />);
    pickArea('Lower limb', 'Knee');
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByText('Aggravating factors')).toBeTruthy();
    expect(screen.queryByText('Aggravating movements')).toBeNull();
    // Collapsed by default for a knee complaint; sits behind "+ Non-mechanical triggers"
    expect(screen.getByRole('button', { name: '+ Non-mechanical triggers' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stress' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Non-mechanical triggers' }));
    expect(screen.getByRole('button', { name: 'Stress' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poor sleep' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skipped meals / dehydration' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Weather / cold / AC' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stress' }));
    expect(read().chiefComplaint.painProfile?.aggravatingNonMechanical).toEqual(['Stress']);
    // Pattern & sleep drawer no longer repeats triggers
    expect(screen.getByRole('button', { name: '+ Pattern & sleep' })).toBeTruthy();

    // Auto-opens when Headache is picked
    cleanup();
    render(<Harness />);
    pickArea('Head & neck', 'Head');
    fireEvent.click(screen.getByRole('button', { name: 'Headache' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: 'Poor sleep' })).toBeTruthy();

    // Auto-opens when Internal lens is on, and preserves legacy 'Stress or long screen time'
    cleanup();
    const legacy = emptyPayloadV14();
    legacy.lenses = { msk: true, neuro: false, cardio: false, internal: true };
    legacy.chiefComplaint = {
      ...legacy.chiefComplaint,
      complaintAreas: ['lowBack'],
      anatomicalRegion: 'Lumbar Spine',
      primaryComplaint: ['Pain'],
      painProfile: {
        nrs: { current: 5 },
        aggravating: [],
        easing: [],
        aggravatingNonMechanical: ['Stress or long screen time'],
      },
    };
    render(<Harness initial={legacy} />);
    const legacyChip = screen.getByRole('button', { name: 'Stress or long screen time' });
    expect(legacyChip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('cc-print').textContent).toContain('stress or long screen time');
  });

  it('drives Head / Face aggravating chips from headFaceProblems: Headache, TMJ, Headache+TMJ, Facial palsy, and no problem (C2)', () => {
    // Headache only
    render(<Harness />);
    pickArea('Head & neck', 'Head');
    fireEvent.click(screen.getByRole('button', { name: 'Headache' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: 'Screen time / reading' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Desk / sustained posture' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Looking down' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Neck movement' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Coughing / straining' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chewing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Talking' })).toBeNull();

    // TMJ only
    cleanup();
    render(<Harness />);
    pickArea('Head & neck', 'Face / jaw');
    fireEvent.click(screen.getByRole('button', { name: 'Jaw (TMJ)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: 'Chewing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clenching / grinding' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Screen time / reading' })).toBeNull();

    // Headache + TMJ -> deduplicated union
    cleanup();
    render(<Harness />);
    pickArea('Head & neck', 'Head');
    pickArea('Head & neck', 'Face / jaw');
    fireEvent.click(screen.getByRole('button', { name: 'Headache' }));
    fireEvent.click(screen.getByRole('button', { name: 'Jaw (TMJ)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: 'Screen time / reading' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chewing' })).toBeTruthy();

    // Facial palsy
    cleanup();
    render(<Harness />);
    pickArea('Head & neck', 'Face / jaw');
    fireEvent.click(screen.getByRole('button', { name: 'Facial palsy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain' }));
    expect(screen.getByRole('button', { name: 'Eating / drinking' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Closing eye' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cold wind on face' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chewing' })).toBeNull();
  });

  it('supports Sudden -> Injury vs Illness / medical: derives Since, keeps text/date on switch, prints both, and reads legacy Sudden as Injury (C3)', () => {
    render(<Harness today="2026-12-05" />);
    pickArea('Head & neck', 'Face / jaw');
    const onsetGroup = screen.getByRole('group', { name: 'Onset' });
    fireEvent.click(within(onsetGroup).getByRole('button', { name: 'Illness / medical' }));
    expect(read().chiefComplaint.onset).toBe('Sudden');
    expect(read().chiefComplaint.suddenCause).toBe('Medical');

    // Quick picks appear under Diagnosis / event
    expect(screen.getByLabelText('Diagnosis / event')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Viral illness' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Steroid injection' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stroke' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post-partum' })).toBeTruthy();

    // Without text: prints "sudden onset following a medical event"
    expect(screen.getByTestId('cc-print').textContent).toContain(
      'sudden onset following a medical event'
    );

    // Type diagnosis and pick full date via PartialDateLine -> derives Since and prints "sudden onset following Bell's palsy (12 Nov 2026)"
    fireEvent.change(screen.getByLabelText('Diagnosis / event'), {
      target: { value: "Bell's palsy" },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Date' }));
    fireEvent.change(screen.getByLabelText('Date year'), { target: { value: '2026' } });
    fireEvent.change(screen.getByLabelText('Date month'), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Date day'), { target: { value: '12' } });
    expect(read().chiefComplaint.mechanism).toBe("Bell's palsy");
    expect(read().chiefComplaint.injuryDate).toBe('2026-11-12');
    expect(read().chiefComplaint.sinceDerivedFrom).toBe('injuryDate');
    expect(screen.getByTestId('cc-print').textContent).toContain(
      "sudden onset following Bell's palsy (12 Nov 2026)"
    );
    expect(screen.getByTestId('cc-print').textContent).not.toContain('mechanism of injury');

    // Partial year-only date (2019) derives approximate Since ("≈ 7 years") and prints "2019" (C12)
    fireEvent.change(screen.getByLabelText('Date month'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Date year'), { target: { value: '2019' } });
    expect(read().chiefComplaint.injuryDate).toBe('2019');
    expect(read().chiefComplaint.sinceExact).toEqual({ n: 7, unit: 'years', approx: true });
    expect(screen.getByTestId('cc-print').textContent).toContain(
      "sudden onset following Bell's palsy (2019)"
    );

    // Year-only in current year (2026) does not derive Since (C12)
    fireEvent.change(screen.getByLabelText('Date year'), { target: { value: '2026' } });
    expect(read().chiefComplaint.injuryDate).toBe('2026');
    expect(read().chiefComplaint.sinceDerivedFrom).toBeUndefined();

    // Restore 2026-11-12 before checking Injury switch
    fireEvent.change(screen.getByLabelText('Date month'), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Date day'), { target: { value: '12' } });

    // Switching to Injury keeps mechanism and injuryDate
    fireEvent.click(within(onsetGroup).getByRole('button', { name: 'Injury' }));
    expect(read().chiefComplaint.onset).toBe('Sudden');
    expect(read().chiefComplaint.suddenCause).toBeUndefined();
    expect(read().chiefComplaint.mechanism).toBe("Bell's palsy");
    expect(read().chiefComplaint.injuryDate).toBe('2026-11-12');
    expect(screen.getByLabelText('How it happened')).toBeTruthy();

    // Old payload with only onset: 'Sudden' renders as Injury
    cleanup();
    const legacy = emptyPayloadV14();
    legacy.chiefComplaint = {
      ...legacy.chiefComplaint,
      complaintAreas: ['knee'],
      anatomicalRegion: 'Knee',
      onset: 'Sudden',
      mechanism: 'Twisted knee',
    };
    render(<Harness initial={legacy} />);
    const legacyOnset = screen.getByRole('group', { name: 'Onset' });
    expect(
      within(legacyOnset).getByRole('button', { name: 'Injury' }).getAttribute('aria-pressed')
    ).toBe('true');
    expect(
      within(legacyOnset)
        .getByRole('button', { name: 'Illness / medical' })
        .getAttribute('aria-pressed')
    ).toBe('false');
  });

  it('secondary complaints record 0–10 NRS with + Worst and print both new NRS and legacy severity (C11)', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Secondary complaint' }));
    pickArea('Upper limb', 'Shoulder', 'Secondary complaint 1 areas');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Secondary complaint 1 side' })).getByRole('button', {
        name: 'Left',
      })
    );
    const painButtons = screen.getAllByRole('button', { name: 'Pain' });
    fireEvent.click(painButtons[painButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: '+ More about this complaint' }));
    expect(screen.queryByRole('group', { name: 'Secondary complaint 1 severity' })).toBeNull();
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Secondary complaint 1 pain now' })).getByRole(
        'button',
        { name: '4' }
      )
    );
    fireEvent.click(screen.getByRole('button', { name: '+ Worst' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Secondary complaint 1 pain worst' })).getByRole(
        'button',
        { name: '7' }
      )
    );
    expect(read().chiefComplaint.secondaryComplaints?.[0].nrs).toEqual({ current: 4, worst: 7 });
    expect(secondarySentence(read(), 'print')).toContain(
      'left shoulder pain 4/10 (worst 7/10)'
    );

    // Old note with only severity still shows and prints "moderate severity"
    cleanup();
    const old = emptyPayloadV14();
    old.chiefComplaint.secondaryComplaints = [
      {
        id: 's-old',
        complaintAreas: ['shoulder'],
        region: 'Shoulder',
        side: 'Left',
        symptoms: ['Pain'],
        severity: 'Moderate',
      },
    ];
    render(<Harness initial={old} />);
    expect(screen.getByText('Recorded severity: Moderate')).toBeTruthy();
    expect(secondarySentence(read(), 'print')).toContain('moderate severity');
  });

  it('tracks 1–3 symptoms with trigger suggestions, measure toggle, and last-value hint (C10)', () => {
    const initial = emptyPayloadV14();
    initial.chiefComplaint = {
      ...initial.chiefComplaint,
      complaintAreas: ['abdomen'],
      painProfile: {
        nrs: { current: 5 },
        aggravating: [],
        easing: [],
        aggravatingNonMechanical: ['After meals'],
      },
    };
    render(<Harness initial={initial} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Track symptoms' }));
    fireEvent.click(screen.getByRole('button', { name: '+ After meals' }));
    fireEvent.change(screen.getByLabelText('After meals score'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Add tracked symptom'), {
      target: { value: 'Headache days' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Headache days measure' })).getByRole('button', {
        name: 'per week',
      })
    );
    fireEvent.change(screen.getByLabelText('Headache days score'), { target: { value: '3' } });
    expect(read().chiefComplaint.trackedSymptoms).toMatchObject([
      { label: 'After meals', measure: '0-10', value: 7 },
      { label: 'Headache days', measure: 'per-week', value: 3 },
    ]);
  });

  it('supports Indian clinic occupations, multi-select activities synced with activity, and sportLevel (C5)', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Work & sport' }));
    fireEvent.click(screen.getByRole('button', { name: 'Homemaker' }));
    expect(read().chiefComplaint.occupation).toBe('Homemaker');

    const sel = screen.getByLabelText('Activity / sport');
    fireEvent.change(sel, { target: { value: 'Pickleball' } });
    fireEvent.change(sel, { target: { value: 'Classical / Folk dance' } });
    expect(read().chiefComplaint.activities).toEqual(['Pickleball', 'Classical / Folk dance']);
    expect(read().chiefComplaint.activity).toBe('Pickleball');

    fireEvent.click(
      within(screen.getByRole('group', { name: 'Sport level' })).getByRole('button', {
        name: 'Competitive',
      })
    );
    expect(read().chiefComplaint.sportLevel).toBe('Competitive');

    // Removing the first activity advances legacy `activity` to the next one
    fireEvent.click(screen.getByRole('button', { name: 'Remove Pickleball' }));
    expect(read().chiefComplaint.activities).toEqual(['Classical / Folk dance']);
    expect(read().chiefComplaint.activity).toBe('Classical / Folk dance');

    // Legacy payload with only `activity` opens Work & sport and shows it as a chip
    cleanup();
    const old = emptyPayloadV14();
    old.chiefComplaint.activity = 'Badminton';
    render(<Harness initial={old} />);
    expect(screen.getByTestId('cc-activities-chips').textContent).toContain('Badminton');
  });
});
