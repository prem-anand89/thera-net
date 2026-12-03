// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import type { FmModuleV1 } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from './assessment/AssessmentRefinements';
import { SessionFmPanel } from './SessionFmPanel';

afterEach(cleanup);

const earlier: EarlierVisit[] = [
  { date: '2026-11-21', kind: 'assessment', fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '2' }] } },
];

function Harness({ initial, readOnly = false, prior = earlier }: { initial?: FmModuleV1; readOnly?: boolean; prior?: EarlierVisit[] }) {
  const [fm, setFm] = useState<FmModuleV1 | undefined>(initial);
  return (
    <AssessmentUndoProvider>
      <SessionFmPanel earlier={prior} assessment={null} fm={fm} onFmChange={setFm} readOnly={readOnly} density="desktop" today="2026-12-03" />
      <pre data-testid="fm-json">{JSON.stringify(fm ?? null)}</pre>
    </AssessmentUndoProvider>
  );
}

describe('SessionFmPanel', () => {
  it('lists the segments treated by date, never the grades', () => {
    render(<Harness initial={{ version: '1.0', cells: [{ segment: 'TA', side: 'Right', plane: 'La', grade: '2', treated: true, post: '0' }] }} />);
    const rows = screen.getAllByTestId('fm-log-row');
    expect(rows.map((r) => r.textContent)).toEqual(['TodayTA R', '21 Nov 2026GE R']);
    expect(screen.getByRole('button', { name: 'Continue FM' })).toBeTruthy();
  });

  it('shows + FM when the episode has no FM yet, and nothing at all on a read-only note without FM', () => {
    const { unmount } = render(<Harness prior={[]} />);
    expect(screen.getByRole('button', { name: '+ FM' })).toBeTruthy();
    unmount();
    render(<Harness prior={[]} readOnly />);
    expect(screen.queryByTestId('session-fm-panel')).toBeNull();
  });

  it('opens the FM module as a dialog; Cards 1 and 2 are read-only there; Done closes it', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue FM' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('fm-workspace')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
