// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { readMeasure } from '@/domain/sports/readMeasure';
import { ObjectiveSection } from './ObjectiveSection';

function noteLike(p: ReturnType<typeof emptyPayloadV14>) {
  return { id: 'n', assessmentPayload: p as unknown as Record<string, unknown>, updatedAt: '2026-12-01T00:00:00Z' };
}

afterEach(cleanup);

function renderWith(region: 'Shoulder' | 'Lumbar Spine', rows: { muscle: string; side: 'R' | 'L' | 'Value' }[]) {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = region;
  p.chiefComplaint.side = 'Right';
  p.objective.strength = rows.map((r) => ({ ...r, grade: '4' as const }));
  render(
    <AssessmentUndoProvider>
      <ObjectiveSection payload={p} onChange={() => {}} readOnly={false} />
    </AssessmentUndoProvider>
  );
}

describe('Strength card row alignment', () => {
  it('shows the full muscle name (wrapping, with a title) rather than truncating it', () => {
    renderWith('Shoulder', [
      { muscle: 'External rotators (cuff)', side: 'R' },
      { muscle: 'External rotators (cuff)', side: 'L' },
    ]);
    const row = within(screen.getByTestId('strength-row-External rotators (cuff)'));
    const name = row.getByText('External rotators (cuff)');
    expect(name).toHaveAttribute('title', 'External rotators (cuff)');
    expect(name.className).not.toContain('truncate');
  });

  it('two-sided rows keep their R / L badges inside the side columns', () => {
    renderWith('Shoulder', [
      { muscle: 'External rotators (cuff)', side: 'R' },
      { muscle: 'External rotators (cuff)', side: 'L' },
    ]);
    const row = within(screen.getByTestId('strength-row-External rotators (cuff)'));
    const group = row.getByRole('group', { name: 'External rotators (cuff) R manual grade' });
    expect(within(group).getByText('R')).toBeInTheDocument();
    expect(row.queryByTestId('row-side-spacer')).toBeNull();
  });

  it('a single-value (spine) row has no side badge and no spacer when the card has only such rows', () => {
    renderWith('Lumbar Spine', [{ muscle: 'Trunk extensors', side: 'Value' }]);
    const row = within(screen.getByTestId('strength-row-Trunk extensors'));
    expect(row.queryByTestId('row-side-spacer')).toBeNull();
    const group = row.getByRole('group', { name: 'Trunk extensors manual grade' });
    expect(within(group).queryByText('R')).toBeNull();
    expect(within(group).queryByText('L')).toBeNull();
  });
});

describe('Strength card mixed rows', () => {
  it('a single-value row gets a spacer as wide as the R / L badge when the card also has R / L rows', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Shoulder';
    p.chiefComplaint.side = 'Right';
    p.objective.strength = [
      { muscle: 'External rotators (cuff)', side: 'R', grade: '4' as const },
      { muscle: 'External rotators (cuff)', side: 'L', grade: '4' as const },
      { muscle: 'Deep neck flexors', side: 'Value', region: 'Cervical Spine', grade: '3' as const },
    ];
    render(
      <AssessmentUndoProvider>
        <ObjectiveSection payload={p} onChange={() => {}} readOnly={false} />
      </AssessmentUndoProvider>
    );
    const spine = within(screen.getByTestId('strength-row-Deep neck flexors'));
    expect(spine.getByTestId('row-side-spacer')).toBeInTheDocument();
  });
});

describe('Strength card tool', () => {
  function renderKnee(rows: NonNullable<ReturnType<typeof emptyPayloadV14>['objective']['strength']>) {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.objective.strength = rows;
    let latest = p;
    function H() {
      const [payload, setPayload] = useState(p);
      latest = payload;
      return (
        <AssessmentUndoProvider>
          <ObjectiveSection payload={payload} onChange={(u) => setPayload(u)} readOnly={false} />
        </AssessmentUndoProvider>
      );
    }
    render(<H />);
    return () => latest;
  }

  it('the Tool chip group writes tool on both legs and a second tap clears it', () => {
    const get = renderKnee([
      { muscle: 'Quadriceps', side: 'R', trials: [300], unit: 'N' },
      { muscle: 'Quadriceps', side: 'L', trials: [350], unit: 'N' },
    ]);
    // Rows with trials open their options line by themselves.
    if (!screen.queryByRole('group', { name: 'Quadriceps tool' })) {
      fireEvent.click(screen.getAllByRole('button', { name: 'More options for Quadriceps' })[0]!);
    }
    const group = screen.getByRole('group', { name: 'Quadriceps tool' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'HHD',
      '1RM-5RM',
      'Isokinetic',
      'No equipment',
    ]);
    fireEvent.click(within(group).getByRole('button', { name: 'Isokinetic' }));
    expect(get().objective.strength?.map((r) => r.tool)).toEqual(['isokinetic', 'isokinetic']);
    expect(readMeasure(noteLike(get()), 'strength.quad')!.tool).toBe('isokinetic');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Quadriceps tool' })).getByRole('button', { name: 'Isokinetic' })
    );
    expect(get().objective.strength?.every((r) => r.tool === undefined)).toBe(true);
    expect(readMeasure(noteLike(get()), 'strength.quad')!.tool).toBe('hhd');
  });

  it('an old row with no tool stays blank and reads as HHD', () => {
    const get = renderKnee([{ muscle: 'Quadriceps', side: 'R', trials: [300], unit: 'N' }]);
    expect(get().objective.strength?.[0]?.tool).toBeUndefined();
    expect(readMeasure(noteLike(get()), 'strength.quad')!.tool).toBe('hhd');
  });
});
