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
    expect(rows[1].textContent).toContain('Ankle · R');
    expect(rows[1].textContent).toContain('TA'); // an area names exactly one segment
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
