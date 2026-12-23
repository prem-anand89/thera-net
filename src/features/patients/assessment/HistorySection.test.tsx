// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { historySentence } from '@/domain/assessment/sentences/history';
import { HistorySection } from './HistorySection';

afterEach(cleanup);

function Harness({
  initial,
  today = '2026-11-27',
}: {
  initial?: AssessmentPayloadV14;
  today?: string;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <HistorySection
        payload={payload}
        onChange={(updater) => setPayload(updater)}
        readOnly={false}
        today={today}
      />
      <output data-testid="hx-fold">{historySentence(payload, 'fold')}</output>
      <output data-testid="hx-print">{historySentence(payload, 'print')}</output>
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

// These tests drive the whole section through a golden case: slow by design, so a longer limit than the default 15 s.
describe('HistorySection (P3 slice 2)', { timeout: 60_000 }, () => {
  it('rebuilds golden Case L History through the UI and matches fold and print exactly', () => {
    const expectedL = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../domain/assessment/golden/expected/L-full-record.json'),
        'utf8',
      ),
    ) as { export: { sections: { 'sec-history': { fold: string; print: string } } } };

    render(<Harness />);

    // 1. Surgery: 2021-05, Knee, Right, Meniscectomy, Full, Adherent scar
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 1 date' }));
    fireEvent.change(screen.getByLabelText('Surgery 1 date year'), { target: { value: '2021' } });
    fireEvent.change(screen.getByLabelText('Surgery 1 date month'), { target: { value: '05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.change(screen.getByLabelText('Surgery 1 region'), { target: { value: 'knee' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Surgery 1 side' })).getByRole('button', { name: 'Right' }));
    fireEvent.change(screen.getByLabelText('Surgery 1 detail'), {
      target: { value: 'Meniscectomy' },
    });
    fireEvent.click(within(screen.getByRole('group', { name: 'Surgery 1 recovery' })).getByRole('button', { name: 'Recovered' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adherent scar' }));

    // 2. Past Injury: 2018, Ankle / Foot, Left, Ankle sprain, Partial
    fireEvent.click(screen.getByRole('button', { name: '+ Past Injury' }));
    fireEvent.click(screen.getByRole('button', { name: 'Injury 1 date' }));
    fireEvent.change(screen.getByLabelText('Injury 1 date year'), { target: { value: '2018' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.change(screen.getByLabelText('Injury 1 region'), { target: { value: 'ankle' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 side' })).getByRole('button', { name: 'Left' }));
    fireEvent.change(screen.getByLabelText('Injury 1 detail'), {
      target: { value: 'Ankle sprain' },
    });
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 recovery' })).getByRole('button', { name: 'Residual issues' }));

    // 3. Past Pain Episode: 2023-09, Shoulder, Left, Ongoing intermittent
    fireEvent.click(screen.getByRole('button', { name: '+ Pain Episode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pain 1 date' }));
    fireEvent.change(screen.getByLabelText('Pain 1 date year'), { target: { value: '2023' } });
    fireEvent.change(screen.getByLabelText('Pain 1 date month'), { target: { value: '09' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.change(screen.getByLabelText('Pain 1 region'), { target: { value: 'shoulder' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Pain 1 side' })).getByRole('button', { name: 'Left' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Pain 1 status' })).getByRole('button', { name: 'Ongoing intermittent' }));

    // 4. Medical conditions: Hypertension
    fireEvent.click(screen.getByRole('button', { name: '+ Conditions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hypertension' }));

    // 5. Medications & Allergies
    fireEvent.click(screen.getByRole('button', { name: '+ Medications & allergies' }));
    fireEvent.click(screen.getByRole('button', { name: 'NSAIDs' }));
    fireEvent.change(screen.getByLabelText('Medications'), {
      target: { value: 'Amlodipine 5 mg' },
    });
    fireEvent.keyDown(screen.getByLabelText('Medications'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Adhesive' }));
    fireEvent.change(screen.getByLabelText(/Allergies/), { target: { value: 'Penicillin' } });

    // 6. Family history: Parent — Osteoarthritis
    fireEvent.click(screen.getByRole('button', { name: '+ Family' }));
    fireEvent.change(screen.getByLabelText('Family history 1 relation'), {
      target: { value: 'Parent' },
    });
    fireEvent.change(screen.getByLabelText('Family history 1 condition'), {
      target: { value: 'Osteoarthritis' },
    });

    // 7. Lifestyle: Smoking Former, Alcohol Occasional
    fireEvent.click(screen.getByRole('button', { name: '+ Lifestyle' }));
    const smokingGroup = screen.getByRole('group', { name: 'Smoking status' });
    fireEvent.click(within(smokingGroup).getByRole('button', { name: 'Former' }));
    const alcoholGroup = screen.getByRole('group', { name: 'Alcohol use' });
    fireEvent.click(within(alcoholGroup).getByRole('button', { name: 'Occasional' }));

    // Picking areas names the ankle as "ankle"; the golden fixture (an old note with only the combined region
    // "Ankle / Foot") says "ankle and foot". Everything else is word for word the golden text.
    const withAreas = (t: string) => t.replace('left ankle and foot', 'left ankle');
    expect(screen.getByTestId('hx-fold').textContent).toBe(
      withAreas(expectedL.export.sections['sec-history'].fold),
    );
    expect(screen.getByTestId('hx-print').textContent).toBe(
      withAreas(expectedL.export.sections['sec-history'].print),
    );
  });

  it('cancels "No relevant history" automatically once any history entry is added', () => {
    render(<Harness />);

    const noHistoryBtn = screen.getByRole('button', { name: '✓ No relevant history' });
    fireEvent.click(noHistoryBtn);
    expect(screen.getByTestId('hx-fold').textContent).toBe('No relevant history.');

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.statements?.noRelevantHistory).toBe(true);

    // Adding a surgery row immediately cancels noRelevantHistory
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.statements?.noRelevantHistory).toBeUndefined();
    expect(p.history.surgeries).toHaveLength(1);

    // Removing the last surgery row removes the surgeries key (keeps absent)
    fireEvent.click(screen.getByRole('button', { name: 'Remove surgery 1' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries).toBeUndefined();

    // Past pain episode includes optional detail text input that feeds historySentence
    fireEvent.click(screen.getByRole('button', { name: '+ Pain Episode' }));
    fireEvent.change(screen.getByLabelText('Pain 1 region'), { target: { value: 'lowBack' } });
    fireEvent.change(screen.getByLabelText('Pain 1 detail'), {
      target: { value: 'Sciatica flare-up' },
    });
    expect(screen.getByTestId('hx-print').textContent).toContain(
      'Past pain episode: Sciatica flare-up, low back.',
    );
  });

  it('shows a plain carried line with editors always visible, confirms on "Still the same", and lets a surgery be added after confirming', () => {
    const carried = emptyPayloadV14();
    carried.history = { medicalConditions: ['Hypertension'] };
    carried.historyCarried = { from: '2026-10-15', confirmed: false };

    render(<Harness initial={carried} />);

    // Plain carried line (no bordered/tinted box)
    const line = screen.getByTestId('history-carried-line');
    expect(line.textContent).toContain('From the last assessment, 15 Oct 2026');
    expect(line.className).not.toContain('bg-[var(--teal-mist)]');
    expect(line.className).not.toContain('rounded-xl');

    // Editors stay visible while not confirmed
    expect(screen.getByTestId('history-compact-bar')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Hypertension' })[0]).toBeTruthy();

    // "Still the same" confirms and keeps editors visible
    fireEvent.click(screen.getByRole('button', { name: 'Still the same' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.historyCarried).toEqual({ from: '2026-10-15', confirmed: true });
    expect(line.textContent).toContain('Unchanged since 15 Oct 2026');
    expect(screen.queryByRole('button', { name: 'Still the same' })).toBeNull();
    expect(screen.getByTestId('history-compact-bar')).toBeTruthy();

    // A surgery can still be added after confirming
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries).toHaveLength(1);
  });

  it('supports "Mark as unremarkable" for medical conditions and removes key on Edit', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: '+ Conditions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as unremarkable' }));
    expect(screen.getByTestId('hx-fold').textContent).toBe('No relevant medical conditions.');

    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.medicalConditionsUnremarkable).toBe(true);
    expect(p.history.medicalConditions).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.medicalConditionsUnremarkable).toBeUndefined();
  });

  it('starts collapsed to one compact bar and uses one-line inputs for medications and allergies', () => {
    render(<Harness />);

    const bar = screen.getByTestId('history-compact-bar');
    expect(within(bar).getByRole('button', { name: '✓ No relevant history' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: '+ Surgery / injury / pain' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: '+ Conditions' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: '+ Medications & allergies' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: '+ Family' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: '+ Lifestyle' })).toBeTruthy();

    // Sub-panels stay closed until tapped
    expect(screen.queryByRole('button', { name: 'Hypertension' })).toBeNull();
    expect(screen.queryByLabelText('Medications')).toBeNull();

    // Medications & allergies use one-line <input type="text"> (no tall <textarea>s)
    fireEvent.click(within(bar).getByRole('button', { name: '+ Medications & allergies' }));
    const meds = screen.getByLabelText('Medications');
    const allergies = screen.getByLabelText(/Allergies/);
    expect(meds.tagName).toBe('INPUT');
    expect(allergies.tagName).toBe('INPUT');

    // Colour rules: Adhesive = caution, None & NKDA = clear, and "+" toggle shows count when populated
    const adhesive = screen.getByRole('button', { name: 'Adhesive' });
    fireEvent.click(adhesive);
    expect(adhesive.getAttribute('data-tone')).toBe('caution');
    expect(adhesive.className).toContain('--amber');

    const noneBtn = screen.getByRole('button', { name: 'None' });
    fireEvent.click(noneBtn);
    expect(noneBtn.getAttribute('data-tone')).toBe('clear');
    expect(noneBtn.className).toContain('--moss');

    expect(within(bar).getByRole('button', { name: /Medications & allergies · 2/ })).toBeTruthy();

    fireEvent.click(within(bar).getByRole('button', { name: '+ Conditions' }));
    const osteo = screen.getByRole('button', { name: 'Osteoporosis' });
    fireEvent.click(osteo);
    // A condition chip is a plain tag, not an alarm; the caution shows quietly in Safety alerts (owner, 2026-12-22).
    expect(osteo.getAttribute('data-tone')).not.toBe('caution');
    expect(within(bar).getByRole('button', { name: /Conditions · 1/ })).toBeTruthy();
  });
});

describe('HistorySection — One-line date picker (P3 slice 13)', { timeout: 60_000 }, () => {
  it('links Year and yrs ago both ways, disables Month until Year is set, validates invalid/future dates, clears cleanly, and renders no year/month pills', () => {
    render(<Harness today="2026-11-27" />);

    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 1 date' }));

    const panel = screen.getByTestId('partial-date-panel');
    // Plain one-line picker: left-accent indent only (U3), no rounded box or tinted panel
    expect(panel.className).toContain('border-l-2');
    expect(panel.className).not.toContain('rounded');
    expect(panel.className).not.toContain('bg-[var(--paper)]');

    const yearInput = within(panel).getByLabelText('Surgery 1 date year') as HTMLInputElement;
    const yrsAgoInput = within(panel).getByLabelText('Surgery 1 date years ago') as HTMLInputElement;
    const monthSelect = within(panel).getByLabelText('Surgery 1 date month') as HTMLSelectElement;
    const dayInput = within(panel).getByLabelText('Surgery 1 date day') as HTMLInputElement;

    // Month and Day are disabled until year has 4 digits
    expect(monthSelect.disabled).toBe(true);
    expect(dayInput.disabled).toBe(true);

    // No year or month pill buttons render inside the picker
    expect(within(panel).queryByRole('button', { name: '2026' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: '2025' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Jan' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'May' })).toBeNull();

    // Year 2015 shows "11" yrs ago (with today = 2026-11-27)
    fireEvent.change(yearInput, { target: { value: '2015' } });
    expect(yrsAgoInput.value).toBe('11');
    expect(monthSelect.disabled).toBe(false);
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBe('2015');

    // Clear empties the date and closes the picker
    fireEvent.click(within(panel).getByRole('button', { name: 'Clear' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBeUndefined();
    expect(screen.queryByTestId('partial-date-panel')).toBeNull();

    // Reopen: typing 11 in yrs ago sets Year to 2015
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 1 date' }));
    const panel2 = screen.getByTestId('partial-date-panel');
    const year2 = within(panel2).getByLabelText('Surgery 1 date year') as HTMLInputElement;
    const yrsAgo2 = within(panel2).getByLabelText('Surgery 1 date years ago') as HTMLInputElement;
    const month2 = within(panel2).getByLabelText('Surgery 1 date month') as HTMLSelectElement;
    const day2 = within(panel2).getByLabelText('Surgery 1 date day') as HTMLInputElement;

    fireEvent.change(yrsAgo2, { target: { value: '11' } });
    expect(year2.value).toBe('2015');
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBe('2015');

    // Day 31 in February shows "That month has 28 days" and is not saved
    fireEvent.change(month2, { target: { value: '02' } });
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBe('2015-02');

    fireEvent.change(day2, { target: { value: '31' } });
    expect(screen.getByTestId('partial-date-problem').textContent).toBe('That month has 28 days');
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBe('2015-02');

    // Choosing "Earlier…" switches to a 4-digit year input where a 2027 year shows "That's after today" and is not saved
    fireEvent.change(year2, { target: { value: 'earlier' } });
    const customYear = within(panel2).getByLabelText('Surgery 1 date year') as HTMLInputElement;
    expect(customYear.tagName).toBe('INPUT');
    fireEvent.change(customYear, { target: { value: '2027' } });
    expect(screen.getByTestId('partial-date-problem').textContent).toBe("That's after today");
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.date).toBeUndefined();
  });

  it('gives timeline detail and family condition inputs full width on phones and indents the open date panel', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Pain Episode' }));

    const detailInput = screen.getByLabelText('Pain 1 detail');
    expect(detailInput.className).toContain('basis-full');
    expect(detailInput.className).toContain('tab:col-start-5');
    expect(detailInput.className.split(/\s+/)).not.toContain('flex-1');

    fireEvent.click(screen.getByRole('button', { name: 'Pain 1 date' }));
    const datePanel = screen.getByTestId('partial-date-panel');
    expect(datePanel.className).toContain('border-l-2');
    expect(datePanel.className).toContain('pl-3');

    fireEvent.click(screen.getByRole('button', { name: '+ Family' }));
    const condInput = screen.getByLabelText('Family history 1 condition');
    expect(condInput.className).toContain('basis-full');
    expect(condInput.className).toContain('tab:basis-0');
    expect(condInput.className).toContain('tab:flex-1');
    expect(condInput.className.split(/\s+/)).not.toContain('flex-1');
  });

  it('uses a reverse-chronological Year dropdown with Earlier… fallback, places the open Date panel right under the Date button on phones (C1), and scrolls newly opened panels into view (C4)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    try {
      render(<Harness today="2026-11-27" />);

      fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(screen.getByTestId('history-panel-timeline').getAttribute('data-highlighted')).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: '+ Past Injury' }));
      fireEvent.click(screen.getByRole('button', { name: 'Injury 1 date' }));

      const panel = screen.getByTestId('partial-date-panel');
      // Date panel wrapper sits directly after Date button on phones (order-6 basis-full tab:row-start-2)
      expect(panel.parentElement?.className).toContain('order-6');
      expect(panel.parentElement?.className).toContain('basis-full');
      expect(panel.parentElement?.className).toContain('tab:row-start-2'); // on tablet and desktop it opens as row 2, right under the row

      // Year is a reverse-chronological <select> from currentYear down to currentYear - 90 + Earlier…
      const yearSelect = within(panel).getByLabelText('Injury 1 date year') as HTMLSelectElement;
      expect(yearSelect.tagName).toBe('SELECT');
      const optVals = Array.from(yearSelect.options).map((o) => o.value);
      expect(optVals[0]).toBe('');
      expect(optVals[1]).toBe('2026');
      expect(optVals[2]).toBe('2025');
      expect(optVals[optVals.length - 2]).toBe('1936');
      expect(optVals[optVals.length - 1]).toBe('earlier');

      // Selecting "Earlier…" allows entering an older year like 1925
      fireEvent.change(yearSelect, { target: { value: 'earlier' } });
      const yearInput = within(panel).getByLabelText('Injury 1 date year') as HTMLInputElement;
      expect(yearInput.tagName).toBe('INPUT');
      fireEvent.change(yearInput, { target: { value: '1925' } });
      const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
      expect(p.history.traumas?.[0]?.date).toBe('1925');
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('lays each row out in two lines: side pills on line 1, recovery pills and scar under the Detail (P1.3)', () => {
    render(<Harness today="2026-11-27" />);

    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Past Injury' }));

    const surgeryRow = screen.getByTestId('history-timeline-row-surgery-0');
    const injuryRow = screen.getByTestId('history-timeline-row-trauma-0');

    for (const row of [surgeryRow, injuryRow]) {
      const grid = row.firstElementChild!;
      expect(grid.className).toContain('tab:grid');
      expect(grid.className).toContain('tab:grid-cols-[4rem_9rem_auto_6rem_minmax(0,1fr)_2rem]');
    }

    // Area and side (WHERE) come before Date (WHEN) in DOM, phone order and tablet grid columns
    const areaSel = screen.getByLabelText('Surgery 1 region');
    const sideGrp = screen.getByRole('group', { name: 'Surgery 1 side' });
    const dateBtn = screen.getByRole('button', { name: 'Surgery 1 date' });
    expect(areaSel.compareDocumentPosition(sideGrp) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sideGrp.compareDocumentPosition(dateBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(areaSel.className).toContain('order-2');
    expect(areaSel.className).toContain('tab:col-start-2');
    expect(sideGrp.parentElement?.className).toContain('order-4');
    expect(sideGrp.parentElement?.className).toContain('tab:col-start-3');
    expect(dateBtn.className).toContain('order-5');
    expect(dateBtn.className).toContain('tab:col-start-4');

    // The recovery pills sit on line 2, starting under the Detail column
    const surgeryRecovery = screen.getByRole('group', { name: 'Surgery 1 recovery' });
    const line2 = surgeryRecovery.parentElement!.parentElement!;
    expect(line2.className).toContain('tab:col-start-5');
    expect(line2.className).toContain('tab:row-start-2');

    // Adherent scar is offered on a Surgery; an Injury shows a quiet "+ Scar" until chosen or something is left
    const scarBtn = within(surgeryRow).getByRole('button', { name: 'Adherent scar' });
    expect(within(injuryRow).queryByRole('button', { name: 'Adherent scar' })).toBeNull();
    expect(within(injuryRow).getByRole('button', { name: '+ Scar' })).toBeTruthy();
    fireEvent.click(within(injuryRow).getByRole('button', { name: 'Residual issues' }));
    expect(within(injuryRow).getByRole('button', { name: 'Adherent scar' })).toBeTruthy();

    fireEvent.click(scarBtn);
    const p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries?.[0]?.adherentScar).toBe(true);
  });

  it('scrolls newly added History timeline rows into view, focuses the first control, and skips scrolling already-visible panels (P1.4)', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    try {
      render(<Harness today="2026-11-27" />);

      fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
      scrollSpy.mockClear();

      fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      const newRow = screen.getByTestId('history-timeline-row-surgery-0');
      expect(newRow.contains(document.activeElement)).toBe(true);

      // Already-visible panel (rect fully between sticky header and viewport bottom) is not scrolled
      scrollSpy.mockClear();
      const origRect = HTMLElement.prototype.getBoundingClientRect;
      HTMLElement.prototype.getBoundingClientRect = () =>
        ({ top: 200, bottom: 320, left: 0, right: 400, width: 400, height: 120, x: 0, y: 200, toJSON: () => {} }) as DOMRect;
      try {
        fireEvent.click(screen.getByRole('button', { name: '+ Conditions' }));
        expect(scrollSpy).not.toHaveBeenCalled();
      } finally {
        HTMLElement.prototype.getBoundingClientRect = origRect;
      }
    } finally {
      rafSpy.mockRestore();
    }
  });
});


describe('History — recovery pills, residual tags, still-present prompt', { timeout: 60_000 }, () => {
  const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

  it('pills store the old values; tags show only while something is left and clear on Recovered; the scar stays', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Past Injury' }));
    const rec = () => screen.getByRole('group', { name: 'Injury 1 recovery' });
    const resid = () => screen.getByRole('group', { name: 'Injury 1 residual' });

    expect(within(resid()).queryByRole('button', { name: 'Stiffness' })).toBeNull();
    fireEvent.click(within(rec()).getByRole('button', { name: 'Residual issues' }));
    expect(read().history.traumas?.[0].recovery).toBe('Partial');
    fireEvent.click(within(resid()).getByRole('button', { name: 'Stiffness' }));
    fireEvent.click(within(resid()).getByRole('button', { name: 'Instability' }));
    fireEvent.click(within(resid()).getByRole('button', { name: 'Adherent scar' }));
    expect(read().history.traumas?.[0].residual).toEqual(['Stiffness', 'Instability']);
    expect(screen.getByTestId('hx-fold').textContent).toContain('healed with residual stiffness and instability');

    fireEvent.click(within(rec()).getByRole('button', { name: 'Recovered' }));
    expect(read().history.traumas?.[0].recovery).toBe('Full');
    expect(read().history.traumas?.[0].residual).toBeUndefined();
    expect(read().history.traumas?.[0].adherentScar).toBe(true);
    // The row stays open while it is edited; Done turns it into one summary line, Edit opens it again.
    expect(screen.getByRole('group', { name: 'Injury 1 recovery' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Injury 1 done' }));
    const line = screen.getByTestId('history-summary-line');
    expect(line.textContent).toBe('full recovery; adherent scar');
    expect(screen.queryByRole('group', { name: 'Injury 1 recovery' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Injury 1' }));
    expect(within(resid()).queryByRole('button', { name: 'Stiffness' })).toBeNull();
  });

  it('a saved row reads as one summary line, worded as the note prints it; Edit and Done switch it', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [{ date: '2010-03', area: 'hand', region: 'Wrist / Hand', side: 'Right', detail: 'Distal radius fracture, ORIF', recovery: 'Partial', residual: ['Weakness'], adherentScar: true }];
    render(<Harness initial={p} />);
    expect(screen.getByTestId('history-summary-line').textContent).toBe('Distal radius fracture, ORIF — healed with residual weakness; adherent scar');
    expect(screen.queryByRole('group', { name: 'Surgery 1 recovery' })).toBeNull(); // no pills until Edit
    fireEvent.click(screen.getByRole('button', { name: 'Edit Surgery 1' }));
    fireEvent.change(screen.getByLabelText('Surgery 1 detail'), { target: { value: 'ORIF' } });
    expect(screen.getByLabelText('Surgery 1 detail')).toBeTruthy(); // typing keeps the row open
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 1 done' }));
    expect(screen.getByTestId('history-summary-line').textContent).toContain('ORIF — healed with residual weakness');
  });

  it('an old note keeps "Unknown" on its row; new rows never offer it', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [{ region: 'Knee', recovery: 'Unknown' }];
    render(<Harness initial={p} />);
    expect(screen.getByTestId('history-summary-line').textContent).toBe('recovery unknown');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Surgery 1' }));
    expect(screen.getByRole('button', { name: 'Unknown' })).toBeTruthy();
    cleanup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    expect(screen.queryByRole('button', { name: 'Unknown' })).toBeNull();
  });

  it('an ongoing past pain offers "add as a secondary complaint"; Add creates one, Not now hides the prompt', () => {
    const p = emptyPayloadV14();
    p.history.previousPainHistory = [{ date: '2024-06', region: 'Knee', side: 'Left', detail: 'Knee ache', status: 'Ongoing constant' }];
    render(<Harness initial={p} today="2026-11-27" />);
    expect(screen.getByTestId('still-present-prompt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.queryByTestId('still-present-prompt')).toBeNull();
    const sec = read().chiefComplaint.secondaryComplaints ?? [];
    expect(sec).toHaveLength(1);
    expect(sec[0]).toMatchObject({ complaintAreas: ['knee'], region: 'Knee', side: 'Left', since: 'Years' });

    cleanup();
    const q = emptyPayloadV14();
    q.history.previousPainHistory = [{ date: '2026-09', region: 'Hip', side: 'Right', status: 'Ongoing intermittent' }];
    render(<Harness initial={q} today="2026-11-27" />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('still-present-prompt')).toBeNull();
    expect(read().chiefComplaint.secondaryComplaints).toBeUndefined();
  });

  it('a resolved past pain shows no prompt', () => {
    const p = emptyPayloadV14();
    p.history.previousPainHistory = [{ region: 'Knee', status: 'Resolved' }];
    render(<Harness initial={p} />);
    expect(screen.queryByTestId('still-present-prompt')).toBeNull();
  });
});

describe('History — area picker', { timeout: 60_000 }, () => {
  const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

  it('offers the individual areas by body part; the heel is its own entry and reads "left heel"', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Surgery / injury / pain' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Past Injury' }));
    const sel = screen.getByLabelText('Injury 1 region') as HTMLSelectElement;
    const labels = [...sel.options].map((o) => o.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Ankle', 'Foot', 'Heel', 'Lower leg', 'Scapula', 'Low back', 'Other']));
    expect(labels).not.toContain('Ankle / Foot');
    fireEvent.change(sel, { target: { value: 'heel' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 side' })).getByRole('button', { name: 'Left' }));
    const row = read().history.traumas?.[0];
    expect(row).toMatchObject({ area: 'heel', region: 'Ankle / Foot', side: 'Left' });
    expect(screen.getByTestId('hx-fold').textContent).toContain('left heel');
  });

  it('an older entry with only a region shows it as "older entry" until an area is picked', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [{ region: 'Ankle / Foot', side: 'Left', detail: 'Repair' }];
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Surgery 1' }));
    const sel = screen.getByLabelText('Surgery 1 region') as HTMLSelectElement;
    expect([...sel.options].some((o) => /Ankle \/ Foot \(older entry/.test(o.textContent ?? ''))).toBe(true);
    expect(screen.getByTestId('hx-fold').textContent).toContain('left ankle and foot'); // wording unchanged
    fireEvent.change(sel, { target: { value: 'foot' } });
    expect(screen.getByTestId('hx-fold').textContent).toContain('left foot');
    expect(read().history.surgeries?.[0]).toMatchObject({ area: 'foot', region: 'Ankle / Foot' });
  });
});

describe('HistorySection — conditions and medicines as tags', { timeout: 60_000 }, () => {
  it('a mastectomy patient: cancer in remission with a lymphoedema caution, a pasted medicine list and a blood thinner', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Conditions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancer' }));
    // Cancer asks for its status; In remission is a plain tag with no warning box
    fireEvent.click(within(screen.getByRole('group', { name: 'Cancer status' })).getByRole('button', { name: 'In remission' }));
    fireEvent.change(screen.getByLabelText('Since'), { target: { value: '2022' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lymphoedema risk' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancer done' }));
    const tags = screen.getByTestId('history-condition-tags');
    expect(tags.textContent).toContain('2022');
    expect(tags.textContent).toContain('in remission');
    expect(tags.textContent).toContain('Lymphoedema risk');
    expect(screen.queryByText(/cleared if cancer is active/)).toBeNull();
    expect(screen.getByTestId('hx-print').textContent).toBe('Medical conditions: Cancer (in remission, 2022).');
    expect(JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}').history.conditionDetails.Cancer.cautions).toEqual([
      'Lymphoedema risk',
    ]);

    fireEvent.click(screen.getByRole('button', { name: '+ Medications & allergies' }));
    const input = screen.getByLabelText('Medications');
    fireEvent.change(input, { target: { value: 'Metformin 500 mg BD, Apixaban 5 mg' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(screen.getByTestId('history-med-current')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Edit Metformin 500 mg BD',
      'Edit Apixaban 5 mg',
    ]);
    // The blood thinner pre-answers Safety
    const json = JSON.parse(screen.getByTestId('payload-json').textContent ?? '{}');
    expect(json.screening.bloodThinner).toEqual({ yes: true, details: 'Apixaban 5 mg' });
  });

  it('opens an old note unchanged: the single medications line becomes Current tags', () => {
    const p = emptyPayloadV14();
    p.history.medications = 'NSAIDs, Amlodipine 5 mg';
    p.history.medicalConditions = ['Hypertension'];
    render(<Harness initial={p} />);
    expect(within(screen.getByTestId('history-med-current')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Edit NSAIDs',
      'Edit Amlodipine 5 mg',
    ]);
    expect(screen.getByTestId('hx-print').textContent).toBe(
      'Medical conditions: Hypertension. Medications: NSAIDs, Amlodipine 5 mg.'
    );
  });

  it('a past medicine moves to the Past line and prints under Past medications', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '+ Medications & allergies' }));
    const input = screen.getByLabelText('Medications');
    fireEvent.change(input, { target: { value: 'Prednisolone' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Prednisolone' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Prednisolone status' })).getByRole('button', { name: 'Past' }));
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'Mar – Jun 2023' } });
    expect(within(screen.getByTestId('history-med-past')).getByRole('button', { name: 'Prednisolone done' })).toBeTruthy();
    expect(screen.getByTestId('history-med-past').textContent).toContain('Mar – Jun 2023');
    expect(screen.getByTestId('hx-print').textContent).toBe('Past medications: Prednisolone (Mar – Jun 2023).');
  });

  it('marks a recent surgery and writes the surgeon restrictions into the note once', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [
      { date: '2026-11-06', area: 'abdomen', detail: 'Hernia repair' },
      { date: '2024-02', region: 'Knee', detail: 'Meniscectomy' },
    ];
    render(<Harness initial={p} />);
    expect(screen.getAllByTestId('recent-surgery')).toHaveLength(1);
    expect(screen.getByText('Recent · 3 weeks ago')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Add surgeon's restrictions" }));
    fireEvent.change(screen.getByLabelText("Surgery 1 surgeon's restrictions"), {
      target: { value: 'No lifting over 5 kg' },
    });
    const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(read().treatment.loadManagement?.restrictions).toBe('No lifting over 5 kg');
    fireEvent.click(within(screen.getByTestId('recent-surgery')).getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Restrictions: No lifting over 5 kg')).toBeTruthy();
  });
});
