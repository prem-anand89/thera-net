// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { AssessmentUndoProvider } from './AssessmentRefinements';
import { ObjectiveSection } from './ObjectiveSection';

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
