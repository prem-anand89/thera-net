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

function Harness({
  initial,
  readOnly = false,
  earlier,
}: {
  initial: AssessmentPayloadV14;
  readOnly?: boolean;
  earlier?: Parameters<typeof FmSequenceCard>[0]['earlier'];
}) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmSequenceCard
        payload={payload}
        onChange={(u) => setPayload(u)}
        readOnly={readOnly}
        earlier={earlier}
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const fmOf = () =>
  readFm(JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14);

function withCells(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  const c = (
    segment: 'TA' | 'GE' | 'CX' | 'LU',
    plane: 'La' | 'AL',
    grade: '2' | '2+' | '3+',
    extra = {}
  ) => ({ segment, side: 'Right' as const, plane, grade, ...extra });
  p.modules = {
    fm: {
      version: '1.0',
      cells: [
        c('TA', 'La', '3+', { treated: true, post: '0' }),
        c('GE', 'La', '2+'),
        c('CX', 'La', '2'),
        c('TA', 'AL', '2'),
        c('LU', 'AL', '2'),
      ],
    },
  };
  return p;
}

describe('FM Card 4 — hypothesis & sequence', () => {
  it('tapping a pattern adds its points; no "Suggested" banner; "Apply top findings" hidden when a pattern exists', () => {
    render(<Harness initial={withCells()} />);
    expect(screen.queryByText(/Suggested/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply top findings' })).toBeNull();
    const chips = screen.getByRole('group', { name: 'Detected patterns' });
    fireEvent.click(within(chips).getByRole('button', { name: /La sequence \(R\)/ }));
    expect(fmOf()?.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain('La sequence · R');
    expect(screen.getByTestId('fm-seq-count').textContent).toBe('3 points planned · 1 treated');
    expect(within(chips).getByRole('button', { name: /La sequence \(R\)/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('the pattern survives treating a point down to 0 (it reads the grade before treatment)', () => {
    render(<Harness initial={withCells()} />);
    expect(screen.getByRole('button', { name: /La sequence \(R\)/ })).toBeTruthy();
  });

  it('with no sequence and treated grid cells, "Use treated from Grid (2)" populates sequence in grid order', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'TA', side: 'Right', plane: 'La', grade: '3', treated: true },
          { segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true },
        ],
      },
    };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use treated from Grid (2)' }));
    // GE comes before TA in FM_SEGMENTS grid order
    expect(fmOf()?.sequence?.map((pt) => pt.segment)).toEqual(['GE', 'TA']);
  });

  it('✓ on a step is the grid cell\'s tick with Undo on untick; ungraded points link to grid with dashed outline', () => {
    const p = withCells();
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: /La sequence \(R\)/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Treated GE R La' }));
    expect(fmOf()?.cells?.find((c) => c.segment === 'GE' && c.plane === 'La')?.treated).toBe(true);
    // Unticking TA R La (which has post: '0') clears post and Undo restores both treated and post
    fireEvent.click(screen.getByRole('button', { name: 'Treated TA R La' }));
    expect(fmOf()?.cells?.find((c) => c.segment === 'TA' && c.plane === 'La')?.treated).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.cells?.find((c) => c.segment === 'TA' && c.plane === 'La')).toMatchObject({
      treated: true,
      post: '0',
    });

    // Adding an ungraded point via Other point
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other point' }));
    fireEvent.change(screen.getByLabelText('Segment'), { target: { value: 'PE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Treated PE R La' }).hasAttribute('disabled')).toBe(true);
    const link = screen.getByRole('link', { name: /PE R · La/ });
    expect(link.getAttribute('href')).toBe('#fm-card-grid');
  });

  it('Apply top findings appears only when no pattern exists; move, remove with Undo, and one-segment hint', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'TA', side: 'Right', plane: 'La', grade: '3+' },
          { segment: 'TA', side: 'Right', plane: 'AL', grade: '2' },
        ],
      },
    };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply top findings' }));
    expect(fmOf()?.sequence?.map((pt) => `${pt.segment}${pt.plane}`)).toEqual(['TALa']);
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.click(screen.getByRole('button', { name: '+ TA R AL' }));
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

  it('steps show no grade badge; "Sort by grade" puts the densest first; Clear empties with Undo', () => {
    render(<Harness initial={withCells()} />);
    fireEvent.click(screen.getByRole('button', { name: /La sequence \(R\)/ }));
    const steps = screen.getAllByTestId('fm-seq-step');
    expect(steps[1].textContent).not.toContain('2+');
    fireEvent.click(screen.getByRole('button', { name: 'Move TA La later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort by grade' }));
    expect(fmOf()?.sequence?.map((p) => p.segment)).toEqual(['TA', 'GE', 'CX']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(fmOf()?.sequence).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(fmOf()?.sequence).toHaveLength(3);
  });

  it('+ Add point Other point starts at the first Primary segment and its side', () => {
    const p = withCells();
    p.chiefComplaint = {
      ...p.chiefComplaint,
      complaintAreas: ['shoulder'],
      anatomicalRegion: 'Shoulder',
      side: 'Left',
    };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add point' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other point' }));
    expect((screen.getByLabelText('Segment') as HTMLSelectElement).value).toBe('HU');
    expect((screen.getByLabelText('Side') as HTMLSelectElement).value).toBe('Left');
  });

  it('reasoning toggle opens tags & text; read-only disables controls', () => {
    const { unmount } = render(<Harness initial={withCells()} />);
    expect(screen.queryByLabelText('Clinical reasoning')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Reasoning note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Density chain' }));
    fireEvent.change(screen.getByLabelText('Clinical reasoning'), {
      target: { value: 'Ascending lateral line' },
    });
    expect(fmOf()?.reasoning).toEqual({
      tags: ['Density chain'],
      text: 'Ascending lateral line',
    });
    unmount();
    render(<Harness initial={withCells()} readOnly />);
    expect(screen.queryByRole('button', { name: '+ Add point' })).toBeNull();
    expect(screen.getByRole('button', { name: /La sequence \(R\)/ }).hasAttribute('disabled')).toBe(
      true
    );
  });

  it('Direction group toggles Ascending / Descending', () => {
    render(<Harness initial={withCells()} />);
    const group = screen.getByRole('group', { name: 'Direction' });
    expect(group.textContent).toContain('Direction');
    fireEvent.click(within(group).getByRole('button', { name: 'Ascending' }));
    expect(fmOf()?.direction).toBe('Ascending');
    fireEvent.click(within(group).getByRole('button', { name: 'Descending' }));
    expect(fmOf()?.direction).toBe('Descending');
    fireEvent.click(within(group).getByRole('button', { name: 'Descending' }));
    expect(fmOf()?.direction).toBeUndefined();
  });

  it('antagonist pairs are detected from the grid, marked where both planes meet, and added with their points', () => {
    const p = emptyPayloadV14();
    p.modules = {
      fm: {
        version: '1.0',
        cells: [
          { segment: 'SC', side: 'Right', plane: 'An', grade: '2' },
          { segment: 'HU', side: 'Right', plane: 'An', grade: '2' },
          { segment: 'HU', side: 'Right', plane: 'Re', grade: '2' },
          { segment: 'CL', side: 'Right', plane: 'Re', grade: '2' },
        ],
      },
    };
    render(<Harness initial={p} />);
    const chips = screen.getByRole('group', { name: 'Detected patterns' });
    const pair = within(chips).getByRole('button', {
      name: /Sagittal balance \(An \+ Re\) \(R\)/,
    });
    expect(pair.textContent).toContain('both on HU');
    fireEvent.click(pair);
    expect(fmOf()?.sequence?.map((x) => `${x.segment}${x.plane}`).sort()).toEqual([
      'CLRe',
      'HUAn',
      'HURe',
      'SCAn',
    ]);
    expect(screen.getByTestId('fm-hypothesis').textContent).toContain(
      'Sagittal balance (An + Re) · R'
    );
  });

  it('shows last visit hypothesis cleanly beneath the label without verbose subtitle', () => {
    const earlier = [
      {
        date: '2026-11-10',
        kind: 'assessment' as const,
        fm: {
          version: '1.0' as const,
          direction: 'Ascending' as const,
          cells: [
            { segment: 'GE' as const, side: 'Right' as const, plane: 'La' as const, grade: '3' as const },
          ],
          sequence: [{ segment: 'GE' as const, side: 'Right' as const, plane: 'La' as const }],
        },
      },
    ];
    const p = withCells();
    p.modules!.fm!.sequence = [
      { segment: 'TA', side: 'Right', plane: 'La' },
      { segment: 'GE', side: 'Right', plane: 'La' },
    ];
    render(<Harness initial={p} earlier={earlier} />);
    expect(screen.getByTestId('fm-hypothesis').textContent).not.toContain(
      'from the planned sequence'
    );
    expect(screen.getByTestId('fm-last-hypothesis').textContent).toContain('10 Nov 2026');
    expect(screen.getByTestId('fm-last-hypothesis').textContent).toContain(
      'La sequence · R · Ascending'
    );
  });

  it('shows before → after grade on treated sequence pills once post is recorded (C9)', () => {
    const p = withCells();
    const cur = readFm(p)!;
    p.modules = {
      fm: {
        ...cur,
        cells: cur.cells!.map((cell, idx) =>
          idx === 1 ? { ...cell, treated: true } : cell
        ),
        sequence: [
          { segment: 'TA', side: 'Right', plane: 'La' },
          { segment: 'GE', side: 'Right', plane: 'La' },
        ],
      },
    };
    render(<Harness initial={p} />);
    const steps = screen.getAllByTestId('fm-seq-step');
    // TA is treated with grade '3+' and post '0' -> shows "3+ → 0"
    expect(within(steps[0]).getByTestId('fm-seq-post').textContent).toBe('3+ → 0');
    // GE is treated with no post yet -> no after-grade badge
    expect(within(steps[1]).queryByTestId('fm-seq-post')).toBeNull();
  });
});
