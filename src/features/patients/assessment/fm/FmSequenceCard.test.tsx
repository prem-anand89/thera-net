// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmSequenceCard } from './FmSequenceCard';

afterEach(cleanup);

function Harness({ initial, readOnly = false, earlier }: { initial: AssessmentPayloadV14; readOnly?: boolean; earlier?: Parameters<typeof FmSequenceCard>[0]['earlier'] }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmSequenceCard payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} earlier={earlier} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const fmOf = () => readFm(JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14);

function withCells(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  const c = (segment: 'TA' | 'GE' | 'CX' | 'LU', plane: 'La' | 'AL', grade: '2' | '2+' | '3+', extra = {}) => ({ segment, side: 'Right' as const, plane, grade, ...extra });
  p.modules = {
    fm: { version: '1.0', cells: [c('TA', 'La', '3+', { treated: true, post: '0' }), c('GE', 'La', '2+'), c('CX', 'La', '2'), c('TA', 'AL', '2'), c('LU', 'AL', '2')] },
  };
  return p;
}

describe('FM Card 4 — hypothesis & sequence', () => {
  it('several patterns: the banner suggests the densest one (tap Use it); tapping a pattern adds its points; the label then derives from the sequence', () => {
    render(<Harness initial={withCells()} />);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('Suggested: La sequence (R)');
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('1 more below');
    const chips = screen.getByRole('group', { name: 'Detected patterns' });
    fireEvent.click(within(chips).getByRole('button', { name: /La sequence \(R\)/ }));
    expect(fmOf()?.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('La sequence · R');
    expect(screen.getByTestId('fm-seq-count').textContent).toBe('3 points planned · 1 treated');
    expect(within(chips).getByRole('button', { name: /La sequence \(R\)/ }).getAttribute('aria-pressed')).toBe('true'); // already added
  });

  it('the pattern survives treating a point down to 0 (it reads the grade before treatment)', () => {
    render(<Harness initial={withCells()} />);
    expect(screen.getByRole('button', { name: /La sequence \(R\)/ })).toBeTruthy(); // TA La is 3+ → 0 after treatment
  });

  it('✓ on a step is the grid cell\'s tick; it needs a graded point', () => {
    const p = withCells();
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: /La sequence \(R\)/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Treated GE R La' }));
    expect(fmOf()?.cells?.find((c) => c.segment === 'GE' && c.plane === 'La')?.treated).toBe(true);
    // a planned point that is not graded cannot be ticked
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.change(screen.getByLabelText('Segment'), { target: { value: 'PE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Treated PE R La' }).hasAttribute('disabled')).toBe(true);
  });

  it('Apply top findings, move, remove with Undo, and the one-segment hint', () => {
    render(<Harness initial={withCells()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply top findings' }));
    expect(fmOf()?.sequence?.map((p) => `${p.segment}${p.plane}`)).toEqual(['TALa']);
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.change(screen.getByLabelText('Segment'), { target: { value: 'TA' } });
    fireEvent.change(screen.getByLabelText('Plane'), { target: { value: 'AL' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('status').textContent).toContain('All planned points are on TA');
    fireEvent.click(screen.getByRole('button', { name: 'Move TA La later' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Remove TA .* from the sequence/ })[0]);
    expect(fmOf()?.sequence).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.sequence).toHaveLength(2);
  });

  it('a pattern pill shows its segments; tapping an added pattern takes its points out (with Undo)', () => {
    render(<Harness initial={withCells()} />);
    const pill = screen.getByRole('button', { name: /La sequence \(R\)/ });
    expect(pill.textContent).toContain('TA, GE, CX');
    fireEvent.click(pill);
    expect(fmOf()?.sequence).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /La sequence \(R\)/ }));
    expect(fmOf()?.sequence).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.sequence).toHaveLength(3);
  });

  it('steps show the grade before treatment; "Sort by grade" puts the densest first; Clear empties with Undo', () => {
    render(<Harness initial={withCells()} />);
    fireEvent.click(screen.getByRole('button', { name: /La sequence \(R\)/ }));
    const steps = screen.getAllByTestId('fm-seq-step');
    expect(steps[1].textContent).toContain('2+');
    // GE La is 2+ and CX La is 2, TA La is 3+: move TA last, then sort
    fireEvent.click(screen.getByRole('button', { name: 'Move TA La later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort by grade' }));
    expect(fmOf()?.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(fmOf()?.sequence).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.sequence).toHaveLength(3);
  });

  it('an ungraded planned point says so and links to the grid', () => {
    render(<Harness initial={withCells()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.change(screen.getByLabelText('Segment'), { target: { value: 'PE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const link = screen.getByRole('link', { name: 'not graded' });
    expect(link.getAttribute('href')).toBe('#fm-card-grid');
  });

  it('+ Add point starts at the first Primary segment and its side', () => {
    const p = withCells();
    p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['shoulder'], anatomicalRegion: 'Shoulder', side: 'Left' };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    expect((screen.getByLabelText('Segment') as HTMLSelectElement).value).toBe('HU');
    expect((screen.getByLabelText('Side') as HTMLSelectElement).value).toBe('Left');
  });

  it('reasoning tags and text are saved; read-only disables the controls', () => {
    const { unmount } = render(<Harness initial={withCells()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Density chain' }));
    expect(screen.getByRole('button', { name: 'Old trauma / scar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Contralateral' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ascending chain|Descending chain/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Clinical reasoning'), { target: { value: 'Ascending lateral line' } });
    expect(fmOf()?.reasoning).toEqual({ tags: ['Density chain'], text: 'Ascending lateral line' });
    unmount();
    render(<Harness initial={withCells()} readOnly />);
    expect(screen.queryByRole('button', { name: '+ Add point' })).toBeNull();
    expect(screen.getByRole('button', { name: /La sequence \(R\)/ }).hasAttribute('disabled')).toBe(true);
  });

  it('the A / D marker toggles Ascending / Descending and shows on the hypothesis print line', () => {
    render(<Harness initial={withCells()} />);
    const group = screen.getByRole('group', { name: 'Chain direction' });
    fireEvent.click(within(group).getByRole('button', { name: 'Ascending' }));
    expect(fmOf()?.direction).toBe('Ascending');
    fireEvent.click(within(group).getByRole('button', { name: 'Descending' }));
    expect(fmOf()?.direction).toBe('Descending');
    fireEvent.click(within(group).getByRole('button', { name: 'Descending' }));
    expect(fmOf()?.direction).toBeUndefined();
  });

  it('antagonist pairs are detected from the grid, marked where both planes meet, and added with their points', () => {
    const p = emptyPayloadV14();
    p.modules = { fm: { version: '1.0', cells: [
      { segment: 'SC', side: 'Right', plane: 'An', grade: '2' }, { segment: 'HU', side: 'Right', plane: 'An', grade: '2' },
      { segment: 'HU', side: 'Right', plane: 'Re', grade: '2' }, { segment: 'CL', side: 'Right', plane: 'Re', grade: '2' },
    ] } };
    render(<Harness initial={p} />);
    const chips = screen.getByRole('group', { name: 'Detected patterns' });
    const pair = within(chips).getByRole('button', { name: /Sagittal balance \(An \+ Re\) \(R\)/ });
    expect(pair.textContent).toContain('both on HU');
    fireEvent.click(pair);
    expect(fmOf()?.sequence?.map((x) => `${x.segment}${x.plane}`).sort()).toEqual(['CLRe', 'HUAn', 'HURe', 'SCAn']);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('Sagittal balance (An + Re) · R');
  });

  it('shows the grades behind the hypothesis and the last visit\'s hypothesis', () => {
    const earlier = [{ date: '2026-11-10', kind: 'assessment' as const, fm: { version: '1.0' as const, direction: 'Ascending' as const, cells: [{ segment: 'GE' as const, side: 'Right' as const, plane: 'La' as const, grade: '3' as const }], sequence: [{ segment: 'GE' as const, side: 'Right' as const, plane: 'La' as const }] } }];
    const p = withCells();
    p.modules!.fm!.sequence = [{ segment: 'TA', side: 'Right', plane: 'La' }, { segment: 'GE', side: 'Right', plane: 'La' }];
    render(<Harness initial={p} earlier={earlier} />);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('TA La 3+ · GE La 2+');
    expect(screen.getByTestId('fm-last-hypothesis').textContent).toContain('La sequence · R · Ascending');
  });
});
