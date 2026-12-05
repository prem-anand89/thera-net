// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { FmHistoryCard } from './FmHistoryCard';

afterEach(cleanup);

function payload() {
  const p = emptyPayloadV14();
  p.history.traumas = [{ date: '2023-06', region: 'Ankle / Foot', area: 'ankle', side: 'Right', detail: 'Inversion sprain', recovery: 'Partial', residual: ['Stiffness', 'Instability'] }];
  p.history.surgeries = [{ date: '2019-03', region: 'Knee', area: 'knee', side: 'Left', detail: 'Arthroscopy', recovery: 'Full', adherentScar: true }];
  p.history.previousPainHistory = [{ date: '2024', region: 'Hip', detail: 'Hip pain after running', status: 'Resolved' }];
  return p;
}

describe('FM Card 2 — History (read-only)', () => {
  it('lists the Core rows newest first with the segment, status and residual tags; an old region-only row offers both segments', () => {
    render(<FmHistoryCard payload={payload()} />);
    const rows = screen.getAllByTestId('fm-history-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Hip pain after running — resolved');
    expect(rows[0].textContent).toContain('CX / PV'); // region only (older row): both segments
    expect(rows[1].textContent).toMatch(/TA\s*Ankle · R/); // segment, area and side in one column
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Type', 'Where', 'When', 'What happened', '']);
    // One summary line per row, worded as the note prints it — no pills.
    expect(within(rows[1]).getByTestId('history-summary-line').textContent).toBe('Inversion sprain — healed with residual stiffness and instability');
    expect(within(rows[2]).getByTestId('history-summary-line').textContent).toBe('Arthroscopy — full recovery; adherent scar');
    expect(within(rows[1]).queryByRole('button')).toBeNull(); // read-only: no Edit
  });
  it('a phone gets one block per row; an empty history says so', () => {
    const { unmount } = render(<FmHistoryCard payload={payload()} isPhone />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByTestId('fm-history-row')).toHaveLength(3);
    unmount();
    render(<FmHistoryCard payload={emptyPayloadV14()} />);
    expect(screen.getByTestId('fm-history-empty')).toBeTruthy();
  });
});

import { useState } from 'react';
import { fireEvent } from '@testing-library/react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';

function EditHarness({ initial }: { initial: AssessmentPayloadV14 }) {
  const [p, setP] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmHistoryCard payload={p} onChange={(u) => setP(u)} readOnly={false} />
      <pre data-testid="payload-json">{JSON.stringify(p)}</pre>
    </AssessmentUndoProvider>
  );
}
const read = () => JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;

describe('FM Card 2 — editing in place', () => {
  it('status pills, residual tags and the scar change the Core row; Recovered clears the tags', () => {
    render(<EditHarness initial={payload()} />);
    // A saved row reads as one line; Edit opens it.
    expect(screen.queryByRole('group', { name: 'Injury 1 recovery' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Injury 1' }));
    const rec = screen.getByRole('group', { name: 'Injury 1 recovery' });
    fireEvent.click(within(rec).getByRole('button', { name: 'Still symptomatic' }));
    expect(read().history.traumas?.[0]).toMatchObject({ recovery: 'Ongoing', residual: ['Stiffness', 'Instability'] });
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 residual' })).getByRole('button', { name: 'Weakness' }));
    expect(read().history.traumas?.[0].residual).toEqual(['Stiffness', 'Instability', 'Weakness']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 recovery' })).getByRole('button', { name: 'Recovered' }));
    expect(read().history.traumas?.[0]).toMatchObject({ recovery: 'Full' });
    expect(read().history.traumas?.[0].residual).toBeUndefined();
    // Done closes the row into its summary line; Edit opens it again.
    fireEvent.click(screen.getByRole('button', { name: 'Injury 1 done' }));
    expect(screen.queryByRole('group', { name: 'Injury 1 recovery' })).toBeNull();
    expect(screen.getAllByTestId('history-summary-line').some((el) => el.textContent === 'Inversion sprain — full recovery')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Injury 1' }));
    expect(screen.getByRole('group', { name: 'Injury 1 recovery' })).toBeTruthy();
  });

  it('an older region-only row is tagged by picking an area (the segment follows); remove has Undo', () => {
    const p = payload();
    p.history.previousPainHistory = [{ date: '2024', region: 'Hip', detail: 'Hip pain', status: 'Resolved' }];
    render(<EditHarness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Past pain 1' }));
    const area = screen.getByLabelText('Past pain 1 area') as HTMLSelectElement;
    expect([...area.options].some((o) => /CX \/ PV Hip \/ Pelvis \(older entry/.test(o.textContent ?? ''))).toBe(true);
    fireEvent.change(area, { target: { value: 'groin' } });
    expect(read().history.previousPainHistory?.[0]).toMatchObject({ area: 'groin', region: 'Hip' });
    expect(screen.getAllByTestId('fm-history-row')[0].textContent).toContain('CX'); // groin is one segment
    fireEvent.click(screen.getByRole('button', { name: 'Remove past pain 1' }));
    expect(read().history.previousPainHistory).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(read().history.previousPainHistory).toHaveLength(1);
  });

  it('+ Surgery / + Injury / + Past pain add an empty Core row straight into Edit view with side pills and outcome pills, and cancel "No relevant history"', () => {
    const p = emptyPayloadV14();
    p.statements = { noRelevantHistory: true } as never;
    render(<EditHarness initial={p} />);
    expect(screen.queryByRole('button', { name: '+ Add event' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ Injury' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ Past pain' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+ Surgery' }));
    expect(read().statements?.noRelevantHistory).toBeUndefined();
    // Opens straight into the Edit view with area & side (WHERE) before date (WHEN), matching Card 2 headers
    expect(screen.getByRole('group', { name: 'Surgery 1 recovery' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'GE Knee' })).toBeTruthy();
    const areaEl = screen.getByLabelText('Surgery 1 area');
    const sideEl = screen.getByRole('group', { name: 'Surgery 1 side' });
    const dateEl = screen.getByRole('button', { name: 'Surgery 1 date' });
    const detailEl = screen.getByLabelText('Surgery 1 detail');
    expect(areaEl.compareDocumentPosition(sideEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sideEl.compareDocumentPosition(dateEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dateEl.compareDocumentPosition(detailEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(areaEl.className).toContain('tab:col-start-2');
    expect(sideEl.parentElement?.className).toContain('tab:col-start-3');
    expect(dateEl.className).toContain('tab:col-start-4');
    expect(detailEl.className).toContain('tab:col-start-5');
    fireEvent.change(areaEl, { target: { value: 'knee' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Surgery 1 side' })).getByRole('button', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 1 date' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Surgery 1 date year' }), { target: { value: '2019' } });
    fireEvent.change(screen.getByLabelText('Surgery 1 detail'), { target: { value: 'Meniscectomy' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Surgery 1 recovery' })).getByRole('button', { name: 'Recovered' }));
    expect(read().history.surgeries).toEqual([
      { area: 'knee', region: 'Knee', side: 'Left', date: '2019', detail: 'Meniscectomy', recovery: 'Full' },
    ]);
  });

  it('rows hold their order while a date is being picked, and Done closes the row', () => {
    const p = emptyPayloadV14();
    p.history.surgeries = [
      { date: '2020', area: 'knee', region: 'Knee', detail: 'Newer' },
      { date: '2010', area: 'knee', region: 'Knee', detail: 'Older' },
    ];
    render(<EditHarness initial={p} />);
    const order = () => screen.getAllByTestId('fm-history-row').map((r) => r.querySelector('[aria-label$=" detail"]') ? 'editing' : r.textContent);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Surgery 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 2 date' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Surgery 2 date year' }), { target: { value: '2024' } });
    expect(order()[1]).toBe('editing');
    fireEvent.click(screen.getByRole('button', { name: 'Surgery 2 done' }));
    expect(order()[0]).toContain('Older');
    expect(screen.queryByLabelText('Surgery 2 detail')).toBeNull();
  });
});
