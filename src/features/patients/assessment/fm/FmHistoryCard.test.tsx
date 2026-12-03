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
    expect(rows[0].textContent).toContain('Hip pain after running');
    expect(rows[0].textContent).toContain('CX / PV'); // region only (older row): both segments
    expect(rows[1].textContent).toMatch(/Ankle · TA\s*R/); // area and segment share one column
    expect(screen.queryByRole('columnheader', { name: 'Segment' })).toBeNull();
    expect(rows[1].textContent).not.toContain('TA / PE');
    expect(within(rows[1]).getByText('Residual issues')).toBeTruthy();
    expect(within(rows[1]).getByText('Instability')).toBeTruthy();
    expect(within(rows[2]).getByText('Recovered')).toBeTruthy();
    expect(within(rows[2]).getByText('Adherent scar')).toBeTruthy();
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
    // The injury is saved with its residual tags, so it starts folded; Edit opens the pills.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Injury 1 outcome' }));
    const rec = screen.getByRole('group', { name: 'Injury 1 recovery' });
    fireEvent.click(within(rec).getByRole('button', { name: 'Still symptomatic' }));
    expect(read().history.traumas?.[0]).toMatchObject({ recovery: 'Ongoing', residual: ['Stiffness', 'Instability'] });
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 residual' })).getByRole('button', { name: 'Weakness' }));
    expect(read().history.traumas?.[0].residual).toEqual(['Stiffness', 'Instability', 'Weakness']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Injury 1 recovery' })).getByRole('button', { name: 'Recovered' }));
    expect(read().history.traumas?.[0]).toMatchObject({ recovery: 'Full' });
    expect(read().history.traumas?.[0].residual).toBeUndefined();
    // Recovered folds the pills into a summary line with Edit; the scar chip stays tappable there.
    expect(screen.getAllByTestId('history-outcome-summary').some((el) => /Recovered/.test(el.textContent ?? ''))).toBe(true);
    expect(screen.queryByRole('group', { name: 'Injury 1 recovery' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Injury 1 outcome' }));
    expect(screen.getByRole('group', { name: 'Injury 1 recovery' })).toBeTruthy();
  });

  it('an older region-only row is tagged by picking an area (the segment follows); remove has Undo', () => {
    const p = payload();
    p.history.previousPainHistory = [{ date: '2024', region: 'Hip', detail: 'Hip pain', status: 'Resolved' }];
    render(<EditHarness initial={p} />);
    const area = screen.getByLabelText('Past pain 1 area') as HTMLSelectElement;
    expect([...area.options].some((o) => /Hip \/ Pelvis · CX \/ PV \(older entry/.test(o.textContent ?? ''))).toBe(true);
    fireEvent.change(area, { target: { value: 'groin' } });
    expect(read().history.previousPainHistory?.[0]).toMatchObject({ area: 'groin', region: 'Hip' });
    expect(screen.getAllByTestId('fm-history-row')[0].textContent).toContain('CX'); // groin is one segment
    fireEvent.click(screen.getByRole('button', { name: 'Remove past pain 1' }));
    expect(read().history.previousPainHistory).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(read().history.previousPainHistory).toHaveLength(1);
  });

  it('+ Add event creates a Core history row and cancels "No relevant history"', () => {
    const p = emptyPayloadV14();
    p.statements = { noRelevantHistory: true } as never;
    render(<EditHarness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add event' }));
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add.hasAttribute('disabled')).toBe(true); // needs an area
    fireEvent.change(screen.getByLabelText('Event type'), { target: { value: 'Surgery' } });
    fireEvent.change(screen.getByLabelText('Event area'), { target: { value: 'knee' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Event side' })).getByRole('button', { name: 'Left' }));
    fireEvent.change(screen.getByLabelText('Event year'), { target: { value: '2019' } });
    fireEvent.change(screen.getByLabelText('Event detail'), { target: { value: 'Meniscectomy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(read().history.surgeries).toEqual([{ area: 'knee', region: 'Knee', side: 'Left', date: '2019', detail: 'Meniscectomy' }]);
    expect(read().statements?.noRelevantHistory).toBeUndefined();
  });
});
