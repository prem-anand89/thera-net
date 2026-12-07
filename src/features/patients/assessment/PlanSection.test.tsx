// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClinicContext } from '@/app/clinicContext';
import { clinicToday } from '@/features/hep/useHepData';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PORT_DEVIATIONS } from '@/domain/assessment/golden/deviations';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { planSentence } from '@/domain/assessment/sentences/plan';
import type { Clinic } from '@/domain/types';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { PlanSection } from './PlanSection';

let canUseExercises = true;
const listPatientPrograms = vi.fn().mockResolvedValue([]);
const listCachedExercises = vi.fn().mockResolvedValue([]);

vi.mock('@/services/hepService', () => ({
  hepService: {
    listPatientPrograms: (...args: unknown[]) => listPatientPrograms(...args),
    listCachedExercises: (...args: unknown[]) => listCachedExercises(...args),
  },
}));
vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canUseExercises }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/features/hep/ProgramSheet', () => ({
  ProgramSheet: ({
    open,
    patientId,
    startDate,
    onClose,
  }: {
    open: boolean;
    patientId?: string;
    startDate?: string;
    onClose: () => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Home program sheet">
        <span>
          {patientId} {startDate ?? ''}
        </span>
        <button type="button" onClick={onClose}>
          Close program sheet
        </button>
      </div>
    ) : null,
}));

const testClinic = { id: 'c1', name: 'Test Clinic', timezone: 'UTC' } as unknown as Clinic;

beforeEach(() => {
  canUseExercises = true;
  listPatientPrograms.mockReset().mockResolvedValue([]);
  listCachedExercises.mockReset().mockResolvedValue([]);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

afterEach(cleanup);

function Harness({
  initial,
  previous,
  patientId,
  visitDate,
  readOnly = false,
  onChangeSpy,
}: {
  initial?: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  patientId?: string;
  visitDate?: string | null;
  readOnly?: boolean;
  onChangeSpy?: () => void;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <ClinicContext.Provider value={testClinic}>
      <AssessmentUndoProvider>
        <div>
          <PlanSection
            payload={payload}
            previous={previous}
            patientId={patientId}
            visitDate={visitDate}
            onChange={(updater) => {
              onChangeSpy?.();
              setPayload(updater);
            }}
            readOnly={readOnly}
          />
          <output data-testid="plan-fold">{planSentence(payload, 'fold')}</output>
          <output data-testid="plan-print">{planSentence(payload, 'print')}</output>
          <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
        </div>
      </AssessmentUndoProvider>
    </ClinicContext.Provider>
  );
}

describe('PlanSection (P3 slice 4)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L Plan through the UI and matches fold and print through PORT_DEVIATIONS', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    // Fast goal + expand Goal detail
    fireEvent.change(screen.getByLabelText('Goal'), {
      target: { value: 'Walk 30 minutes without pain' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));
    fireEvent.change(screen.getByLabelText('Goal 1 baseline'), { target: { value: 'NPRS 5/10' } });
    fireEvent.change(screen.getByLabelText('Goal 1 target'), { target: { value: 'NPRS 2/10' } });
    fireEvent.change(screen.getByLabelText('Goal 1 target date'), {
      target: { value: '2027-01-15' },
    });

    // Phase: Subacute, Visits 2×/wk for 6 wks, Next review 2026-12-10
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'Subacute',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '2×/wk' }));
    fireEvent.click(screen.getByRole('button', { name: '6 wks' }));
    fireEvent.change(screen.getByLabelText('Next review date'), {
      target: { value: '2026-12-10' },
    });

    // HEP: Quad sets 3×10 Daily, cue "Keep knee straight"
    fireEvent.click(screen.getByRole('button', { name: '+ Home exercises' }));
    fireEvent.change(screen.getByLabelText('Exercise 1 name'), { target: { value: 'Quad sets' } });
    fireEvent.change(screen.getByLabelText('Exercise 1 sets'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Exercise 1 reps'), { target: { value: '10' } });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Exercise 1 frequency' })).getByRole('button', {
        name: 'Daily',
      }),
    );
    fireEvent.change(screen.getByLabelText('Exercise 1 cue'), {
      target: { value: 'Keep knee straight' },
    });

    // Criteria & next steps
    fireEvent.click(screen.getByRole('button', { name: '+ Criteria & next steps' }));
    fireEvent.change(screen.getByLabelText('Criteria & next steps'), {
      target: { value: 'Progress to stairs when walking 30 min with pain <=2/10' },
    });

    // Education: Load progression, HEP
    fireEvent.click(screen.getByRole('button', { name: '+ Education' }));
    const eduGroup = screen.getByRole('group', { name: 'Patient education' });
    fireEvent.click(within(eduGroup).getByRole('button', { name: 'Load progression' }));
    fireEvent.click(within(eduGroup).getByRole('button', { name: 'HEP' }));

    // Next-visit memo
    fireEvent.click(screen.getByRole('button', { name: '+ Next-visit memo' }));
    fireEvent.change(screen.getByLabelText('Next-visit memo'), {
      target: { value: 'Re-check knee flexion ROM and GP feedback' },
    });

    const wantFold =
      PORT_DEVIATIONS['L|sec-plan-goals|fold'] ??
      expectedL.export.sections['sec-plan-goals'].fold;
    const wantPrint =
      PORT_DEVIATIONS['L|sec-plan-goals|print'] ??
      expectedL.export.sections['sec-plan-goals'].print;

    expect(screen.getByTestId('plan-fold').textContent).toBe(wantFold);
    expect(screen.getByTestId('plan-print').textContent).toBe(wantPrint);
  });

  it('rebuilds golden Case A Plan through the UI using the one-line fast goal', () => {
    const expectedA = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/A-knee-pain.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Goal'), {
      target: { value: 'Return to 5 km runs' },
    });

    expect(screen.getByTestId('plan-fold').textContent).toBe(
      expectedA.export.sections['sec-plan-goals'].fold,
    );
    expect(screen.getByTestId('plan-print').textContent).toBe(
      expectedA.export.sections['sec-plan-goals'].print,
    );
  });

  it('rebuilds golden Case M Plan (Discharge with reason + Revised Long-term goal with reason)', () => {
    const expectedM = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/M-alternate-paths.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-plan-goals': { fold: string; print: string } } } };

    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Goal'), {
      target: { value: 'Reach overhead comfortably' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));
    fireEvent.change(screen.getByLabelText('Goal 1 term'), { target: { value: 'Long-term' } });
    fireEvent.change(screen.getByLabelText('Goal 1 status'), { target: { value: 'Revised' } });
    fireEvent.change(screen.getByLabelText('Goal 1 reason'), {
      target: { value: 'Target met early; moved to maintenance' },
    });

    // Phase: Discharge reveals Reason for discharge
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'Discharge',
      }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Reason for discharge' })).getByRole('button', {
        name: 'Goals met',
      }),
    );

    expect(screen.getByTestId('plan-fold').textContent).toBe(
      expectedM.export.sections['sec-plan-goals'].fold,
    );
    expect(screen.getByTestId('plan-print').textContent).toBe(
      expectedM.export.sections['sec-plan-goals'].print,
    );
  });

  it('prints empty string when untouched, uses "RTS prep" with a space, and sets review date via +2 wks / +4 wks chips', () => {
    render(<Harness />);

    expect(screen.getByTestId('plan-fold').textContent).toBe('');
    expect(screen.getByTestId('plan-print').textContent).toBe('');

    // "+2 wks" sets an ISO date
    fireEvent.click(screen.getByRole('button', { name: '+2 wks' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.nextReview).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // "RTS prep" stored with a space
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Rehab phase' })).getByRole('button', {
        name: 'RTS prep',
      }),
    );
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.phase).toBe('RTS prep');
  });
});

describe('PlanSection (P3 slice 10)', { timeout: 60_000 }, () => {
  it('hides the quick Goal 1 box while Goal detail is open and restores it with the same text when closed', () => {
    render(<Harness />);

    fireEvent.change(screen.getByLabelText('Goal'), {
      target: { value: 'Walk 30 minutes' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));

    // Only the detailed Goal 1 description input exists while detail is open
    expect(screen.queryByLabelText('Goal')).toBeNull();
    const detailInput = screen.getByLabelText('Goal 1 description') as HTMLInputElement;
    expect(detailInput.value).toBe('Walk 30 minutes');

    // Edit inside detail card, then close -> quick box returns with updated text
    fireEvent.change(detailInput, { target: { value: 'Walk 45 minutes pain-free' } });
    fireEvent.click(screen.getByRole('button', { name: /− Goal detail & more goals/ }));
    expect(screen.queryByLabelText('Goal 1 description')).toBeNull();
    expect(
      (screen.getByLabelText('Goal') as HTMLInputElement).value,
    ).toBe('Walk 45 minutes pain-free');
  });

  it('renders the Home Program doorway for a permitted online user and leaves the payload unchanged when opened and closed', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness patientId="pt-1" visitDate="2026-11-10" onChangeSpy={onChangeSpy} />);

    const line = await screen.findByTestId('home-program-note-line');
    fireEvent.click(within(line).getByRole('button', { name: 'Home program' }));

    const dialog = screen.getByRole('dialog', { name: 'Home program sheet' });
    expect(dialog.textContent).toContain('pt-1 2026-11-10');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close program sheet' }));
    expect(screen.queryByRole('dialog', { name: 'Home program sheet' })).toBeNull();
    expect(onChangeSpy).not.toHaveBeenCalled();

    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.hep.exercises).toBeUndefined();
  });

  it("shows Last plan's memo only when a previous memo exists and never on read-only notes", () => {
    const prev = emptyPayloadV14();
    prev.plan.nextVisitMemo = 'Re-check knee flexion ROM and GP feedback';

    const { unmount } = render(<Harness previous={prev} />);
    expect(screen.getByTestId('plan-previous-memo').textContent).toBe(
      "Last plan's memo: Re-check knee flexion ROM and GP feedback",
    );
    unmount();

    // Hidden on read-only
    const { unmount: unmountRo } = render(<Harness previous={prev} readOnly />);
    expect(screen.queryByTestId('plan-previous-memo')).toBeNull();
    unmountRo();

    // Hidden when previous has no memo
    render(<Harness previous={emptyPayloadV14()} />);
    expect(screen.queryByTestId('plan-previous-memo')).toBeNull();
  });

  it('carries forward previous goals as Active after typed goals, reverses via Undo, and hides when absent', () => {
    const prev = emptyPayloadV14();
    prev.plan.goals = [
      {
        description: 'Run 5 km pain-free',
        term: 'Long-term',
        status: 'Progressing',
        measureBaseline: '1 km',
        target: '5 km',
      },
      {
        description: 'Descend stairs',
        term: 'Short-term',
        status: 'Revised',
        reason: 'Changed target',
      },
    ];

    const today = emptyPayloadV14();
    today.plan.goals = [{ description: 'Sleep undisturbed', term: 'Short-term', status: 'Active' }];

    const { unmount } = render(<Harness initial={today} previous={prev} />);
    fireEvent.click(screen.getByRole('button', { name: 'Carry forward 2 goals' }));

    const afterCarry = JSON.parse(
      screen.getByTestId('payload-json').textContent!,
    ) as AssessmentPayloadV14;
    expect(afterCarry.plan.goals).toEqual([
      { description: 'Sleep undisturbed', term: 'Short-term', status: 'Active' },
      {
        description: 'Run 5 km pain-free',
        term: 'Long-term',
        status: 'Active',
        measureBaseline: '1 km',
        target: '5 km',
      },
      {
        description: 'Descend stairs',
        term: 'Short-term',
        status: 'Active',
      },
    ]);

    // Undo toast reverses carry-forward, leaving typed goal intact
    const toast = screen.getByTestId('undo-toast');
    expect(toast.textContent).toContain('Carried forward 2 goals');
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));

    const afterUndo = JSON.parse(
      screen.getByTestId('payload-json').textContent!,
    ) as AssessmentPayloadV14;
    expect(afterUndo.plan.goals).toEqual([
      { description: 'Sleep undisturbed', term: 'Short-term', status: 'Active' },
    ]);
    unmount();

    // Absent with no previous goals
    render(<Harness previous={emptyPayloadV14()} />);
    expect(screen.queryByRole('button', { name: /Carry forward/ })).toBeNull();
  });

  it('fills Visits, Duration, and Next review from schedule presets relative to a future visit date', () => {
    render(<Harness visitDate="2099-11-10" />);

    // Visits: 1x, 2x, 3x, 5x/wk
    fireEvent.click(screen.getByRole('button', { name: '5×/wk' }));
    // Duration: 2, 4, 6, 8 wks
    fireEvent.click(screen.getByRole('button', { name: '2 wks' }));
    // Next review: +1 wk, +2 wks, +4 wks (no +6 wks duplicate)
    expect(screen.queryByRole('button', { name: '+6 wks' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+2 wks' }));

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.frequencyPerWeek).toBe(5);
    expect(p.plan.durationWeeks).toBe(2);
    expect(p.plan.nextReview).toBe('2099-11-24');

    fireEvent.click(screen.getByRole('button', { name: '+1 wk' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.nextReview).toBe('2099-11-17');

    fireEvent.click(screen.getByRole('button', { name: '+4 wks' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.nextReview).toBe('2099-12-08');
  });

  it('counts review presets from today when the visit date is in the past (a late-written note)', () => {
    render(<Harness visitDate="2020-01-10" />);
    fireEvent.click(screen.getByRole('button', { name: '+1 wk' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    // "Today" is the clinic's date (its time zone), not the machine's: they differ for a few hours every night.
    const [y, m, day] = clinicToday(testClinic).split('-').map(Number);
    const expected = new Date(Date.UTC(y, m - 1, day + 7)).toISOString().slice(0, 10);
    expect(p.plan.nextReview).toBe(expected);
    expect(p.plan.nextReview! > '2020-02-01').toBe(true);
  });

  it('the Other box shows only a non-preset value, accepts 12, and the plan shows total visits and an End of plan review', () => {
    render(<Harness visitDate="2099-11-10" />);
    const freq = screen.getByLabelText('Visits per week') as HTMLInputElement;
    const dur = screen.getByLabelText('Duration in weeks') as HTMLInputElement;

    fireEvent.click(screen.getByRole('button', { name: '2×/wk' }));
    expect(freq.value).toBe(''); // the selected chip already says 2

    fireEvent.change(freq, { target: { value: '1' } });
    fireEvent.change(freq, { target: { value: '12' } });
    expect(freq.value).toBe('12');
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.frequencyPerWeek).toBe(12);

    fireEvent.change(dur, { target: { value: '3' } });
    expect(screen.getByTestId('plan-visits-total').textContent).toMatch(/36 visits over 3 weeks/);
    fireEvent.click(screen.getByRole('button', { name: 'End of plan' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.plan.nextReview).toBe('2099-12-01'); // 21 days after 2099-11-10
  });

  it('the Other box commits only whole numbers inside its range and keeps the typed text otherwise', () => {
    render(<Harness visitDate="2099-11-10" />);
    const freq = screen.getByLabelText('Visits per week') as HTMLInputElement;
    const read = () => (JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14).plan.frequencyPerWeek;

    fireEvent.change(freq, { target: { value: '12' } });
    expect(read()).toBe(12);
    for (const bad of ['0', '-2', '1.5', '99']) {
      fireEvent.change(freq, { target: { value: bad } });
      expect(read()).toBe(12); // the saved value is not touched
      expect(freq.value).toBe(bad); // the typed text stays
    }
    fireEvent.change(freq, { target: { value: '' } });
    expect(read()).toBeUndefined();
  });

  it('warns quietly when the chosen review date has already passed', () => {
    render(<Harness visitDate="2099-11-10" />);
    fireEvent.change(screen.getByLabelText('Next review date'), { target: { value: '2020-01-01' } });
    expect(screen.queryByTestId('plan-review-passed')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Next review date'), { target: { value: '2099-12-01' } });
    expect(screen.queryByTestId('plan-review-passed')).toBeNull();
  });

  it('uses the Labels layout with 4 blocks in order, no inner boxes or paper panels, and no hand-made + underline buttons', () => {
    const prev = emptyPayloadV14();
    prev.plan.nextVisitMemo = 'Check heel raise tolerance next visit.';
    prev.plan.goals = [{ description: 'Walk 30 min pain-free', term: 'Short-term', status: 'Active' }];

    const { container } = render(<Harness previous={prev} />);

    // Open all disclosure blocks so every sub-area is mounted and checked
    fireEvent.click(screen.getByRole('button', { name: '+ Goal detail & more goals' }));
    fireEvent.click(screen.getByRole('button', { name: /^\+ Home exercises/ }));
    fireEvent.click(screen.getByRole('button', { name: /\+ More \(load/ }));
    fireEvent.click(screen.getByRole('button', { name: /^\+ Criteria & next steps/ }));
    fireEvent.click(screen.getByRole('button', { name: /^\+ Education/ }));
    fireEvent.click(screen.getByRole('button', { name: /^\+ Next-visit memo/ }));

    const headings = Array.from(container.querySelectorAll('h3')).map((h) => h.textContent?.trim());
    expect(headings).toEqual(['Goals', 'Schedule', 'Home exercises', 'More']);

    // No inner rounded-xl bordered cards
    expect(container.querySelectorAll('[class*="rounded-xl border"]').length).toBe(0);

    // No non-button elements using a bg-[var(--paper)] panel background
    const paperPanels = Array.from(container.querySelectorAll('[class*="bg-[var(--paper)]"]')).filter(
      (el) =>
        el.tagName !== 'BUTTON' &&
        el.className.split(/\s+/).some((cls) => cls.startsWith('bg-[var(--paper)]')),
    );
    expect(paperPanels).toHaveLength(0);

    // No hand-made teal-text + underline buttons
    const handmadePlusBtns = Array.from(container.querySelectorAll('button')).filter(
      (btn) => btn.className.includes('hover:underline') && btn.textContent?.trim().startsWith('+'),
    );
    expect(handmadePlusBtns).toHaveLength(0);
  });

  it('renders Rehab phase and Reason for discharge as wrapping ChipButton pills with deselect (Slice 2 R1)', () => {
    render(<Harness />);

    const phaseGroup = screen.getByRole('group', { name: 'Rehab phase' });
    expect(phaseGroup.className).toContain('flex-wrap');
    expect(phaseGroup.className).not.toContain('overflow-hidden rounded-lg border');

    const dischargeBtn = within(phaseGroup).getByRole('button', { name: 'Discharge' });
    expect(dischargeBtn.className).toContain('rounded-full');
    fireEvent.click(dischargeBtn);
    expect(dischargeBtn.getAttribute('aria-pressed')).toBe('true');

    const reasonGroup = screen.getByRole('group', { name: 'Reason for discharge' });
    expect(reasonGroup.className).toContain('flex-wrap');
    const goalsMetBtn = within(reasonGroup).getByRole('button', { name: 'Goals met' });
    expect(goalsMetBtn.className).toContain('rounded-full');
    fireEvent.click(goalsMetBtn);
    expect(goalsMetBtn.getAttribute('aria-pressed')).toBe('true');
    // Tapping again deselects
    fireEvent.click(goalsMetBtn);
    expect(goalsMetBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(dischargeBtn);
    expect(dischargeBtn.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('PlanSection — carried goals review (A1)', () => {
  function carriedPayload(): AssessmentPayloadV14 {
    const p = emptyPayloadV14('e', 'followup');
    p.plan.goals = [
      { description: 'Climb stairs pain-free', term: 'Short-term', status: 'Active', targetDate: '2027-01-15' },
      { description: 'Run 5 km', term: 'Long-term', status: 'Progressing' },
    ];
    p.planGoalsCarried = { from: '2026-11-01', confirmed: false };
    return p;
  }
  const readJson = () => JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}') as AssessmentPayloadV14;

  it('shows a review strip with status pills for each carried goal', () => {
    render(<Harness initial={carriedPayload()} previous={emptyPayloadV14()} />);
    const strip = screen.getByTestId('plan-goals-carried');
    expect(strip.textContent).toContain('Goals from last assessment (01/11): review each');
    const row0 = screen.getByTestId('plan-goal-review-0');
    expect(within(row0).getByRole('button', { name: 'Met' })).toBeTruthy();
    expect(within(row0).getByRole('button', { name: 'Progressing' })).toBeTruthy();
    expect(within(row0).getByRole('button', { name: 'Dropped' })).toBeTruthy();
    expect(within(screen.getByTestId('plan-goal-review-1')).getByRole('button', { name: 'Progressing' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('tapping a status pill sets the status and confirms the carry', () => {
    render(<Harness initial={carriedPayload()} previous={emptyPayloadV14()} />);
    fireEvent.click(within(screen.getByTestId('plan-goal-review-0')).getByRole('button', { name: 'Met' }));
    const after = readJson();
    expect(after.plan.goals?.[0].status).toBe('Met');
    expect(after.plan.goals?.[0].description).toBe('Climb stairs pain-free');
    expect(after.planGoalsCarried).toEqual({ from: '2026-11-01', confirmed: true });
    expect(screen.queryByTestId('plan-goals-carried')).toBeNull();
  });

  it('Dropped is stored as Discontinued, and Met / Dropped goals stay in the payload', () => {
    render(<Harness initial={carriedPayload()} previous={emptyPayloadV14()} />);
    fireEvent.click(within(screen.getByTestId('plan-goal-review-1')).getByRole('button', { name: 'Dropped' }));
    const after = readJson();
    expect(after.plan.goals).toHaveLength(2);
    expect(after.plan.goals?.[1].status).toBe('Discontinued');
  });

  it('editing a goal confirms the carry, and Keep all as is confirms without changing goals', () => {
    const { unmount } = render(<Harness initial={carriedPayload()} previous={emptyPayloadV14()} />);
    fireEvent.change(screen.getByLabelText('Goal 1 description'), { target: { value: 'Climb two flights' } });
    expect(readJson().planGoalsCarried?.confirmed).toBe(true);
    unmount();
    render(<Harness initial={carriedPayload()} previous={emptyPayloadV14()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep all as is' }));
    const after = readJson();
    expect(after.planGoalsCarried?.confirmed).toBe(true);
    expect(after.plan.goals?.map((g) => g.status)).toEqual(['Active', 'Progressing']);
  });

  it('no strip without the marker, and no duplicate manual carry button once goals were auto-carried', () => {
    const plain = carriedPayload();
    delete plain.planGoalsCarried;
    const prev = emptyPayloadV14();
    prev.plan.goals = [{ description: 'Old goal', term: 'Short-term', status: 'Active' }];
    const { unmount } = render(<Harness initial={plain} previous={prev} />);
    expect(screen.queryByTestId('plan-goals-carried')).toBeNull();
    unmount();
    render(<Harness initial={carriedPayload()} previous={prev} />);
    expect(screen.queryByRole('button', { name: /Carry forward/ })).toBeNull();
  });
});

describe('PlanSection: Home exercises library pick', () => {
  const lib = (over: Record<string, unknown>) => ({
    id: 'lib-1', title: 'Bridge', otherNames: [], doseType: 'reps', defaultSets: 3, defaultReps: 12, defaultHoldSeconds: null,
    defaultDurationSeconds: null, defaultSessionsPerDay: 2, ...over,
  });

  it('picking a library exercise fills its name, saved dose, frequency and library id', async () => {
    listCachedExercises.mockResolvedValue([lib({})]);
    render(<Harness patientId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Home exercises' }));
    const name = screen.getByLabelText('Exercise 1 name');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Brid' } });
    fireEvent.click(await within(await screen.findByTestId('exercise-name-suggestions')).findByRole('button', { name: 'Bridge' }));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.hep.exercises?.[0]).toEqual({ name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 12, frequency: '2x/day' });
  });

  it('keeps numbers already typed and drops the library link when the name is edited afterwards', async () => {
    listCachedExercises.mockResolvedValue([lib({})]);
    render(<Harness patientId="p1" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Home exercises' }));
    fireEvent.change(screen.getByLabelText('Exercise 1 sets'), { target: { value: '5' } });
    const name = screen.getByLabelText('Exercise 1 name');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Brid' } });
    fireEvent.click(await within(await screen.findByTestId('exercise-name-suggestions')).findByRole('button', { name: 'Bridge' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.hep.exercises?.[0]).toMatchObject({ name: 'Bridge', exerciseId: 'lib-1', sets: 5, reps: 12 });
    fireEvent.change(screen.getByLabelText('Exercise 1 name'), { target: { value: 'Bridge on ball' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.hep.exercises?.[0].exerciseId).toBeUndefined();
    expect(p.hep.exercises?.[0].name).toBe('Bridge on ball');
  });

  it('Copy from Intervention fills Home exercises from the Intervention exercise lines', () => {
    const initial = emptyPayloadV14();
    initial.treatment.interventionDosage = [
      { category: 'Therapeutic exercise', type: 'Strengthening (general)', exercises: [{ name: 'Wall squat', sets: 3, reps: 10 }] },
    ];
    render(<Harness initial={initial} />);
    fireEvent.click(screen.getByTestId('copy-from-intervention'));
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.hep.exercises).toEqual([{ name: 'Wall squat', sets: 3, reps: 10 }]);
  });

  it('has no Copy from Intervention button when Intervention has no exercises', () => {
    render(<Harness />);
    expect(screen.queryByTestId('copy-from-intervention')).toBeNull();
  });
});
