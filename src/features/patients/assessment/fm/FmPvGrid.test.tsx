// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { readFm } from '@/domain/fm/fmPayload';
import { AssessmentUndoProvider } from '../AssessmentRefinements';
import { FmPvGrid, type PvDensity } from './FmPvGrid';

afterEach(cleanup);

function Harness({ initial, earlier, density, readOnly = false }: { initial: AssessmentPayloadV14; earlier?: EarlierVisit[]; density?: PvDensity; readOnly?: boolean }) {
  const [payload, setPayload] = useState(initial);
  return (
    <AssessmentUndoProvider>
      <FmPvGrid payload={payload} onChange={(u) => setPayload(u)} readOnly={readOnly} earlier={earlier} density={density} />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </AssessmentUndoProvider>
  );
}
const cells = () => readFm(JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14)?.cells ?? [];

function knee(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, complaintAreas: ['knee'], anatomicalRegion: 'Knee', side: 'Right' };
  return p;
}
const cell = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label},`) });

describe('PV grid', () => {
  it('Card 1 segments are rows; Both shows R and L (20 points) from tablet up', () => {
    render(<Harness initial={knee()} />);
    const rows = screen.getAllByTestId('pv-row');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getAllByRole('button', { name: /not graded/ })).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Both' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('tap → grade → ✓ → after-grade; the cell shows the after-grade with the original in the corner', () => {
    render(<Harness initial={knee()} />);
    fireEvent.click(cell('GE right La'));
    const pop = screen.getByTestId('pv-popover');
    expect(within(pop).queryByRole('group', { name: 'After treatment' })).toBeNull(); // only once treated
    fireEvent.click(within(pop).getByRole('button', { name: '3' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '3' }]);
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: 'Treated today' }));
    // C1: once ✓ is ticked, Before (Grade) and After treatment show together so Before can be corrected without unticking.
    expect(within(screen.getByTestId('pv-popover')).getByRole('group', { name: 'Grade' })).toBeTruthy();
    expect(within(screen.getByTestId('pv-popover')).getByRole('group', { name: 'After treatment' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'After treatment' })).getByRole('button', { name: '1' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' }]);
    // Correcting the Before grade while treated keeps treated and post intact.
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Grade' })).getByRole('button', { name: '2+' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '2+', treated: true, post: '1' }]);
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Grade' })).getByRole('button', { name: '3' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' }]);
    const c = cell('GE right La');
    expect(c.getAttribute('aria-label')).toBe('GE right La, grade 3, treated, after treatment 1');
    expect(c.textContent).toBe('3✓1'); // before grade (centre) · ✓ (top-right) · after-grade (bottom-right, no arrow)
    expect(c.textContent).not.toContain('→');
    expect(c.closest('td')?.className).toContain('h-10'); // at least 40 px high
    expect(c.querySelector('[data-pv-post]')?.className).toContain('text-[var(--moss-strong)]'); // lower than before → green
    // Same or higher after-grade is muted, not green.
    fireEvent.click(c);
    fireEvent.click(within(screen.getByRole('group', { name: 'After treatment' })).getByRole('button', { name: '3' }));
    expect(cell('GE right La').querySelector('[data-pv-post]')?.className).toContain('text-[var(--muted)]');
    expect(cell('GE right La').querySelector('[data-pv-post]')?.className).not.toContain('text-[var(--moss-strong)]');
    // Restore post=1 before testing Undo.
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByRole('group', { name: 'After treatment' })).getByRole('button', { name: '1' }));
    // Unticking ✓ clears post and offers Undo restoring both treated and post.
    fireEvent.click(c);
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: 'Treated today' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '3' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true, post: '1' }]);
  });

  it('⌫ clears with Undo; Escape closes the popover', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'An', grade: '2' }] } };
    render(<Harness initial={p} />);
    fireEvent.click(cell('GE right An'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('pv-popover')).toBeNull();
    fireEvent.click(cell('GE right An'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: 'Clear' }));
    expect(cells()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cells()).toHaveLength(1);
  });

  it('Undo of a clear puts back only that point; grading elsewhere since then is kept', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'An', grade: '2' }] } };
    render(<Harness initial={p} />);
    fireEvent.click(cell('GE right An'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: 'Clear' }));
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: '3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cells().map((c) => `${c.plane}${c.grade}`).sort()).toEqual(['An2', 'La3']);
  });

  it('side filter: R only hides the left points; the hidden side shows its count', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Left', plane: 'Me', grade: '2' }] } };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'R' }));
    expect(screen.queryByRole('button', { name: /GE left/ })).toBeNull();
    const leftBtn = screen.getByRole('button', { name: 'L 1' });
    expect(leftBtn.querySelector('[data-side-count]')?.textContent).toBe('1');
  });

  it('layouts reorder the points; Ante · Retro groups ANTE R/L then RETRO R/L with heavy divider; single side keeps Ante then Retro; "CCs only" warns', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'AL', grade: '2' }] } };
    render(<Harness initial={p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ante · Retro' }));
    const colHeads = screen.getAllByRole('columnheader');
    const heads = colHeads.map((h) => h.textContent);
    expect(heads.slice(0, 5)).toEqual(['Segment', 'Ante ·Right', 'Ante ·Left', 'Retro ·Right', 'Retro ·Left']);
    expect(colHeads[3].className).toContain('border-l-[var(--muted)]/30'); // heavy divider between Ante and Retro
    expect(heads.slice(5, 15)).toEqual(['AL', 'AM', 'An', 'Ir', 'Me', 'AL', 'AM', 'An', 'Ir', 'Me']);
    expect(heads.slice(15, 25)).toEqual(['RL', 'RM', 'Re', 'Er', 'La', 'RL', 'RM', 'Re', 'Er', 'La']);
    // Single side selected: that side's Ante then Retro.
    fireEvent.click(screen.getByRole('button', { name: 'R 1' }));
    const singleHeads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(singleHeads.slice(0, 3)).toEqual(['Segment', 'Right ·Ante', 'Retro']);
    expect(singleHeads.slice(3, 13)).toEqual(['AL', 'AM', 'An', 'Ir', 'Me', 'RL', 'RM', 'Re', 'Er', 'La']);
    fireEvent.click(screen.getByRole('button', { name: 'Both' }));
    fireEvent.click(screen.getByRole('button', { name: 'CCs only' }));
    expect(screen.getByRole('status').textContent).toContain('1 graded CF point is hidden');
  });

  it('earlier visits are read-only rows above today; only the last two unless "Show older"', () => {
    const v = (date: string): EarlierVisit => ({ date, kind: 'assessment', fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3+' }] } });
    render(<Harness initial={knee()} earlier={[v('2026-10-01'), v('2026-11-01'), v('2026-11-12')]} />);
    expect(screen.getAllByTestId('pv-prior-row')).toHaveLength(2);
    expect(screen.getAllByTestId('pv-earlier-head').map((el) => el.textContent)).toEqual([
      'Earlier visit · 1 Nov 2026 · assessment',
      'Earlier visit · 12 Nov 2026 · assessment',
    ]);
    expect(screen.getAllByTestId('pv-earlier-head')[0].className).toContain('h-[18px]');
    expect(screen.getByTestId('pv-today-head').className).toContain('h-[18px]');
    expect(screen.getAllByRole('img', { name: /GE right La, grade 3\+ \(earlier visit\)/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 older visit' }));
    expect(screen.getAllByTestId('pv-prior-row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.queryAllByTestId('pv-prior-row')).toHaveLength(0);
  });

  it('+ Add segment to grid adds a row; grading it saves; ✕ on an added row clears it with Undo', () => {
    render(<Harness initial={knee()} />);
    fireEvent.click(screen.getByRole('button', { name: '▸ Other segments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lower limb' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Segments to add to the grid' })).getByRole('button', { name: /CX/ }));
    expect(screen.getAllByTestId('pv-row')).toHaveLength(2);
    fireEvent.click(cell('CX right La'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: '2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove CX from the grid' }));
    expect(cells()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Remove GE from the grid' })).toBeNull(); // Card 1 rows stay
  });

  it('summary strip counts treated and untreated (2 or higher)', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '3', treated: true }, { segment: 'GE', side: 'Right', plane: 'An', grade: '2' }] } };
    render(<Harness initial={p} />);
    expect(screen.getByTestId('pv-summary').textContent).toContain('✓ 1 treated1 untreated (2 or higher)2 points graded today');
  });

  it('phone: one side at a time (no Both) as a table; turning it to tablet width shows Both', () => {
    const p = knee();
    p.chiefComplaint.side = 'Left';
    const { rerender } = render(<Harness initial={p} density="phone" />);
    expect(screen.queryByRole('button', { name: 'Both' })).toBeNull();
    expect(screen.getByRole('button', { name: 'L' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByTestId('pv-row')).getAllByRole('button', { name: /GE left/ })).toHaveLength(10);
    expect(screen.getByRole('button', { name: '⤢ Full screen' })).toBeTruthy();
    rerender(<Harness initial={p} density="tablet" />);
    expect(screen.getByRole('button', { name: 'Both' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByTestId('pv-row')).getAllByRole('button', { name: /GE (left|right)/ })).toHaveLength(20);
  });

  it('segment names on desktop only; Full screen on phone and tablet; Escape leaves full screen', () => {
    const { unmount } = render(<Harness initial={knee()} />);
    expect(screen.getByTestId('pv-row').textContent).toContain('Knee');
    expect(screen.queryByRole('button', { name: '⤢ Full screen' })).toBeNull();
    unmount();
    render(<Harness initial={knee()} density="tablet" />);
    expect(screen.getByRole('table', { name: 'Palpatory verification grid' }).className).toContain('min-w-0');
    expect(screen.getByTestId('pv-row').textContent).not.toContain('Knee');
    fireEvent.click(screen.getByRole('button', { name: '⤢ Full screen' }));
    expect(screen.getByTestId('fm-card-grid').getAttribute('data-full')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('fm-card-grid').getAttribute('data-full')).toBeNull();
  });

  it('the Date column shows only with earlier visits; CF points carry the plum band in every layout', () => {
    render(<Harness initial={knee()} />);
    expect(screen.queryByRole('columnheader', { name: 'Date' })).toBeNull();
    const alHead = screen.getAllByRole('columnheader', { name: 'AL' })[0];
    const anHead = screen.getAllByRole('columnheader', { name: 'An' })[0];
    expect(alHead.className).toContain('bg-[#efe8f3]');
    expect(anHead.className).not.toContain('bg-[#efe8f3]');
    fireEvent.click(screen.getByRole('button', { name: 'Ante · Retro' }));
    expect(screen.getAllByRole('columnheader', { name: 'RM' })[0].className).toContain('bg-[#efe8f3]');
  });

  it('today\'s rows sit under a dated heading from the first visit, with no earlier visit yet', () => {
    const { unmount } = render(
      <AssessmentUndoProvider>
        <FmPvGrid payload={knee()} onChange={() => undefined} readOnly={false} visitDate="2026-12-03" visitKind="assessment" />
      </AssessmentUndoProvider>
    );
    expect(screen.getByTestId('pv-today-head').textContent).toMatch(/^Today · 3 Dec.* · assessment$/);
    expect(screen.queryByRole('columnheader', { name: 'Date' })).toBeNull(); // the Date column still needs an earlier visit
    unmount();
    render(<Harness initial={knee()} />);
    expect(screen.queryByTestId('pv-today-head')).toBeNull(); // no date known: no heading on a first visit
  });

  it('read-only: no popover, no add controls', () => {
    const p = knee();
    p.modules = { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2' }] } };
    render(<Harness initial={p} readOnly />);
    expect(screen.queryByRole('button', { name: /GE right La/ })).toBeNull();
    expect(screen.getByRole('img', { name: 'GE right La, grade 2' })).toBeTruthy();
    expect(screen.queryByText('+ Add segment to grid:')).toBeNull();
  });
});

describe('PV grid — what to palpate next', () => {
  it('offers old injuries from History, then neighbours of the rows; one tap adds a row; the full list stays closed', () => {
    const p = knee();
    p.history.traumas = [{ date: '2023-06', region: 'Ankle / Foot', side: 'Right', recovery: 'Partial', residual: ['Instability'] }];
    render(<Harness initial={p} />);
    const hist = screen.getByRole('group', { name: 'Add from History' });
    expect(hist.textContent).toContain('old injury 2023 · residual issues');
    const chain = screen.getByRole('group', { name: 'Add next along the chain' });
    expect(within(chain).getByRole('button', { name: /CX/ }).textContent).toContain('next to GE');
    expect(within(chain).queryByRole('button', { name: /TA/ })).toBeNull(); // already offered from History
    expect(screen.queryByRole('button', { name: 'Lower limb' })).toBeNull(); // full list closed
    fireEvent.click(within(hist).getByRole('button', { name: /TA/ }));
    expect(screen.getAllByTestId('pv-row')).toHaveLength(2);
    // TA is now a row and no longer offered; the injury's region (Ankle / Foot) also covers PE, which stays offered.
    const after = screen.getByRole('group', { name: 'Add from History' });
    expect(within(after).queryByRole('button', { name: /TA/ })).toBeNull();
    expect(within(after).getByRole('button', { name: /PE/ })).toBeTruthy();
  });

  it('works with nothing else filled in: add a segment from Other segments, grade it, and nothing is written to Core', () => {
    const empty = emptyPayloadV14();
    render(<Harness initial={empty} />);
    expect(screen.getByText(/The grid works on its own/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Other segments/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lower limb' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Segments to add to the grid' })).getByRole('button', { name: /^GE/ }));
    fireEvent.click(cell('GE right La'));
    fireEvent.click(within(screen.getByTestId('pv-popover')).getByRole('button', { name: '2+' }));
    expect(cells()).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '2+' }]);
    const after = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(after.chiefComplaint).toEqual(empty.chiefComplaint);
    expect(after.history).toEqual(empty.history);
  });
});
